import {
  bucketMemberships,
  emailPreferences,
  emailSends,
  groupMemberships,
  journeyStates,
  linkedAccounts,
  userEvents,
} from "@hogsend/db";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { unlinkAccountInTx } from "../account-links.js";
import { contactKey } from "./serialization.js";
import {
  adoptedContactId,
  type FoldWriteOpts,
  foldScopes,
  hasOrphanHistory,
} from "./subject-tables.js";
import type { ContactRow, MergedLinkUnlink, Tx } from "./types.js";

/**
 * journey_states fold. `uq_user_journey_active` is a PARTIAL unique index on
 * `(user_id, journey_id) WHERE status IN ('active','waiting')` — it constrains
 * only LIVE rows, so terminal rows (completed/failed/exited) may legitimately
 * duplicate across the merged identities. A rewrite of a loser's LIVE row onto
 * the survivor key still collides whenever the survivor already holds a live row
 * for that journey.
 *
 * Fix: build the survivor's occupancy and route each loser row to exit / delete /
 * rewrite. For a LIVE collision, EXIT the loser's row first (preserve the
 * survivor's live run) so the rewrite lands an 'exited' (out-of-predicate) row.
 * For a TERMINAL collision, DELETE the loser's duplicate — no longer REQUIRED by
 * the constraint (terminal rows are outside the predicate), but kept as hygiene
 * so the survivor doesn't carry two identical terminal rows (which would inflate
 * the count()-based ctx.history.journey.entryCount). Rewrite only the
 * non-colliding remainder onto the survivor key (+ survivor email). Re-check
 * 'exited' occupancy after exiting so a just-exited loser row that would now
 * duplicate a pre-existing survivor 'exited' row is dropped rather than rewritten.
 *
 * Occupancy is asked BOTH ways (see {@link foldScopes}), and LIVE occupancy is
 * keyed on the journey ALONE: both unique indexes say `status IN ('active',
 * 'waiting')`, i.e. the two live statuses share ONE slot, so a survivor 'active'
 * row and a loser 'waiting' row in the same journey collide even though their
 * (journey|status) pairs differ.
 */
export async function foldJourneyStates(
  tx: Tx,
  survivorKey: string,
  loserKeys: string[],
  survivor: ContactRow,
  loserId?: string,
  opts?: FoldWriteOpts,
): Promise<void> {
  const ACTIVE = new Set<string>(["active", "waiting"]);
  const { isLoser, isSurvivor } = foldScopes({
    userIdCol: journeyStates.userId,
    contactIdCol: journeyStates.contactId,
    survivorKey,
    survivorId: survivor.id,
    loserKeys,
    loserId,
    orphansOnly: opts?.stampOnly,
  });

  const survivorRows = await tx
    .select({
      journeyId: journeyStates.journeyId,
      status: journeyStates.status,
    })
    .from(journeyStates)
    .where(and(isSurvivor, isNull(journeyStates.deletedAt)));

  // Both sets are mutated as loser rows are routed, so two loser rows from
  // different keys (3-way merge) can't collide with each other either.
  const live = new Set(
    survivorRows.filter((s) => ACTIVE.has(s.status)).map((s) => s.journeyId),
  );
  const slots = new Set(survivorRows.map((s) => `${s.journeyId}|${s.status}`));

  const loserRows = await tx
    .select({
      id: journeyStates.id,
      journeyId: journeyStates.journeyId,
      status: journeyStates.status,
    })
    .from(journeyStates)
    .where(and(isLoser, isNull(journeyStates.deletedAt)));

  const idsToExit: string[] = [];
  const idsToDelete: string[] = [];
  const idsToRewrite: string[] = [];

  for (const l of loserRows) {
    const slot = `${l.journeyId}|${l.status}`;
    if (ACTIVE.has(l.status)) {
      if (!live.has(l.journeyId)) {
        // The one live slot for this journey is free — claim it.
        idsToRewrite.push(l.id);
        live.add(l.journeyId);
        slots.add(slot);
        continue;
      }
      // Survivor (or a prior loser) already holds the live slot — exit the
      // loser's row so the live run continues. Only do so if the resulting
      // 'exited' slot is itself free; otherwise drop it.
      const exitedSlot = `${l.journeyId}|exited`;
      if (slots.has(exitedSlot)) {
        idsToDelete.push(l.id);
      } else {
        idsToExit.push(l.id);
        slots.add(exitedSlot);
      }
    } else if (slots.has(slot)) {
      // Terminal collision (both completed/failed/exited the same journey) —
      // the survivor already records this state; drop the loser duplicate.
      idsToDelete.push(l.id);
    } else {
      idsToRewrite.push(l.id);
      slots.add(slot);
    }
  }

  if (idsToDelete.length > 0) {
    await tx
      .delete(journeyStates)
      .where(inArray(journeyStates.id, idsToDelete));
  }

  if (idsToExit.length > 0) {
    await tx
      .update(journeyStates)
      .set({ status: "exited", exitedAt: new Date(), updatedAt: new Date() })
      .where(inArray(journeyStates.id, idsToExit));
  }

  // Route both the originally non-colliding rows AND the just-exited rows to
  // the survivor (the exited rows now sit in claimed-free 'exited' slots).
  // Stamp mode (adoption, PRD 05 T9): one column — every matched row is an
  // orphan (`orphansOnly` scope), so a plain stamp cannot re-parent anything.
  // The string key and denormalized email stay frozen at write-time values.
  const rewriteIds = [...idsToRewrite, ...idsToExit];
  if (rewriteIds.length > 0) {
    await tx
      .update(journeyStates)
      .set(
        opts?.stampOnly
          ? { contactId: survivor.id, updatedAt: new Date() }
          : {
              // PRD 07 T7: `user_id` is FROZEN in merge mode too — ownership
              // moves on the FK (NULL-guarded here; loser-owned rows re-point
              // in (vi-b-hist)). The email denorm still updates: it is the
              // live send address for a re-pointed run, not an identity key.
              contactId: adoptedContactId(journeyStates.contactId, survivor.id),
              ...(survivor.email ? { userEmail: survivor.email } : {}),
              updatedAt: new Date(),
            },
      )
      .where(inArray(journeyStates.id, rewriteIds));
  }
}

/**
 * bucket_memberships fold: if the survivor already holds an ACTIVE membership in
 * a bucket where a loser key also holds one, soft-LEAVE the loser's row first
 * (uq_user_bucket_active forbids two active rows for the same (user, bucket);
 * preserve the survivor's dwell clock), then rewrite the rest onto the survivor.
 *
 * `survivorId` is the absorbing contact's uuid — the soft-left rows are rewritten
 * by the same statement as the rest, so both halves of a folded pair leave here
 * carrying it (see {@link adoptedContactId} for the NULL guard).
 */
export async function foldBucketMemberships(
  tx: Tx,
  survivorKey: string,
  loserKeys: string[],
  survivorId: string,
  loserId?: string,
  opts?: FoldWriteOpts,
): Promise<void> {
  const { isLoser, isSurvivor } = foldScopes({
    userIdCol: bucketMemberships.userId,
    contactIdCol: bucketMemberships.contactId,
    survivorKey,
    survivorId,
    loserKeys,
    loserId,
    orphansOnly: opts?.stampOnly,
  });

  const survivorActive = await tx
    .select({ bucketId: bucketMemberships.bucketId })
    .from(bucketMemberships)
    .where(
      and(
        isSurvivor,
        eq(bucketMemberships.status, "active"),
        isNull(bucketMemberships.deletedAt),
      ),
    );
  const occupied = new Set(survivorActive.map((s) => s.bucketId));

  const loserActive = await tx
    .select({
      id: bucketMemberships.id,
      bucketId: bucketMemberships.bucketId,
    })
    .from(bucketMemberships)
    .where(
      and(
        isLoser,
        eq(bucketMemberships.status, "active"),
        isNull(bucketMemberships.deletedAt),
      ),
    );

  // Claim as we go, so two loser rows active in the SAME bucket (3-way merge)
  // route the second to 'left' instead of both rewriting onto the survivor.
  const idsToLeave: string[] = [];
  for (const l of loserActive) {
    if (occupied.has(l.bucketId)) idsToLeave.push(l.id);
    else occupied.add(l.bucketId);
  }

  if (idsToLeave.length > 0) {
    await tx
      .update(bucketMemberships)
      .set({ status: "left", leftAt: new Date(), updatedAt: new Date() })
      .where(inArray(bucketMemberships.id, idsToLeave));
  }

  await tx
    .update(bucketMemberships)
    .set(
      opts?.stampOnly
        ? { contactId: survivorId, updatedAt: new Date() }
        : {
            // PRD 07 T7: `user_id` frozen in merge mode (see foldJourneyStates).
            contactId: adoptedContactId(
              bucketMemberships.contactId,
              survivorId,
            ),
            updatedAt: new Date(),
          },
    )
    .where(isLoser);
}

/**
 * group_memberships fold (vi-c). Unlike buckets this join is keyed on the uuid
 * `contact_id`, and it carries no lifecycle (no status/dwell/left_at) — just
 * `role` + `joined_at` — so the fold is a plain dedupe-then-rewrite:
 *   1. DROP the loser's membership in any group the survivor ALREADY belongs to
 *      (uq(group_id, contact_id) forbids two rows for the same (group, contact);
 *      the survivor's row wins, keeping its authoritative role/joinedAt).
 *   2. Re-point the rest onto the survivor.
 * Hard-delete (not soft-leave) matches how a membership is removed everywhere
 * else in the group service.
 */
export async function foldGroupMemberships(
  tx: Tx,
  survivorId: string,
  loserId: string,
): Promise<void> {
  const survivorGroups = await tx
    .select({ groupId: groupMemberships.groupId })
    .from(groupMemberships)
    .where(eq(groupMemberships.contactId, survivorId));

  const occupied = survivorGroups.map((g) => g.groupId);

  if (occupied.length > 0) {
    await tx
      .delete(groupMemberships)
      .where(
        and(
          eq(groupMemberships.contactId, loserId),
          inArray(groupMemberships.groupId, occupied),
        ),
      );
  }

  await tx
    .update(groupMemberships)
    .set({ contactId: survivorId, updatedAt: new Date() })
    .where(eq(groupMemberships.contactId, loserId));
}

/**
 * linked_accounts FOLD (vi-d, PRD 04 T2).
 * `linked_accounts_contact_provider_singleton_idx` is a PARTIAL unique index
 * on (contact_id, provider) WHERE unlinked_at IS NULL AND singleton, so a
 * blind repoint raises 23505 whenever survivor and loser both hold a live
 * singleton link for the same provider. Resolution: the survivor's row stays
 * (the survivor is what `pickSurvivor` considers primary, consistent with
 * every other fold), the loser's is SOFT-unlinked with reason "relinked"
 * through the store's versioning helper (never raw SQL — an unlink whose
 * version does not advance is discarded forever by the consumer's monotonic
 * guard, DECISIONS §5.3), and everything else repoints.
 *
 * `multiple: true` links (singleton = false) and already-unlinked history rows
 * need no arbitration: they are outside the partial index, so they just move.
 *
 * Known lock-order hazard, stated rather than hidden (PRD 04): the merge
 * transaction already holds contact-key advisory locks (taken at the top of
 * the resolve tx) and only NOW takes pair locks; the store takes pair locks
 * and then touches `linked_accounts` rows belonging to contacts. The two
 * never take the SAME two advisory locks in opposite orders, so there is no
 * advisory-lock cycle, but a ROW-lock cycle between a merge and a concurrent
 * link on the same rows is possible in principle — Postgres detects it and
 * aborts one side with 40P01, which surfaces as a failed resolve/link the
 * caller retries. Mitigation, not elimination: this fold runs as LATE as
 * possible in the merge (immediately before `recordMergeAliases`) so the
 * window is a few statements wide. Do not attempt a global lock ordering
 * across the two subsystems.
 */
export async function foldLinkedAccounts(
  tx: Tx,
  survivorId: string,
  loserId: string,
): Promise<MergedLinkUnlink[]> {
  const facts: MergedLinkUnlink[] = [];

  // 1. The survivor's occupied singleton providers.
  const survivorSingletons = await tx
    .select({ provider: linkedAccounts.provider })
    .from(linkedAccounts)
    .where(
      and(
        eq(linkedAccounts.contactId, survivorId),
        isNull(linkedAccounts.unlinkedAt),
        eq(linkedAccounts.singleton, true),
      ),
    );
  const occupied = survivorSingletons.map((r) => r.provider);

  if (occupied.length > 0) {
    // 2. The collisions: the loser's live singleton rows for those providers.
    const collisions = await tx
      .select({
        id: linkedAccounts.id,
        provider: linkedAccounts.provider,
        providerUserId: linkedAccounts.providerUserId,
      })
      .from(linkedAccounts)
      .where(
        and(
          eq(linkedAccounts.contactId, loserId),
          isNull(linkedAccounts.unlinkedAt),
          eq(linkedAccounts.singleton, true),
          inArray(linkedAccounts.provider, occupied),
        ),
      );

    // 3. Soft-unlink each collision at that pair's OWN next version, through
    // the store (PRD 03's tx-scoped entry point — `contacts.ts` never writes
    // a version).
    for (const row of collisions) {
      const outcome = await unlinkAccountInTx(tx, {
        rowId: row.id,
        provider: row.provider,
        providerUserId: row.providerUserId,
        reason: "relinked",
      });
      // The store's result is a UNION, not a bare success: a `not_found`
      // means the row went stale between our read and the pair lock
      // (unlinked/relinked by a concurrent commit) — nothing was mutated, so
      // recording a fact here would make PRD 08 emit a phantom
      // `account.unlinked`. Skip it; step 4 still repoints whatever remains.
      if (outcome.status !== "unlinked") continue;
      facts.push({
        provider: row.provider,
        providerUserId: row.providerUserId,
        version: outcome.version,
        contactId: loserId,
        reason: "relinked",
        // The `unlinked` arm the narrowing above just proved (the join to
        // `contacts` the store did under the pair lock). Copied, never
        // re-read: PRD 08's payload needs `userId`/`email`, and a second
        // lookup at emit time is no longer the state that committed.
        owner: outcome.owner,
      });
    }
  }

  // 4. Repoint EVERYTHING remaining — live, historical, and the rows step 3
  // just unlinked (an unlinked row is outside every partial index, so it
  // moves without conflict; leaving it behind would strand history on the
  // soft-deleted loser). A version-free ownership repoint, not a state
  // transition: version/linked_at/method/tokens are preserved.
  //
  // DELIBERATELY NOT AN EMIT POINT (PRD 08). A reader looking for the
  // `account.unlinked` that step 3 produces will look here too: moving a link
  // to the merge's survivor is not a new identity fact, it allocates no
  // version, and emitting from here would double-report every merge. Step 3's
  // soft-unlink is the different thing that IS emitted — it really did end a
  // link, at its own new version — and even that emit does not happen here:
  // this whole function runs INSIDE the merge transaction, so the emit lives
  // post-commit in `resolveContactShared` (DECISIONS §8, commit/intent layer).
  await tx
    .update(linkedAccounts)
    .set({ contactId: survivorId, updatedAt: new Date() })
    .where(eq(linkedAccounts.contactId, loserId));

  return facts;
}

/**
 * email_preferences FOLD (risk 6 — suppression/unsubscribe must NEVER be lost).
 * For each of the loser's pref rows, fold it into whatever currently sits at
 * `(survivorKey, email)`:
 *   unsubscribedAll = OR, suppressed = OR, bounceCount = MAX,
 *   categories = merge with FALSE winning on conflict (unsub never lost),
 *   suppressedAt / lastBounceAt = earliest non-null.
 * The TARGET row is re-read fresh per loser pref (NOT a cached map), so a
 * 3-way merge where two losers each carry a pref for the SAME email folds
 * loser2 into loser1's already-folded result instead of colliding on
 * `uq(user_id, email)` (risk 3). The loser row is deleted after folding.
 *
 * This is the one fold whose SURVIVING row is not the row that moved — a
 * collision keeps the TARGET and deletes the loser — so `survivorId` is stamped
 * on both branches: onto the re-pointed row when the slot is free, and onto the
 * target as part of the fold write when it is not. Same NULL guard either way
 * (see {@link adoptedContactId}); the fold branch expresses it in TS because the
 * target row is already in hand.
 */
export async function foldEmailPreferences(
  tx: Tx,
  loserKeys: string[],
  survivorKey: string,
  survivorId: string,
  loserId?: string,
  opts?: FoldWriteOpts,
): Promise<void> {
  if (loserKeys.length === 0) return;

  const { isLoser, isSurvivor } = foldScopes({
    userIdCol: emailPreferences.userId,
    contactIdCol: emailPreferences.contactId,
    survivorKey,
    survivorId,
    loserKeys,
    loserId,
    orphansOnly: opts?.stampOnly,
  });

  const loserPrefs = await tx.select().from(emailPreferences).where(isLoser);

  if (loserPrefs.length === 0) return;

  const earliest = (a: Date | null, b: Date | null): Date | null => {
    if (!a) return b;
    if (!b) return a;
    return a < b ? a : b;
  };

  for (const lp of loserPrefs) {
    // Re-read the CURRENT target row for this address — it may be the original
    // survivor pref, a survivor row adoption stamped under a STALE key, a prior
    // loser's just-folded pref, or absent. A stamped row is preferred when both
    // exist: it is the row the contact-scoped read resolves, and the row whose
    // uniqueness a re-point would violate.
    const targetRows = await tx
      .select()
      .from(emailPreferences)
      .where(and(isSurvivor, eq(emailPreferences.email, lp.email)))
      .orderBy(sql`${emailPreferences.contactId} IS NULL`)
      .limit(1);
    const target = targetRows[0];

    if (!target) {
      // The slot is free on BOTH keys. Both modes stamp ownership only (PRD 07
      // T7: `user_id` frozen in merge mode too); merge mode NULL-guards the
      // stamp, stamp mode's rows are orphans by scope so a plain stamp is safe.
      await tx
        .update(emailPreferences)
        .set(
          opts?.stampOnly
            ? { contactId: survivorId, updatedAt: new Date() }
            : {
                contactId: adoptedContactId(
                  emailPreferences.contactId,
                  survivorId,
                ),
                updatedAt: new Date(),
              },
        )
        .where(eq(emailPreferences.id, lp.id));
      continue;
    }

    // FOLD into the target row, FALSE wins on category conflict.
    const foldedCategories: Record<string, boolean> = {
      ...((lp.categories ?? {}) as Record<string, boolean>),
      ...((target.categories ?? {}) as Record<string, boolean>),
    };
    for (const [k, lv] of Object.entries(
      (lp.categories ?? {}) as Record<string, boolean>,
    )) {
      const tv = target.categories?.[k];
      if (lv === false || tv === false) foldedCategories[k] = false;
    }

    await tx
      .update(emailPreferences)
      .set({
        unsubscribedAll: target.unsubscribedAll || lp.unsubscribedAll,
        suppressed: target.suppressed || lp.suppressed,
        bounceCount: Math.max(target.bounceCount, lp.bounceCount),
        categories: foldedCategories,
        suppressedAt: earliest(target.suppressedAt, lp.suppressedAt),
        lastBounceAt: earliest(target.lastBounceAt, lp.lastBounceAt),
        contactId: target.contactId ?? survivorId,
        updatedAt: new Date(),
      })
      .where(eq(emailPreferences.id, target.id));

    // The loser row would collide with the target on (survivorKey, email) if
    // re-pointed — its data is folded in, so drop it.
    await tx.delete(emailPreferences).where(eq(emailPreferences.id, lp.id));
  }
}

/**
 * Adopt ORPHAN history sitting under `fromKey` onto its owning contact — the
 * D4 statement, made permanent by PRD 05 T9: `UPDATE <t> SET contact_id = :id
 * WHERE user_id = :fromKey AND contact_id IS NULL`, on five tables. One
 * column. The string key is never rewritten again; reads follow `contact_id`
 * (T4-T8), and D9 keeps writing `user_id` on every insert, so history stays a
 * frozen record of the key it happened under.
 *
 * This replaced two functions:
 *  - `repointOwnHistory`, which rewrote `user_id` from the old canonical key
 *    to the new one on a key flip (with three dedupe folds against the
 *    string-scoped unique indexes), and
 *  - `adoptOwnKeyHistory`, which stamped history already sitting under a
 *    brand-new contact's OWN key.
 * The "did the canonical key flip" test that distinguished them is meaningless
 * when nothing is keyed on the canonical key, so both call shapes are one
 * function now: name the key, stamp its orphans.
 *
 * The `contact_id IS NULL` predicate is the anti-theft guard (D6): a row
 * another contact owns already carries that owner's id and can never match.
 * `keysAnotherContact` no longer gates adoption — it survives only to gate
 * the `mergedKeys` REPORT (the analytics stitch must never alias a foreign
 * key) and the attach path inside `claimIdentityKey`.
 *
 * The folds still run, re-expressed on the contact scope (D4/D5): the
 * adopting contact may ALREADY own a live row for the same journey/bucket (or
 * a pref row for the same address), and a bare stamp would mint a second row
 * satisfying `uq_contact_journey_active` / `uq_contact_bucket_active` /
 * `email_preferences_contact_email_idx` — a 23505 inside the resolve
 * transaction. Same routing as the merge fold (exit / soft-leave / dedupe /
 * pref-fold), stamp-only writes.
 *
 * Idempotent: a second run finds `contact_id` already set and matches nothing.
 *
 * GATED (PRD 09): every warm resolve calls this for the contact's own key,
 * and almost always there is nothing to adopt. One existence probe
 * ({@link hasOrphanHistory}) decides first; when it finds no orphan row the
 * eight statements below are skipped. That is a pure cost cut, not a
 * behaviour change: each statement below matches only rows with
 * `user_id = fromKey AND contact_id IS NULL` (the folds' `orphansOnly` loser
 * scope), so when no such row exists in any of the five tables every one of
 * them is a no-op.
 */
export async function adoptOrphanHistory(
  tx: Tx,
  fromKey: string,
  row: ContactRow,
): Promise<void> {
  if (!(await hasOrphanHistory(tx, fromKey))) return;

  const ownKey = contactKey(row);

  // user_events + email_sends: no unique constraint involved — plain stamps.
  await tx
    .update(userEvents)
    .set({ contactId: row.id })
    .where(and(eq(userEvents.userId, fromKey), isNull(userEvents.contactId)));
  await tx
    .update(emailSends)
    .set({ contactId: row.id })
    .where(and(eq(emailSends.userId, fromKey), isNull(emailSends.contactId)));

  // journey_states / bucket_memberships / email_preferences: stamp through
  // the folds so a collision with a row the contact already owns is routed
  // (exited / left / folded) instead of violating the contact-scoped index.
  await foldJourneyStates(tx, ownKey, [fromKey], row, undefined, {
    stampOnly: true,
  });
  await foldBucketMemberships(tx, ownKey, [fromKey], row.id, undefined, {
    stampOnly: true,
  });
  await foldEmailPreferences(tx, [fromKey], ownKey, row.id, undefined, {
    stampOnly: true,
  });

  // linked_accounts is deliberately ABSENT here, and that is not an omission.
  // This function stamps rows that sat under a text key with NO owner
  // (`WHERE user_id = :fromKey AND contact_id IS NULL`). `linked_accounts` has
  // no `user_id` column and its `contact_id` is NOT NULL: a link row can only
  // be created from a callback where the contact is already bound (DECISIONS
  // §7), so an orphan link row is unrepresentable. The merge path DOES carry
  // links — see foldLinkedAccounts. Do not "fix" this by adding a statement;
  // add a test instead if you doubt it.
}
