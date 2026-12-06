import {
  bucketMemberships,
  contacts,
  crmLinks,
  deals,
  emailPreferences,
  emailSends,
  journeyStates,
  userEvents,
} from "@hogsend/db";
import { eq, inArray } from "drizzle-orm";
import {
  claimIdentityKey,
  ensureIdentityAliases,
  recordMergeAliases,
} from "./aliases.js";
import {
  adoptOrphanHistory,
  foldBucketMemberships,
  foldEmailPreferences,
  foldGroupMemberships,
  foldJourneyStates,
  foldLinkedAccounts,
} from "./folds.js";
import {
  contactKey,
  foldLayer,
  mergePropertiesSql,
  pickSurvivor,
  stripNulls,
} from "./serialization.js";
import { adoptedContactId } from "./subject-tables.js";
import type {
  ContactRow,
  Kind,
  MergedLinkUnlink,
  ResolveCtx,
  ResolveKey,
  Tx,
} from "./types.js";

/**
 * Single matching row: claim every supplied identity key the row does not
 * already hold (column when free — the legacy dual-write — identity row
 * ALWAYS), apply the property patch, then repoint/adopt history where the
 * claims require it.
 *
 * PRD 03 shape — the arm PLANS, {@link claimIdentityKey} EXECUTES: one ordered
 * pass over the supplied keys replaces the old per-kind attach branches, whose
 * arm-local side effects are how the if-arm shipped without the foreign-key
 * gate. "The column is taken" is a non-event now: a second/third value per
 * kind is just another identity row, for every kind alike.
 */
export async function fillInLink(
  tx: Tx,
  row: ContactRow,
  ctx: ResolveCtx,
): Promise<{
  id: string;
  resolvedKey: string;
  mergedKeys?: string[];
  mergedIdentifiedKeys?: string[];
  /** Shape parity with {@link mergeContacts} (PRD 04); a fill-in-link never
   * touches `linked_accounts`, so this arm never sets it. */
  linkUnlinks?: MergedLinkUnlink[];
}> {
  const set: Record<string, unknown> = {
    lastSeenAt: new Date(),
    updatedAt: new Date(),
  };

  // The contact's canonical string key BEFORE this fill (external_id ??
  // anonymous_id ?? id). Attaching an external_id (or anonymous_id where none
  // existed) flips this key — its existing string-keyed history must follow
  // (risk 1), else entry-limit guards / history checks query under the new key
  // and silently miss the pre-link history.
  const oldKey = contactKey(row);
  let nextExternalId = row.externalId;
  let nextAnonymousId = row.anonymousId;

  // The supplied keys, in the resolver's precedence order. `current` is the
  // column value the row holds for that kind today; `column` names the legacy
  // dual-write slot (retired in PRD 07). Note discord_id / email are attachable
  // resolvable keys but NEVER the canonical key (external_id ?? anonymous_id ??
  // id) — gaining either never flips the canonical key, so neither touches
  // nextExternalId/nextAnonymousId below.
  const supplied: {
    kind: Kind;
    value: string;
    current: string | null;
    column: "externalId" | "email" | "anonymousId" | "discordId";
  }[] = [];
  if (ctx.userId)
    supplied.push({
      kind: "external",
      value: ctx.userId,
      current: row.externalId,
      column: "externalId",
    });
  if (ctx.email)
    supplied.push({
      kind: "email",
      value: ctx.email,
      current: row.email,
      column: "email",
    });
  if (ctx.anonymousId)
    supplied.push({
      kind: "anonymous",
      value: ctx.anonymousId,
      current: row.anonymousId,
      column: "anonymousId",
    });
  if (ctx.discordId)
    supplied.push({
      kind: "discord",
      value: ctx.discordId,
      current: row.discordId,
      column: "discordId",
    });

  // Keys THIS call was first to claim — the adoption/report signal. Refused
  // (foreign) keys never enter it; repeat claims conflict on the unique index
  // and never re-enter it. A person browses from more than one device, and
  // `contacts.anonymous_id` holds exactly one — `contact_aliases` is the
  // multi-key table, and `findByKey` reads it first, so any claimed value
  // resolves back here once recorded.
  const foreignMemo = new Map<string, boolean>();
  const claimed: ResolveKey[] = [];

  for (const s of supplied) {
    // Hottest path there is (every repeat page view from a known device): the
    // value is already the row's column value — nothing to claim, no queries.
    if (s.value === s.current) continue;

    const outcome = await claimIdentityKey(
      tx,
      row,
      { kind: s.kind, value: s.value },
      foreignMemo,
    );
    // A refused (foreign-canonical-key) claim skips EVERYTHING for this key:
    // no column write (an external write would flip the canonical key and
    // repoint the claimant's history INTO a string someone else's rows key
    // on), no identity row, no adoption, no mergedKeys report.
    if (outcome === "refused") continue;

    if (s.current == null) {
      // Legacy dual-write: the column when it happens to be free (PRD 07
      // retires the columns; writing them keeps every column-only reader
      // working until then).
      set[s.column] = s.value;
      if (s.kind === "external") nextExternalId = s.value;
      if (s.kind === "anonymous") nextAnonymousId = s.value;
    }
    if (outcome === "claimed") claimed.push({ kind: s.kind, value: s.value });
  }

  // First-touch provenance: only stamp when the row has none, so an inbound
  // contact that a Source later re-touches keeps its original origin.
  if (ctx.source && !row.source) {
    set.source = ctx.source;
    set.sourcedAt = ctx.sourcedAt ?? new Date();
  }
  if (ctx.hasPatch) {
    set.properties = mergePropertiesSql(ctx.patch);
  }

  await tx.update(contacts).set(set).where(eq(contacts.id, row.id));

  // Adopt the contact's own orphan history (stamp-only since T9; nothing
  // rewrites the string key anymore). The updated row carries the post-fill
  // keys the fold scopes resolve ownership with.
  const newKey = nextExternalId ?? nextAnonymousId ?? row.id;
  // §5.3 emission point 2 (canonical-key flip): when the key flips, the OLD key
  // is folded into the NEW one. MF-3 gate — only emit a merge when `oldKey` was
  // an anonymous/uuid key (never an `external_id` being superseded; that is the
  // twin case, OQ-1). In practice a flip in fillInLink only fires when the row
  // had NO external_id (attaching one never happens to an already-external row),
  // so `oldKey` is structurally always anon/uuid here — the explicit gate guards
  // the invariant regardless.
  const updatedRow: ContactRow = {
    ...row,
    externalId: nextExternalId,
    anonymousId: nextAnonymousId,
    email: (set.email as string | undefined) ?? row.email,
    // Post-fill discord id: not part of the canonical key, but the PRD 02
    // dual-write below records an alias per column the row NOW carries.
    discordId: (set.discordId as string | undefined) ?? row.discordId,
  };

  let mergedKeys: string[] | undefined;
  let mergedIdentifiedKeys: string[] | undefined;
  // T9: adoption is unconditional — with nothing keyed on the canonical key,
  // "did the key flip" no longer decides whether history is stamped. Orphans
  // under the pre-fill key are adopted either way (idempotent when there are
  // none); the flip test now gates only the analytics REPORT.
  await adoptOrphanHistory(tx, oldKey, updatedRow);
  if (newKey !== oldKey) {
    const oldKeyWasExternalId =
      row.externalId != null && oldKey === row.externalId;
    if (oldKeyWasExternalId) {
      mergedIdentifiedKeys = [oldKey];
    } else {
      mergedKeys = [oldKey];
    }
  }

  // ADOPT ORPHANED ANON HISTORY — the second-order effect of refusing to mint
  // on observation. When an anon id is newly claimed but does NOT become the
  // canonical key (the row already had an `external_id`), the flip test above is
  // false, so nothing above this moves the history keyed on that anon id.
  //
  // That is the docs sign-in order exactly: the server-side fold resolves
  // { email, userId } with no anon id and CREATES the row already carrying
  // `external_id`; the browser's `identify()` then arrives with the anon id and
  // lands here. Before observation-refusal shipped, a contact row existed for
  // the anon id and the collide-MERGE arm adopted its history; refusal removed
  // that row, and with it the only arm that did the adoption. Without this, a
  // visitor who browses anonymously and then registers keeps their contact but
  // loses every event, journey state, send and preference recorded before they
  // signed up.
  //
  // It also covers the SECOND-DEVICE shape, which the same refusal broke the
  // same way: the row's `anonymous_id` column is already taken by the first
  // device, so the id from a second one is claimed as an identity row above,
  // and its pre-sign-in history is adopted here.
  //
  // Adoption is ANONYMOUS-ONLY (claiming adds a resolution edge; adopting MOVES
  // rows — a second external/email/discord value never keyed this person's
  // history, so there is nothing to move; PRD 04 reunites externally-keyed rows
  // through the identity row instead). Foreign keys never reach this loop: the
  // claim path refused them before `claimed` was built. That refusal is the
  // ONLY thing standing between a caller and someone else's rows — this shape
  // carries a `userId`, so `restrictToAnonymous` is false by construction (it
  // requires `!userId`) and neither publishable clamp fires. A `userToken`
  // proves which account the caller is; it says nothing about which
  // `anonymousId` they may name, and a canonical key is a far weaker secret
  // than a browser-local id (it is frequently a sequential or public account
  // id). First-claim-only by construction (`claimed` is populated from the
  // insert's `returning()`), so a browser that identifies on every page load
  // cannot re-adopt or re-fire the analytics stitch — the re-stitch storm
  // guard, structural instead of remembered.
  for (const key of claimed) {
    if (key.kind !== "anonymous") continue;
    if (key.value === newKey || key.value === oldKey) continue;
    await adoptOrphanHistory(tx, key.value, updatedRow);
    // Reported so `mergeAnalyticsIdentities` still fires the anon→known stitch;
    // appended, since a key flip above may already have folded a uuid/anon key.
    mergedKeys = [...(mergedKeys ?? []), key.value];
  }

  // PRD 02 dual-write, AFTER the claim pass so newly-claimed keys keep their
  // `promote` provenance and only the row's pre-existing (pre-alias-era)
  // columns gain `resolve` rows. This is what backfills a hot contact whose
  // columns predate `contact_aliases`, without waiting for the offline job.
  await ensureIdentityAliases(tx, updatedRow);

  // `newKey` IS the post-fill canonical key (external_id ?? anonymous_id ?? id) —
  // the same value the old read-back derived.
  return { id: row.id, resolvedKey: newKey, mergedKeys, mergedIdentifiedKeys };
}

/**
 * 2-3 distinct rows collide. Pick the survivor (SURVIVOR RULE) and execute the
 * LOCKED 9-step re-point order, ALL in this one tx. Returns survivor id.
 */
export async function mergeContacts(
  tx: Tx,
  candidates: ContactRow[],
  ctx: ResolveCtx,
): Promise<{
  id: string;
  resolvedKey: string;
  mergedKeys?: string[];
  mergedIdentifiedKeys?: string[];
  linkUnlinks?: MergedLinkUnlink[];
}> {
  const { survivor, losers } = pickSurvivor(candidates);
  const survivorKey = contactKey(survivor);

  // §5.3 emission point 1 (collide-MERGE) accumulators. MF-2: a loser's
  // anonymous/uuid key is SAFE to absorb (it never identified a PostHog person);
  // a loser's `external_id` is an already-identified person PostHog refuses to
  // merge on the safe path — it is recorded as the twin residual, NEVER aliased.
  const safeLoserKeys: string[] = [];
  const identifiedLoserKeys: string[] = [];
  // PRD 04: every `linked_accounts` soft-unlink the fold performs, returned so
  // PRD 08 can emit `account.unlinked` post-commit. Never emitted in here.
  const linkMutations: MergedLinkUnlink[] = [];

  for (const loser of losers) {
    // The id is the last-resort key for a loser that has neither external nor
    // anonymous id (its user_id rows were keyed on contacts.id).
    const loserStrKeys = [loser.externalId, loser.anonymousId, loser.id].filter(
      (k): k is string => Boolean(k),
    );

    // MF-2 split: the SAFE-to-absorb key is the loser's anonymous/uuid key —
    // `loser.anonymousId`, or `loser.id` ONLY when the loser was never
    // identified (no external_id). When the loser HAS an external_id, that
    // external_id was its canonical key, so its events were captured under it
    // (identified) → residual; `loser.id` never carried events in that case, so
    // there is no safe key to alias from it.
    if (loser.externalId) {
      identifiedLoserKeys.push(loser.externalId);
      if (loser.anonymousId) safeLoserKeys.push(loser.anonymousId);
    } else {
      safeLoserKeys.push(loser.anonymousId ?? loser.id);
    }

    // (ii) user_events `contact_id` stamp — the ADOPTION half only (NULL rows:
    // history the loser's keys accumulated before any contact existed). PRD 07
    // T7 deleted the paired `user_id` rewrite: the key stays frozen at its
    // write-time value and ownership rides the FK. Rows already owned by the
    // LOSER keep `loser.id` here and are re-pointed wholesale by (vi-b-hist)
    // below, which is the one statement that may overwrite a non-NULL owner.
    // Splitting it that way keeps a single rule in the fragment (never take a
    // row from another contact) and one explicit, auditable place where a
    // merge does.
    await tx
      .update(userEvents)
      .set({
        contactId: adoptedContactId(userEvents.contactId, survivor.id),
      })
      .where(inArray(userEvents.userId, loserStrKeys));

    // (iii) journey_states — exit the loser's duplicate active/waiting row when
    // the survivor already holds an active/waiting row in the same journey
    // (respect uq_user_journey_active), THEN rewrite user_id/user_email.
    await foldJourneyStates(tx, survivorKey, loserStrKeys, survivor, loser.id);

    // (iv) email_sends: `contact_id` stamp (NULL-guarded, as (ii)) + the
    // userEmail denorm. `user_id` frozen (PRD 07 T7); the address denorm still
    // updates because it feeds person-level send history, not identity.
    await tx
      .update(emailSends)
      .set({
        contactId: adoptedContactId(emailSends.contactId, survivor.id),
        ...(survivor.email ? { userEmail: survivor.email } : {}),
      })
      .where(inArray(emailSends.userId, loserStrKeys));

    // (v) bucket_memberships — soft-leave the loser's duplicate active
    // membership when the survivor already holds one in the same bucket (respect
    // uq_user_bucket_active, preserve survivor's dwell clock), THEN rewrite.
    await foldBucketMemberships(
      tx,
      survivorKey,
      loserStrKeys,
      survivor.id,
      loser.id,
    );

    // (vi) email_preferences FOLD (never blind-rewrite — risk 6).
    await foldEmailPreferences(
      tx,
      loserStrKeys,
      survivorKey,
      survivor.id,
      loser.id,
    );

    // (vi-b) deals + crm_links re-point: these carry contact_id uuid FKs
    // (not user keys), which the key rewrites above never touch. Without
    // this, the loser's open deal is orphaned on a soft-deleted row — the
    // survivor's next stage event/trigger would mint a SECOND deal (and a
    // duplicate deal.sold). Neither table has a unique index on contact_id,
    // so plain UPDATEs suffice.
    await tx
      .update(deals)
      .set({ contactId: survivor.id })
      .where(eq(deals.contactId, loser.id));
    await tx
      .update(crmLinks)
      .set({ contactId: survivor.id })
      .where(eq(crmLinks.contactId, loser.id));

    // (vi-b-hist) the five HISTORY tables' `contact_id` re-point (PRD 04 T3).
    // Same shape as the deals/crm_links repoints above: a uuid column the
    // key stamps above never touch.
    //
    // PRD 05 T3: `contact_id` IS now a unique-index column on three of these
    // five (migration 0071), so "plain UPDATEs suffice" is no longer true on its
    // own — it holds only because the folds above ran FIRST and already know
    // about `contact_id`. {@link foldScopes} makes each fold read the survivor's
    // occupancy AND the loser's rows by `user_id` OR `contact_id`, so by the
    // time these statements run, every loser row that would have duplicated a
    // survivor row inside a contact-scoped index has been exited, left or
    // deleted. That is the invariant these three statements depend on; widen a
    // fold's scope, never this.
    // Deliberately lands AHEAD of the dual-write that populates the column
    // (PRD 04 D9/D10): while every row is still NULL this is a pure no-op, and
    // the moment the dual-write starts, merges are already correct. Shipped in
    // the other order, every merge in between would strand history rows
    // pointing at a soft-deleted loser contact.
    //
    // It is also the OVERWRITE half of the stamps above: those touch only
    // rows nobody owned (the {@link adoptedContactId} NULL guard), so the
    // loser-OWNED rows arrive here still carrying `loser.id` and this is what
    // moves them. Between the two halves, every row the merge folds carries
    // the survivor's uuid while `user_id` stays frozen at its write-time
    // value (PRD 07 T7). Runs after the stamps rather than before because it
    // filters on `contact_id`, not `user_id`, and re-running the pair changes
    // nothing (`contact_id = loser.id` matches zero rows twice).
    await tx
      .update(userEvents)
      .set({ contactId: survivor.id })
      .where(eq(userEvents.contactId, loser.id));
    await tx
      .update(journeyStates)
      .set({ contactId: survivor.id })
      .where(eq(journeyStates.contactId, loser.id));
    await tx
      .update(bucketMemberships)
      .set({ contactId: survivor.id })
      .where(eq(bucketMemberships.contactId, loser.id));
    await tx
      .update(emailSends)
      .set({ contactId: survivor.id })
      .where(eq(emailSends.contactId, loser.id));
    await tx
      .update(emailPreferences)
      .set({ contactId: survivor.id })
      .where(eq(emailPreferences.contactId, loser.id));

    // (vi-c) group_memberships FOLD: another contact_id uuid FK the key
    // rewrites never touch. The loser is SOFT-deleted, so `onDelete: cascade`
    // never fires — without this the loser's memberships are stranded on a dead
    // row (the survivor's drawer shows "no groups", and the group's member
    // count/list disagree). uq(group_id, contact_id) forbids a blind rewrite
    // when BOTH already belong to the same group, so fold-then-rewrite.
    await foldGroupMemberships(tx, survivor.id, loser.id);

    // (vi-d) linked_accounts FOLD — the same stranding failure as (vi-c), with
    // an extra wrinkle: the singleton partial-unique index forbids a blind
    // repoint. See foldLinkedAccounts.
    linkMutations.push(
      ...(await foldLinkedAccounts(tx, survivor.id, loser.id)),
    );

    // (ix) RECORD aliases for each loser key → survivor.
    await recordMergeAliases(tx, survivor.id, loser);
  }

  // (vii) FOLD properties: survivor wins over losers; then the call's patch wins
  // last. timezone = survivor ?? loser; firstSeenAt = least. DEEP_MERGE_KEYS
  // (e.g. `discord`) are sub-object-merged at each fold layer (foldLayer) so a
  // loser/survivor/patch that carries only a subset of the nested object's
  // fields doesn't clobber the rest — matching mergePropertiesSql's exception.
  let foldedProps: Record<string, unknown> = {};
  for (const loser of losers) {
    foldedProps = foldLayer(
      foldedProps,
      (loser.properties ?? {}) as Record<string, unknown>,
    );
  }
  foldedProps = foldLayer(
    foldedProps,
    (survivor.properties ?? {}) as Record<string, unknown>,
  );
  if (ctx.hasPatch) {
    foldedProps = foldLayer(foldedProps, ctx.patch);
  }
  // §2.1: an explicit null in the call's patch clears a key — drop null-valued
  // keys from the folded result (matching mergePropertiesSql's strip-nulls).
  foldedProps = stripNulls(foldedProps);

  const survivorTimezone =
    survivor.timezone ?? losers.find((l) => l.timezone)?.timezone ?? null;
  const earliestFirstSeen = [survivor, ...losers].reduce(
    (min, r) => (r.firstSeenAt < min ? r.firstSeenAt : min),
    survivor.firstSeenAt,
  );

  // Fill any identity keys the survivor is missing but a loser owned / the call
  // supplied, so the merged row carries the full identity.
  const survivorSet: Record<string, unknown> = {
    properties: foldedProps,
    timezone: survivorTimezone,
    firstSeenAt: earliestFirstSeen,
    lastSeenAt: new Date(),
    updatedAt: new Date(),
  };
  if (!survivor.externalId) {
    const fromLoser = losers.find((l) => l.externalId)?.externalId;
    const next = ctx.userId ?? fromLoser;
    if (next) survivorSet.externalId = next;
  }
  if (!survivor.email) {
    const fromLoser = losers.find((l) => l.email)?.email;
    const next = ctx.email ?? fromLoser;
    if (next) survivorSet.email = next;
  }
  if (!survivor.anonymousId) {
    const fromLoser = losers.find((l) => l.anonymousId)?.anonymousId;
    const next = ctx.anonymousId ?? fromLoser;
    if (next) survivorSet.anonymousId = next;
  }
  // discord_id lands on the survivor (from the call or a loser), but it is
  // NEVER the canonical key — so it is intentionally NOT folded into
  // newSurvivorKey below and a discord-only merge does no history re-point. The
  // losers are soft-deleted FIRST (below) so the partial-unique discord_id index
  // is freed before this copy.
  if (!survivor.discordId) {
    const fromLoser = losers.find((l) => l.discordId)?.discordId;
    const next = ctx.discordId ?? fromLoser;
    if (next) survivorSet.discordId = next;
  }
  // Provenance (best-effort): the survivor keeps its own source; only when it
  // has none does it adopt the call's, else the earliest-sourced loser's — so a
  // merge never erases a recorded origin but also never invents survivor state.
  if (!survivor.source) {
    const sourcedLoser = losers
      .filter((l) => l.source)
      .sort(
        (a, b) =>
          (a.sourcedAt?.getTime() ?? Number.POSITIVE_INFINITY) -
          (b.sourcedAt?.getTime() ?? Number.POSITIVE_INFINITY),
      )[0];
    const nextSource = ctx.source ?? sourcedLoser?.source ?? undefined;
    if (nextSource) {
      survivorSet.source = nextSource;
      survivorSet.sourcedAt = ctx.source
        ? (ctx.sourcedAt ?? new Date())
        : (sourcedLoser?.sourcedAt ?? new Date());
    }
  }

  // (viii) Soft-delete the losers FIRST — frees their external_id/email/
  // anonymous_id from the partial-unique indexes (WHERE deleted_at IS NULL) —
  // THEN copy keys onto the survivor. Reverse order self-collides (risk 4).
  await tx
    .update(contacts)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(
      inArray(
        contacts.id,
        losers.map((l) => l.id),
      ),
    );

  await tx
    .update(contacts)
    .set(survivorSet)
    .where(eq(contacts.id, survivor.id));

  // The survivor as it stands AFTER the update above — what the claim step and
  // the PRD 02 dual-write below both key off.
  const postSurvivor: ContactRow = {
    ...survivor,
    externalId:
      (survivorSet.externalId as string | undefined) ?? survivor.externalId,
    email: (survivorSet.email as string | undefined) ?? survivor.email,
    anonymousId:
      (survivorSet.anonymousId as string | undefined) ?? survivor.anonymousId,
    discordId:
      (survivorSet.discordId as string | undefined) ?? survivor.discordId,
  };

  // PRD 03 T4 — claim CALL-supplied keys the survivor's columns could not
  // hold. Loser-held keys already survive as identity rows via
  // `recordMergeAliases`; the only drop left was a ctx key when the survivor's
  // column was already occupied — each `if (!survivor.<column>)` block above
  // picks one value and used to discard the rest. Runs AFTER the loser
  // soft-delete (the partial-unique live indexes are already free — the same
  // ordering the survivorSet copy depends on) and AFTER the survivor update.
  // Same gate as fill-in-link: an external/anonymous value that is another
  // live contact's canonical key is refused, not aliased — a merge arm reached
  // with a foreign key (one the candidate probes never matched) must not mint
  // a resolution edge to someone else's person. NO adoption here: every
  // absorbed candidate key's history was already folded by the loser rewrites
  // above; a claimed second value never keyed history at all.
  {
    const foreignMemo = new Map<string, boolean>();
    const unheld: ResolveKey[] = [];
    if (ctx.userId && ctx.userId !== postSurvivor.externalId)
      unheld.push({ kind: "external", value: ctx.userId });
    if (ctx.email && ctx.email !== postSurvivor.email)
      unheld.push({ kind: "email", value: ctx.email });
    if (ctx.anonymousId && ctx.anonymousId !== postSurvivor.anonymousId)
      unheld.push({ kind: "anonymous", value: ctx.anonymousId });
    if (ctx.discordId && ctx.discordId !== postSurvivor.discordId)
      unheld.push({ kind: "discord", value: ctx.discordId });
    for (const key of unheld) {
      await claimIdentityKey(tx, postSurvivor, key, foreignMemo);
    }
  }

  // PRD 02 dual-write on the POST-merge survivor row: a `resolve` alias per
  // identity column it now carries. Runs AFTER `recordMergeAliases` (inside the
  // loser loop above), so the loser keys' `merge` provenance wins the conflict
  // and only the survivor's pre-alias-era keys gain rows here.
  await ensureIdentityAliases(tx, postSurvivor);

  // If the survivor's canonical key flipped (it had no external_id/anonymous_id
  // and the merge promoted one from the call/loser), stamp any orphans still
  // sitting under the OLD survivor key (risk 1). The loser folds above already
  // stamped everything they routed, so this reaches only rows that predate the
  // survivor's own contact_id era.
  const newSurvivorKey =
    (survivorSet.externalId as string | undefined) ??
    survivor.externalId ??
    (survivorSet.anonymousId as string | undefined) ??
    survivor.anonymousId ??
    survivor.id;
  if (newSurvivorKey !== survivorKey) {
    const updatedSurvivor: ContactRow = {
      ...survivor,
      externalId:
        (survivorSet.externalId as string | undefined) ?? survivor.externalId,
      anonymousId:
        (survivorSet.anonymousId as string | undefined) ?? survivor.anonymousId,
      email: (survivorSet.email as string | undefined) ?? survivor.email,
    };
    await adoptOrphanHistory(tx, survivorKey, updatedSurvivor);
  }

  // `newSurvivorKey` IS the post-merge canonical key of the survivor — the same
  // value the old read-back derived for the merged row. The merge folds every
  // loser key into it, so callers fan out `mergeAnalyticsIdentities` aliasing
  // each SAFE loser key into `newSurvivorKey` (§5.3 emission point 1).
  return {
    id: survivor.id,
    resolvedKey: newSurvivorKey,
    mergedKeys: safeLoserKeys.length > 0 ? safeLoserKeys : undefined,
    mergedIdentifiedKeys:
      identifiedLoserKeys.length > 0 ? identifiedLoserKeys : undefined,
    linkUnlinks: linkMutations.length > 0 ? linkMutations : undefined,
  };
}
