import { contactAliases, contacts, type Database } from "@hogsend/db";
import { and, eq, inArray, isNull, or, type SQL, sql } from "drizzle-orm";
import { emitAccountUnlinked } from "../account-link-emit.js";
import {
  type ContactUnlinkFact,
  unlinkAccountsForContactInTx,
} from "../account-links.js";
import { deleteIdentityAliasesForContact, resolveViaAlias } from "./aliases.js";
import { resolveOrCreateContact } from "./resolver.js";
import { normalizeEmail } from "./serialization.js";
import { type ContactRow, type MergedLinkUnlink, UUID_REGEX } from "./types.js";

export async function resolveContact(opts: { db: Database; id: string }) {
  const { db, id } = opts;
  // uuid → primary-key read (a merged-away row uuid stays a miss; that arm is
  // a PK read, not an identity probe). Anything else is an EXTERNAL key:
  // column probe first, then the identity table, so a stale (merged-away)
  // external id resolves its SURVIVOR (PRD 07 T7).
  if (UUID_REGEX.test(id)) {
    const rows = await db
      .select()
      .from(contacts)
      .where(and(eq(contacts.id, id), isNull(contacts.deletedAt)))
      .limit(1);
    return rows[0] ?? null;
  }
  const rows = await db
    .select()
    .from(contacts)
    .where(and(eq(contacts.externalId, id), isNull(contacts.deletedAt)))
    .limit(1);
  return rows[0] ?? (await resolveViaAlias(db, "external", id));
}

/**
 * Retained thin wrapper so existing callers (`ingestion.ts`,
 * `import-contacts.ts`) keep compiling. `externalId` is now OPTIONAL and its
 * `properties` are forwarded as `contactProperties`. Delegates to the real
 * `resolveOrCreateContact` (the old `onConflictDoUpdate(target: externalId)`
 * upsert couldn't create email-only/anon contacts or merge — decision #9 / §5).
 */
export async function upsertContact(opts: {
  db: Database;
  externalId?: string;
  email?: string;
  anonymousId?: string;
  discordId?: string;
  properties?: Record<string, unknown>;
  /** First-touch provenance (see {@link resolveOrCreateContact} `source`). */
  source?: string;
  sourcedAt?: Date;
}): Promise<{
  id: string;
  resolvedKey: string;
  created: boolean;
  linked: boolean;
  merged: boolean;
  /** §5.3 MF-2: safe-to-absorb loser keys folded this call (anon/uuid). */
  mergedKeys?: string[];
  /** §5.3 MF-2: already-identified loser keys (twin residual); never aliased. */
  mergedIdentifiedKeys?: string[];
  /** As {@link resolveOrCreateContact} (PRD 04). */
  linkUnlinks?: MergedLinkUnlink[];
}> {
  return resolveOrCreateContact({
    db: opts.db,
    userId: opts.externalId,
    email: opts.email,
    anonymousId: opts.anonymousId,
    discordId: opts.discordId,
    contactProperties: opts.properties,
    source: opts.source,
    sourcedAt: opts.sourcedAt,
  });
}

/**
 * Find non-deleted contacts by email or external id. Used by the public
 * `/v1/contacts/find` route. Email is normalized before lookup.
 */
export async function findContacts(opts: {
  db: Database;
  email?: string;
  userId?: string;
}): Promise<ContactRow[]> {
  const { db } = opts;
  const email = opts.email ? normalizeEmail(opts.email) : undefined;
  const userId = opts.userId?.trim() || undefined;

  const clauses = [];
  if (email) clauses.push(eq(contacts.email, email));
  if (userId) clauses.push(eq(contacts.externalId, userId));
  if (clauses.length === 0) return [];

  const rows = await db
    .select()
    .from(contacts)
    .where(and(or(...clauses), isNull(contacts.deletedAt)));

  // Identity-table fallback per supplied key (PRD 07 T7): a STALE
  // (merged-away) email or external id finds its survivor.
  const found = new Set(rows.map((r) => r.id));
  if (email && !rows.some((r) => r.email === email)) {
    const viaAlias = await resolveViaAlias(db, "email", email);
    if (viaAlias && !found.has(viaAlias.id)) {
      rows.push(viaAlias);
      found.add(viaAlias.id);
    }
  }
  if (userId && !rows.some((r) => r.externalId === userId)) {
    const viaAlias = await resolveViaAlias(db, "external", userId);
    if (viaAlias && !found.has(viaAlias.id)) rows.push(viaAlias);
  }
  return rows;
}

/**
 * Soft-delete a contact resolved by email or external id (sets `deletedAt`).
 *
 * Returns `{ deleted }` plus the soft-deleted row's identity (`id`,
 * `externalId`, `email`) so the delete route can both make its 404 decision
 * (`deleted`) AND emit the `contact.deleted` outbound webhook with the real
 * identity — without a second read-back. `deleted` is false (and the identity
 * fields absent) when no live row matched.
 */
export async function softDeleteContact(opts: {
  db: Database;
  email?: string;
  userId?: string;
}): Promise<{
  deleted: boolean;
  id?: string;
  externalId?: string | null;
  email?: string | null;
  /**
   * PRD 04 T5 (DECISIONS §15.3): one fact per live `linked_accounts` row this
   * delete soft-unlinked (token blobs hard-deleted alongside). PRD 08 emits
   * one `account.unlinked` per entry post-commit so mirrors converge. Absent
   * when the deleted contact(s) held no live links.
   */
  linkUnlinks?: ContactUnlinkFact[];
}> {
  const { db } = opts;
  const email = opts.email ? normalizeEmail(opts.email) : undefined;
  const userId = opts.userId?.trim() || undefined;

  // Annotated (unlike findContacts' evolving-any) because the array is read
  // inside the transaction closure below, where inference cannot follow it.
  const clauses: SQL[] = [];
  if (email) clauses.push(eq(contacts.email, email));
  if (userId) clauses.push(eq(contacts.externalId, userId));
  if (clauses.length === 0) return { deleted: false };

  // One transaction: the soft-delete and its erasure hook (PRD 02 T1 — every
  // contact_aliases row for the erased contact goes with it) commit or roll
  // back together, so a failure cannot leave identity keys stranded in the
  // alias table for a deleted person.
  const row = await db.transaction(async (tx) => {
    // Alias-aware target resolution (PRD 07 T7): erasing by a STALE
    // (merged-away) email or external id erases the SURVIVOR — the live row
    // that person's data folded into. Resolved inside the tx so the lookup,
    // the soft-delete and the erasure hook see one consistent state.
    const direct = await tx
      .select({
        id: contacts.id,
        externalId: contacts.externalId,
        email: contacts.email,
      })
      .from(contacts)
      .where(and(or(...clauses), isNull(contacts.deletedAt)));
    const targetIds = new Set(direct.map((r) => r.id));
    if (email && !direct.some((r) => r.email === email)) {
      const viaAlias = await resolveViaAlias(tx, "email", email);
      if (viaAlias) targetIds.add(viaAlias.id);
    }
    if (userId && !direct.some((r) => r.externalId === userId)) {
      const viaAlias = await resolveViaAlias(tx, "external", userId);
      if (viaAlias) targetIds.add(viaAlias.id);
    }
    if (targetIds.size === 0) return undefined;

    // PRD 04 T5 (DECISIONS §15.3): soft-unlink every live link the target(s)
    // hold, in this SAME transaction, each at its own pair's next version
    // through the store's tx-scoped helper — a live row outliving its owner
    // locks the `(provider, provider_user_id)` pair forever, so an erased
    // player could never relink their own account under onConflict "reject".
    // Tokens are hard-deleted alongside. Idempotent by construction: a target
    // with no live links contributes nothing.
    const linkUnlinks: ContactUnlinkFact[] = [];
    for (const targetId of targetIds) {
      linkUnlinks.push(
        ...(await unlinkAccountsForContactInTx(tx, targetId, {
          reason: "api",
        })),
      );
    }

    const updated = await tx
      .update(contacts)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(
        and(inArray(contacts.id, [...targetIds]), isNull(contacts.deletedAt)),
      )
      .returning({
        id: contacts.id,
        externalId: contacts.externalId,
        email: contacts.email,
      });
    // The or(email, userId) filter can match TWO distinct contacts in one
    // call; every soft-deleted row gets its erasure, not just the reported one.
    for (const deleted of updated) {
      await deleteIdentityAliasesForContact(tx, deleted.id);
    }
    return updated[0] ? { row: updated[0], linkUnlinks } : undefined;
  });

  if (!row) return { deleted: false };

  // THE CONTACT-DELETION `account.unlinked` EMIT (PRD 08 T3, DECISIONS §15.3),
  // one per live link, `reason: "api"`. Post-commit: the transaction above has
  // resolved, so a rollback never reaches this line.
  //
  // It lives HERE rather than at the callers because `softDeleteContact` has
  // THREE of them — `routes/contacts/index.ts`'s DELETE, the agent tool's
  // `delete_contact` arm, and any consumer-built deletion flow — and each one
  // that forgot would leave a customer's mirror recording a deleted player as
  // still linked, forever. The facts stay on the return value as well; that is
  // the reporting channel (and what the delete-leg tests assert), not a second
  // emit point. The admin erasure route runs its OWN transaction and therefore
  // owns its own post-commit emit (`routes/admin/contacts.ts`).
  emitAccountUnlinked(db, row.linkUnlinks);

  // NO journey-plane re-ingest here, deliberately (PRD 08 T5). Every other
  // `account.unlinked` site gets one; this one must not, for two independent
  // reasons:
  //
  //  1. The subject was just ERASED. Filing a fresh `user_events` row for a
  //     contact that was soft-deleted microseconds ago — and enrolling them in
  //     a journey that would then try to reach them — is the opposite of what
  //     a deletion means.
  //  2. There is no safe key anyway. The pin (`fact.owner.contactId`) resolves
  //     to a soft-deleted row with no merge alias to follow, so the re-ingest
  //     would be dropped as provenance-lost; and the only alternative,
  //     `owner.userId`, is a value key that `resolveOrCreateContact` would
  //     MINT a fresh contact for — RESURRECTING the row the caller just
  //     erased.
  //
  // The customer's mirror still converges: that is what the emit above is for.

  return {
    deleted: true,
    id: row.row.id,
    externalId: row.row.externalId,
    email: row.row.email,
    linkUnlinks: row.linkUnlinks.length > 0 ? row.linkUnlinks : undefined,
  };
}

/**
 * Resolve a sendable recipient for `/v1/emails` and `applyListMembership`.
 * Returns the contact's normalized email plus the identity needed to denormalize
 * a send row / key an `email_preferences` write. Returns null when no resolvable
 * email exists (the caller maps that to a 404/400).
 *
 * Lookup precedence: a normalized `email` arg short-circuits; otherwise resolve
 * the contact by `userId` (external id, alias-aware) and read back its email.
 * `externalId` is the contact's external id (may be null for an email-only
 * contact); `contactId` is the uuid fallback for the `email_preferences.user_id`
 * column (risk 10) when externalId is null.
 */
export async function resolveRecipient(opts: {
  db: Database;
  userId?: string;
  email?: string;
}): Promise<{
  email: string;
  externalId: string | null;
  contactId: string;
} | null> {
  const { db } = opts;
  const email = opts.email ? normalizeEmail(opts.email) : undefined;
  const userId = opts.userId?.trim() || undefined;

  // Resolve the owning contact, preferring email then userId. Use a direct +
  // alias-aware lookup so a stale (merged) key still resolves.
  let row: ContactRow | null = null;

  if (email) {
    const byEmail = await db
      .select()
      .from(contacts)
      .where(and(eq(contacts.email, email), isNull(contacts.deletedAt)))
      .limit(1);
    row = byEmail[0] ?? null;
    if (!row) {
      const aliased = await resolveViaAlias(db, "email", email);
      row = aliased;
    }
    // Email arg is authoritative as the send target even if no contact row
    // exists yet — return it so a brand-new address can still be emailed.
    if (!row) {
      return { email, externalId: null, contactId: email };
    }
  } else if (userId) {
    const byExternal = await db
      .select()
      .from(contacts)
      .where(and(eq(contacts.externalId, userId), isNull(contacts.deletedAt)))
      .limit(1);
    row = byExternal[0] ?? null;
    if (!row) {
      row = await resolveViaAlias(db, "external", userId);
    }
    if (!row?.email) return null;
  } else {
    return null;
  }

  if (!row?.email) {
    // Email path with a matched row that has no email is impossible (matched on
    // email), so this only guards the userId path's missing-email case.
    return null;
  }

  return {
    email: row.email,
    externalId: row.externalId,
    contactId: row.id,
  };
}

/**
 * Resolve the live contact that OWNS a canonical history key, for the PRD 04
 * `contact_id` DUAL-WRITE and nothing else.
 *
 * WHAT IT IS FOR. Every history row (`user_events`, `journey_states`,
 * `bucket_memberships`, `email_sends`, `email_preferences`) is stored under a
 * canonical STRING key (`external_id ?? anonymous_id ?? id`). The dual-write
 * stamps the owning `contacts.id` alongside it at insert time, so this must
 * resolve EXACTLY the key the row is stored under — no widening, no minting.
 * A miss is a legal, expected `null`: the column is nullable bookkeeping and a
 * later backfill fills what this could not see. Callers wrap it per D6 (a
 * bookkeeping resolve may never fail the operation it rides on).
 *
 * WHY ALIAS-AWARE. Since PRD 03 a second device's anonymous id can live ONLY in
 * `contact_aliases` (the contact row already carries a different
 * `anonymous_id`), so a column-only probe would stamp NULL for that visitor
 * FOREVER — the backfill reads the same columns and would miss it too. The
 * alias probe is restricted to kinds `external`/`anonymous` because those are
 * the only kinds a CANONICAL key can be: folding in an `email`/`discord` alias
 * would resolve history that today resolves to nothing, which is a read-shape
 * change smuggled in through a write. When both kinds carry the value,
 * `external` wins — mirroring the canonical-key precedence `external_id ??
 * anonymous_id` so the answer is deterministic rather than index-order luck.
 *
 * WHY NOT {@link findByKey}. That one takes a `(kind, value)` pair, probes
 * aliases FIRST across every kind, and carries a uuid-as-external fallback with
 * merge/mint semantics attached — resolution for a WRITE that may change the
 * identity graph. This is a read-only ownership question about one already-fixed
 * string, so it stays a separate, narrower probe.
 */
export async function lookupContactIdByKey(
  db: Database,
  key: string,
): Promise<string | null> {
  const value = key?.trim();
  if (!value) return null;

  // (1) COLUMN probe — one statement over the three indexed identity columns a
  // canonical key can occupy (Postgres serves the OR as a BitmapOr). The uuid
  // leg is REGEX-GUARDED rather than cast (`id::text = $1`): a bare cast is
  // unindexed AND an unguarded `id = $1` throws 22P02 on a non-uuid key.
  const direct = await db
    .select({ id: contacts.id })
    .from(contacts)
    .where(
      and(
        isNull(contacts.deletedAt),
        or(
          eq(contacts.externalId, value),
          eq(contacts.anonymousId, value),
          UUID_REGEX.test(value) ? eq(contacts.id, value) : undefined,
        ),
      ),
    )
    .limit(1);
  if (direct[0]) return direct[0].id;

  // (2) ALIAS probe — only reached on a column miss. `deleted_at IS NULL` lives
  // INSIDE the join (the live-target rule, as in `findByKey`): an alias whose
  // target is soft-deleted must produce NO row rather than stamp a tombstone.
  const viaAlias = await db
    .select({ id: contacts.id })
    .from(contactAliases)
    .innerJoin(
      contacts,
      and(
        eq(contacts.id, contactAliases.contactId),
        isNull(contacts.deletedAt),
      ),
    )
    .where(
      and(
        eq(contactAliases.aliasValue, value),
        inArray(contactAliases.aliasKind, ["external", "anonymous"]),
      ),
    )
    .orderBy(
      sql`case when ${contactAliases.aliasKind} = 'external' then 0 else 1 end`,
    )
    .limit(1);
  return viaAlias[0]?.id ?? null;
}
