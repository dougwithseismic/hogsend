import { contactAliases, contacts, type Database } from "@hogsend/db";
import { and, eq, isNull, ne, or } from "drizzle-orm";
import { createLogger } from "../logger.js";
import {
  contactKey,
  mergePropertiesSql,
  normalizeEmailOrNull,
} from "./serialization.js";
import {
  ALIAS_REASON_RESOLVE,
  ContactProvenanceLostError,
  type ContactRow,
  type Kind,
  type ResolveKey,
  type Tx,
  UUID_PATTERN,
  UUID_REGEX,
} from "./types.js";

const logger = createLogger(process.env.LOG_LEVEL);

/**
 * True when `value` names an IDENTIFIED person: a live contact's canonical
 * `external_id` (or its `email` when that is its canonical key), OR — via the
 * identity table — any non-anonymous key a live contact holds, including a
 * merged loser's STALE key (PRD 07 T6b). Such a value must NOT be claimable by
 * a token-less publishable/unauthenticated caller as an "anon id" (the
 * feed-read and arrival-stamp forgery guard).
 *
 * A genuine browser anon id only ever matches a contact via `anonymous_id`
 * whose canonical key is that same anon id (the contact has no `external_id`)
 * — that is the caller's OWN anon contact and is allowed (returns false).
 *
 * Lives here beside `PublishableAnonymousMergeError` because it is the same
 * invariant read-side: consumed by `resolveFeedRecipient` (feed reads) and
 * `POST /v1/t/arrive` (arrival stamps).
 */
export async function collidesWithIdentified(
  db: Database,
  value: string,
): Promise<boolean> {
  // Alias leg (PRD 07 T6b). The identity table sees what the columns cannot:
  // a merged loser's STALE key stays aliased to its live survivor while the
  // loser row is soft-deleted and invisible to the column probe below. Any
  // non-anonymous alias on a live contact names an identified person — reject.
  // (Deliberately stricter than the column leg in one case: an identified
  // contact's email is rejected even when an `external_id` exists.)
  const aliasHit = await db
    .select({ id: contactAliases.id })
    .from(contactAliases)
    .innerJoin(contacts, eq(contacts.id, contactAliases.contactId))
    .where(
      and(
        eq(contactAliases.aliasValue, value),
        ne(contactAliases.aliasKind, "anonymous"),
        isNull(contacts.deletedAt),
      ),
    )
    .limit(1);
  if (aliasHit.length > 0) return true;

  // Column leg — the unbackfilled-registry backstop. A deployment that
  // upgraded past 0.57 without running `identity-alias-backfill` holds
  // pre-upgrade keys in the columns only; a guard that read aliases alone
  // would fail OPEN there. Keep both legs (PRD 07 re-spec).
  const rows = await db
    .select({
      id: contacts.id,
      externalId: contacts.externalId,
      email: contacts.email,
      anonymousId: contacts.anonymousId,
    })
    .from(contacts)
    .where(
      and(
        or(
          eq(contacts.externalId, value),
          eq(contacts.email, value),
          eq(contacts.anonymousId, value),
          // THE UUID LEG. A contact holding neither an `external_id` nor an
          // `anonymous_id` — an email-only CRM row, which is the ordinary
          // shape for an imported contact — is keyed on its ROW UUID, and
          // that key LEAVES THE SYSTEM (Hatchet payloads, `hs_t` tokens,
          // webhook payloads), so it is guessable in a way a browser-local
          // anon id is not. Without this leg every caller of this guard is
          // fail-OPEN for exactly those contacts: an unauthenticated surface
          // that accepts an `anonymous_id` will happily file events under a
          // real person's canonical key. `keysAnotherContact` below has
          // carried this leg, and this comment, since PRD 07; this one did
          // not, and the account-link cold `link_failed` screen inherited the
          // hole (verified by reproduction, not inference).
          ...(UUID_REGEX.test(value) ? [eq(contacts.id, value)] : []),
        ),
        isNull(contacts.deletedAt),
      ),
    );
  for (const row of rows) {
    // The supplied value is this contact's `external_id` → its rows are keyed
    // on it (identified). Reject.
    if (row.externalId === value) return true;
    // The supplied value is this contact's `email` AND that email is its
    // canonical key (no external_id) → identified rows are keyed on it. Reject.
    if (row.email === value && !row.externalId) return true;
    // The supplied value IS this contact's canonical key by uuid fallback
    // (neither string key set) → its history is keyed on it. Reject.
    if (row.id === value && !row.externalId && !row.anonymousId) return true;
  }
  return false;
}

/**
 * True when some OTHER live contact's canonical key (`external_id ??
 * anonymous_id ?? id`) is exactly `value` — i.e. `value` already keys that
 * person's string-keyed history.
 *
 * This is the precondition for ADOPTING history, and it is strictly stronger
 * than "no contact resolved by this anonymous key". Resolution probes the
 * ANONYMOUS namespace (`contacts.anonymous_id` + anonymous aliases), so a value
 * that is another contact's `external_id` — or, for a contact with neither key,
 * its row uuid — misses every probe while still keying all of that contact's
 * rows. Adopting on a resolution miss alone therefore lets a caller name
 * someone else's canonical key as their own `anonymousId` and have that
 * person's events, journey states, bucket memberships and sends repointed onto
 * the caller's contact.
 *
 * ATTACHING a key (writing the column / recording an alias) is not the same act
 * as ADOPTING one: attaching adds a resolution edge, adoption MOVES rows. Only
 * adoption is gated on this.
 */
export async function keysAnotherContact(
  tx: Tx,
  value: string,
  selfId: string,
): Promise<boolean> {
  // Alias leg (PRD 07 T6b). A value claimed by ANOTHER live contact — under
  // any kind — refuses the claim: same-kind re-claims are already blocked by
  // the `(kind, value)` unique index, so what this leg actually stops is the
  // CROSS-kind claim (someone else's key asserted as this caller's
  // `anonymousId`), which is the adoption-theft setup. It also sees a merged
  // loser's stale keys (aliased to the live survivor; the soft-deleted loser
  // row is invisible to the column probe below). The live-contact join keeps
  // the merge arm working: mid-merge, the loser is already soft-deleted, so
  // its own alias rows don't refuse the survivor's claim of its keys.
  const aliasHit = await tx
    .select({ id: contactAliases.id })
    .from(contactAliases)
    .innerJoin(contacts, eq(contacts.id, contactAliases.contactId))
    .where(
      and(
        eq(contactAliases.aliasValue, value),
        ne(contactAliases.contactId, selfId),
        isNull(contacts.deletedAt),
      ),
    )
    .limit(1);
  if (aliasHit.length > 0) return true;

  // Column leg — the unbackfilled-registry backstop (see
  // `collidesWithIdentified`).
  const rows = await tx
    .select({
      id: contacts.id,
      externalId: contacts.externalId,
      anonymousId: contacts.anonymousId,
    })
    .from(contacts)
    .where(
      and(
        or(
          eq(contacts.externalId, value),
          eq(contacts.anonymousId, value),
          // A contact with neither key is keyed on its row uuid, and that key
          // leaves the system (Hatchet payloads, hs_t tokens), so it is guessable
          // in a way a browser-local anon id is not.
          ...(UUID_REGEX.test(value) ? [eq(contacts.id, value)] : []),
        ),
        isNull(contacts.deletedAt),
      ),
    );
  for (const r of rows) {
    if (r.id === selfId) continue;
    if ((r.externalId ?? r.anonymousId ?? r.id) === value) return true;
  }
  return false;
}

/**
 * PRD 03 — THE single claim executor. Every supplied identity key the columns
 * cannot (or should not) hold becomes an identity row through this one path,
 * on the fill-in-link arm and the merge arm alike. The arms decide WHAT to
 * claim (and whether a free column also gets the legacy dual-write); this
 * function is the only place a claim is gated and recorded — the per-arm
 * inline-side-effect shape is what let the pre-PRD-03 if-arm ship ungated.
 *
 * Gate: `external` and `anonymous` claims are refused when the value is
 * another live contact's CANONICAL key (`keysAnotherContact`) — resolution
 * probes only the kind's own namespace, so "no candidate resolved" does not
 * mean "nobody owns this value", and while history is string-keyed a claim on
 * someone else's canonical key is the setup for theft (the adoption/repoint
 * primitives key on strings until PRD 05). `email`/`discord` need no gate:
 * neither is ever canonical, so neither ever keyed history — nothing to steal.
 * The gate result is memoised per value (`foreignMemo`) so a caller probing
 * the same value twice issues one query.
 *
 * A refused claim is silent + logged (`identity.claim.refused_foreign_key`,
 * kind + contact id, NEVER the value — it is another person's identifier):
 * throwing would 500 an ingest that looks legitimate to its caller.
 *
 * Returns:
 *  - "refused" — foreign canonical key; the caller must skip the column write,
 *    the adoption and the `mergedKeys` report as well.
 *  - "claimed" — THIS call inserted the `(kind, value)` row. The first-claim
 *    signal adoption reads: structural idempotence via the unique index +
 *    `returning()`, replacing the bespoke `anonAliasAlreadyHeld` probe (a
 *    repeat resolve conflicts, returns nothing, and re-fires nothing — the
 *    re-stitch-storm guard, now enforced by the index instead of remembered).
 *  - "held" — the row already existed (repeat resolve, or a merge/backfill
 *    wrote it first); nothing to adopt or report.
 */
export async function claimIdentityKey(
  tx: Tx,
  row: ContactRow,
  key: ResolveKey,
  foreignMemo: Map<string, boolean>,
): Promise<"refused" | "claimed" | "held"> {
  if (key.kind === "external" || key.kind === "anonymous") {
    let foreign = foreignMemo.get(key.value);
    if (foreign === undefined) {
      foreign = await keysAnotherContact(tx, key.value, row.id);
      foreignMemo.set(key.value, foreign);
    }
    if (foreign) {
      logger.warn("identity.claim.refused_foreign_key", {
        kind: key.kind,
        contactId: row.id,
      });
      return "refused";
    }
  }

  const inserted = await tx
    .insert(contactAliases)
    .values({
      contactId: row.id,
      aliasKind: key.kind,
      aliasValue: key.value,
      fromContactId: null,
      reason: "promote",
    })
    .onConflictDoNothing({
      target: [contactAliases.aliasKind, contactAliases.aliasValue],
    })
    .returning({ id: contactAliases.id });
  return inserted.length > 0 ? "claimed" : "held";
}

/**
 * Look up the single live contact owning `(kind, value)`. Probe order (PRD 02
 * T5 — the identity table is the source of truth):
 *
 *   1. ALIAS-FIRST — one joined statement over `contact_aliases` → `contacts`.
 *      The `deleted_at IS NULL` predicate lives INSIDE the join on purpose: an
 *      alias whose target is soft-deleted must produce NO row, so the probe
 *      falls through rather than resolving a tombstone (the live-target rule).
 *   2. Identity-column probe — unchanged; covers keys that predate the alias
 *      backfill and keys whose alias row is dead.
 *   3. Row-uuid fallback (external keys only) — unchanged, still last.
 *
 * With an empty `contact_aliases` this behaves exactly as the old column-first
 * order did, which is what makes the flip revertable.
 */
/**
 * Single-statement alias probe (`contact_aliases` → live `contacts`).
 * Shared by {@link findByKey} and the lock-free warm-resolve fast path in
 * `resolver.ts` (PRD 12 B1): a hit proves the key already owns a live alias
 * row, so warm callers can skip `ensureIdentityAliases` and the advisory-lock
 * transaction when no mutation beyond `last_seen_at` is required.
 */
export async function findByKeyViaAlias(
  db: Database | Tx,
  key: ResolveKey,
): Promise<ContactRow | null> {
  const viaAlias = await db
    .select({ contact: contacts })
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
        eq(contactAliases.aliasKind, key.kind),
        eq(contactAliases.aliasValue, key.value),
      ),
    )
    .limit(1);
  return viaAlias[0]?.contact ?? null;
}

export async function findByKey(
  tx: Tx,
  key: ResolveKey,
): Promise<ContactRow | null> {
  // (1) Alias probe FIRST. Single round trip; served by the
  // `contact_aliases_kind_value_idx` unique index plus a PK join.
  const viaAlias = await findByKeyViaAlias(tx, key);
  if (viaAlias) return viaAlias;

  // (2) Identity-column probe — unchanged.
  const column =
    key.kind === "external"
      ? contacts.externalId
      : key.kind === "email"
        ? contacts.email
        : key.kind === "anonymous"
          ? contacts.anonymousId
          : contacts.discordId;

  const direct = await tx
    .select()
    .from(contacts)
    .where(and(eq(column, key.value), isNull(contacts.deletedAt)))
    .limit(1);
  if (direct[0]) return direct[0];

  // Row-id fallback (external keys only): an email-only / anonymous-only
  // contact's canonical key (`external_id ?? anonymous_id ?? id`) IS its row id,
  // and that key leaves the system — in Hatchet event payloads, outbound
  // destination `userId`s, and `hs_t` identity tokens. When such a key round-trips
  // back through ingest as a `userId` (e.g. a PostHog webhook forwarding events
  // for a person identified via the `hs_t` stitch), it must resolve to the SAME
  // contact, not mint a duplicate keyed by the old row's id.
  if (key.kind === "external" && UUID_PATTERN.test(key.value)) {
    const byId = await tx
      .select()
      .from(contacts)
      .where(and(eq(contacts.id, key.value), isNull(contacts.deletedAt)))
      .limit(1);
    return byId[0] ?? null;
  }

  return null;
}

/**
 * ENGINE-INTERNAL provenance pin (see {@link resolveOrCreateContact}'s
 * `contactId`). Resolve to the EXACT subject row by its unforgeable uuid PK and
 * fold there — never value-probing, never minting. Serializes on the row PK via
 * `FOR UPDATE`, so a concurrent collide-MERGE that soft-deletes this row as a
 * loser blocks on / is observed by this pin (rather than racing the mismatched
 * `external:value` vs `anonymous:value` advisory locks). If the row was merged
 * away (soft-deleted), follow the server-authored merge-alias chain to the live
 * SURVIVOR by row id — independent of alias kind/value, closing the post-merge
 * anon-alias residual. A hard-deleted/unfollowable subject throws
 * {@link ContactProvenanceLostError} (the caller drops the event, never mints).
 */
export async function resolveByContactId(
  tx: Tx,
  contactId: string,
  ctx: { patch: Record<string, unknown>; hasPatch: boolean },
): Promise<{
  id: string;
  resolvedKey: string;
  created: boolean;
  linked: boolean;
  merged: boolean;
}> {
  let row: ContactRow | null =
    (
      await tx
        .select()
        .from(contacts)
        .where(eq(contacts.id, contactId))
        .for("update")
        .limit(1)
    )[0] ?? null;
  if (!row || row.deletedAt) {
    row = await followToSurvivor(tx, contactId);
  }
  if (!row) throw new ContactProvenanceLostError(contactId);
  const set: Record<string, unknown> = {
    lastSeenAt: new Date(),
    updatedAt: new Date(),
  };
  if (ctx.hasPatch) set.properties = mergePropertiesSql(ctx.patch);
  await tx.update(contacts).set(set).where(eq(contacts.id, row.id));
  return {
    id: row.id,
    resolvedKey: contactKey(row),
    created: false,
    linked: false,
    merged: false,
  };
}

/**
 * Follow the server-authored merge-alias chain from a (soft-deleted loser)
 * `contacts.id` to the live SURVIVOR row, re-locking each hop `FOR UPDATE`.
 * Bounded (merge-of-a-merge) to a small cap. Keyed on `from_contact_id` — the
 * unforgeable row id, never a value — so an attacker-plantable key can never
 * steer it. Returns the live survivor or null (hard-deleted / chain broken).
 */
export async function followToSurvivor(
  tx: Tx,
  lostId: string,
): Promise<ContactRow | null> {
  let cursor = lostId;
  for (let i = 0; i < 8; i++) {
    const alias = (
      await tx
        .select({ contactId: contactAliases.contactId })
        .from(contactAliases)
        .where(eq(contactAliases.fromContactId, cursor))
        .limit(1)
    )[0];
    if (!alias?.contactId) return null;
    const survivor: ContactRow | undefined = (
      await tx
        .select()
        .from(contacts)
        .where(eq(contacts.id, alias.contactId))
        .for("update")
        .limit(1)
    )[0];
    if (!survivor) return null;
    if (!survivor.deletedAt) return survivor;
    cursor = alias.contactId;
  }
  return null;
}

/** RECORD a contact_aliases row per loser key → survivor (reason 'merge'). */
export async function recordMergeAliases(
  tx: Tx,
  survivorId: string,
  loser: ContactRow,
): Promise<void> {
  const aliasRows: {
    contactId: string;
    aliasKind: Kind;
    aliasValue: string;
    fromContactId: string;
    reason: string;
  }[] = [];
  if (loser.externalId) {
    aliasRows.push({
      contactId: survivorId,
      aliasKind: "external",
      aliasValue: loser.externalId,
      fromContactId: loser.id,
      reason: "merge",
    });
  }
  if (loser.email) {
    aliasRows.push({
      contactId: survivorId,
      aliasKind: "email",
      aliasValue: loser.email,
      fromContactId: loser.id,
      reason: "merge",
    });
  }
  if (loser.anonymousId) {
    aliasRows.push({
      contactId: survivorId,
      aliasKind: "anonymous",
      aliasValue: loser.anonymousId,
      fromContactId: loser.id,
      reason: "merge",
    });
  }
  // discord_id is a resolvable key, so a stale loser snowflake must still
  // resolve to the survivor after the soft-delete takes the loser out of
  // findByKey's direct lookup. Additive — it never conflicts with the
  // external/anonymous id-fallback alias below (a discord-only loser produces
  // BOTH this discord alias AND the id→external alias).
  if (loser.discordId) {
    aliasRows.push({
      contactId: survivorId,
      aliasKind: "discord",
      aliasValue: loser.discordId,
      fromContactId: loser.id,
      reason: "merge",
    });
  }
  // When the loser had neither external_id nor anonymous_id, its CANONICAL key
  // (`external_id ?? anonymous_id ?? id`) was its row id — and that key has
  // circulated (Hatchet payloads, outbound `userId`s, `hs_t` tokens). Alias it
  // as an external key so a round-trip still resolves to the survivor after the
  // soft-delete takes the row out of findByKey's id fallback.
  if (!loser.externalId && !loser.anonymousId) {
    aliasRows.push({
      contactId: survivorId,
      aliasKind: "external",
      aliasValue: loser.id,
      fromContactId: loser.id,
      reason: "merge",
    });
  }

  if (aliasRows.length === 0) return;

  // On conflict (a stale key already aliases somewhere), re-point it to this
  // survivor — the most recent merge wins.
  await tx
    .insert(contactAliases)
    .values(aliasRows)
    .onConflictDoUpdate({
      target: [contactAliases.aliasKind, contactAliases.aliasValue],
      set: {
        contactId: survivorId,
        fromContactId: loser.id,
        reason: "merge",
        updatedAt: new Date(),
      },
    });
}

/**
 * PRD 02 T2 — the identity-table dual-write. Ensures a `contact_aliases` row
 * exists for EVERY identity column the contact carries after a resolve (create /
 * fill-in-link / collide-merge survivor). Runs inside the resolver transaction
 * on the hottest write path in the engine, so it is shaped for the steady
 * state:
 *
 *   1. ONE batched SELECT over the row's `(kind, value)` pairs (≤4 rows via the
 *      unique index). On a repeat resolve every pair already exists and this is
 *      the ONLY statement — no insert, no conflict churn, no `updated_at` writes.
 *   2. ONE batched INSERT for the missing pairs only, `onConflictDoNothing` on
 *      `(alias_kind, alias_value)` as the race guard (concurrent resolvers for
 *      the same key already serialize on the advisory locks; a cross-key race
 *      lands here and is silently deduped). Never a per-key loop.
 *
 * A pair owned by a DIFFERENT contact is never repointed (the backfill's
 * "never steals" rule, applied online) — it is skipped and logged as
 * `identity.alias.conflict` with the KIND and contact id only, never the value
 * (alias values are emails and account ids). Rows written here carry
 * `reason: 'resolve'` and `from_contact_id: NULL` — "this contact holds this
 * key right now", the index entry, not a provenance event — so the existing
 * `promote`/`merge` writers (which always run BEFORE this in their arms) win
 * the conflict and keep their provenance.
 *
 * The email pair is NORMALIZED (`normalizeEmail`) even when the legacy column
 * value is mixed-case, because the alias probe compares against the normalized
 * value the resolver always supplies.
 */
export async function ensureIdentityAliases(
  tx: Tx,
  row: ContactRow,
): Promise<void> {
  const email = normalizeEmailOrNull(row.email);
  const pairs: { kind: Kind; value: string }[] = [];
  if (row.externalId) pairs.push({ kind: "external", value: row.externalId });
  if (email) pairs.push({ kind: "email", value: email });
  if (row.anonymousId)
    pairs.push({ kind: "anonymous", value: row.anonymousId });
  if (row.discordId) pairs.push({ kind: "discord", value: row.discordId });
  if (pairs.length === 0) return;

  const existing = await tx
    .select({
      aliasKind: contactAliases.aliasKind,
      aliasValue: contactAliases.aliasValue,
      contactId: contactAliases.contactId,
    })
    .from(contactAliases)
    .where(
      or(
        ...pairs.map((p) =>
          and(
            eq(contactAliases.aliasKind, p.kind),
            eq(contactAliases.aliasValue, p.value),
          ),
        ),
      ),
    );

  const held = new Map(
    existing.map((r) => [`${r.aliasKind}|${r.aliasValue}`, r.contactId]),
  );
  const foreignKinds = existing
    .filter((r) => r.contactId !== row.id)
    .map((r) => r.aliasKind);
  if (foreignKinds.length > 0) {
    logger.warn("identity.alias.conflict", {
      contactId: row.id,
      kinds: foreignKinds,
    });
  }

  const missing = pairs.filter((p) => !held.has(`${p.kind}|${p.value}`));
  if (missing.length === 0) return;

  await tx
    .insert(contactAliases)
    .values(
      missing.map((p) => ({
        contactId: row.id,
        aliasKind: p.kind,
        aliasValue: p.value,
        fromContactId: null,
        reason: ALIAS_REASON_RESOLVE,
      })),
    )
    .onConflictDoNothing({
      target: [contactAliases.aliasKind, contactAliases.aliasValue],
    });
}

/**
 * PRD 02 T1 — the erasure hook. Deletes EVERY `contact_aliases` row whose
 * `contact_id` is the erased contact — no `reason` filter, no `from_contact_id`
 * filter. Two earlier revisions of this rule each kept a subset and each kept a
 * leak: `promote` rows hold the person's own email; ABSORBED rows
 * (`from_contact_id` set) hold the same human's pre-merge email in the common
 * merge. The erasure question is "whose data is this?", and for any row keyed
 * to the erased contact the answer is always *theirs*.
 *
 * This does NOT strand `followToSurvivor`: that walk follows rows by
 * `from_contact_id = <loser>`, and those rows live under the SURVIVOR's
 * `contact_id` — erasing a loser touches none of them, and erasing a survivor
 * makes the chain into it moot (the alias probe only resolves live contacts).
 *
 * Called from both soft-delete sites (`softDeleteContact` and the admin
 * `DELETE /v1/admin/contacts/:id` route) inside their transactions. The merge
 * path's loser soft-delete is deliberately NOT a caller — a merge is a fold,
 * not an erasure, and its aliases (pointing at the survivor) are the mechanism
 * that keeps the loser's stale keys resolving.
 */
export async function deleteIdentityAliasesForContact(
  db: Database | Tx,
  contactId: string,
): Promise<void> {
  await db
    .delete(contactAliases)
    .where(eq(contactAliases.contactId, contactId));
}

/** Alias-aware lookup helper (mirrors findByKey's alias probe but on the
 * top-level db handle, no tx). Engine-internal export: `resolveRecipient`
 * below and the feed's anonymous-recipient resolver (PRD 03 T5 — a second
 * device's anon id lives ONLY as an identity row) both fall back to it after
 * their column probes miss. */
export async function resolveViaAlias(
  db: Database | Tx,
  kind: Kind,
  value: string,
): Promise<ContactRow | null> {
  const alias = await db
    .select({ contactId: contactAliases.contactId })
    .from(contactAliases)
    .where(
      and(
        eq(contactAliases.aliasKind, kind),
        eq(contactAliases.aliasValue, value),
      ),
    )
    .limit(1);
  if (!alias[0]) return null;

  const rows = await db
    .select()
    .from(contacts)
    .where(and(eq(contacts.id, alias[0].contactId), isNull(contacts.deletedAt)))
    .limit(1);
  return rows[0] ?? null;
}
