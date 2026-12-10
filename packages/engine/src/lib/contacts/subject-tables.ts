import {
  bucketMemberships,
  type Database,
  emailPreferences,
  emailSends,
  journeyStates,
  userEvents,
} from "@hogsend/db";
import {
  and,
  type Column,
  eq,
  inArray,
  isNull,
  not,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import type { Tx } from "./types.js";

/**
 * Canonical registry of the five contact-owned history tables that carry
 * `(user_id, contact_id)` columns and participate in orphan adoption and
 * merge re-pointing (PRD 13 B7).
 */
export const CONTACT_HISTORY_TABLES = [
  userEvents,
  emailSends,
  journeyStates,
  bucketMemberships,
  emailPreferences,
] as const;

/**
 * The ADOPTION STAMP fragment: `coalesce(<table>.contact_id, :contactId)`.
 *
 * Every statement below that moves a history row's mutable `user_id` string
 * onto an absorbing contact's key ALSO stamps that contact's uuid — so the
 * later read-flip onto `contact_id` leaves no adopted row behind. Two
 * properties make this fragment (rather than a bare `contact_id = :id`) the
 * only correct shape:
 *
 *  - SECURITY, not optimization. The `coalesce` is a NULL guard: it stamps only
 *    rows nobody owns yet (written while the contact did not exist — the whole
 *    point of refusing to mint on observation). A row already carrying ANOTHER
 *    contact's id is left alone, so a mis-gated adoption can never re-parent a
 *    second person's history even if it does move the string key.
 *  - It must ride IN the same UPDATE that rewrites `user_id`. A separate stamp
 *    statement afterwards matches zero rows — the key it would filter on has
 *    already moved — and one before it would need its own scan of the old key.
 *
 * Idempotent by construction: re-running an adoption finds `contact_id` already
 * non-NULL and changes nothing.
 *
 * The `::uuid` cast pins the bound parameter's type the way {@link
 * contactKeySql}'s `::text` does; without it the param arrives untyped and
 * Postgres has to infer it from the coalesce.
 */
export function adoptedContactId(
  column: Column,
  contactId: string,
): SQL<string> {
  return sql<string>`coalesce(${column}, ${contactId}::uuid)`;
}

/**
 * How a fold writes its routed rows (PRD 05 T9, narrowed by PRD 07 T7).
 *
 * `user_id` is frozen at its write-time value in BOTH modes — reads no longer
 * consult it, and D9 keeps writing it on inserts. What differs is the stamp:
 *
 * - Merge mode (default): stamp `contact_id` under the {@link adoptedContactId}
 *   NULL guard (loser-OWNED rows are re-pointed wholesale by the merge's
 *   (vi-b-hist) statements, never here) and denormalize the survivor's email
 *   where the table carries one.
 * - `stampOnly` (the adoption path): a plain one-column stamp. The loser scope
 *   is `orphansOnly` (see {@link foldScopes}), so every matched row carries
 *   `contact_id IS NULL` and the stamp cannot re-parent another person's
 *   history.
 */
export interface FoldWriteOpts {
  stampOnly?: boolean;
}

/**
 * PRD 05 T3 — "which rows belong to the loser, and which to the survivor", for
 * the three folds below.
 *
 * Migration 0071 adds a CONTACT-scoped partial unique index to `journey_states`,
 * `bucket_memberships` and `email_preferences`. That makes a string-key-only
 * fold unsafe: adoption stamps `contact_id` WITHOUT rewriting `user_id`, so a
 * row the SURVIVOR already owns can sit under a stale key. A fold that looked
 * only at `user_id = survivorKey` would not see it, would call the slot free,
 * and would re-point (or NULL-stamp) a loser row into a second row satisfying
 * the new index — a 23505 raised inside `resolveContact`'s transaction with no
 * handler, which wedges identity resolution for that person permanently (every
 * retry fails identically). So ownership is asked BOTH ways, `user_id` and
 * `contact_id`.
 *
 * `loserId` is the mirror on the other side and is supplied only by the merge
 * path: the adoption path ({@link adoptOrphanHistory}) folds history onto the
 * contact that already owns its key, where the "loser" rows would carry that
 * same `contact_id` and matching on it would swallow the whole contact. The
 * loser test wins the tie — a row is either being adopted or being folded
 * into, never both.
 *
 * `orphansOnly` (the adoption path, PRD 05 T9): the loser side additionally
 * requires `contact_id IS NULL`. This predicate is the anti-theft guard that
 * replaced `keysAnotherContact`'s adoption-gating role — a row another contact
 * owns already carries that owner's id and can never match, so adoption
 * cannot re-parent a second person's history. Never combined with `loserId`
 * (only the merge path supplies one).
 */
export function foldScopes(opts: {
  userIdCol: Column;
  contactIdCol: Column;
  survivorKey: string;
  survivorId: string;
  loserKeys: string[];
  loserId?: string;
  orphansOnly?: boolean;
}): { isLoser: SQL; isSurvivor: SQL } {
  // `IS NOT DISTINCT FROM`, never `=`. `contact_id` is nullable, and a plain
  // equality against a NULL column is UNKNOWN, not false — which `NOT (… OR
  // UNKNOWN)` then swallows, silently dropping EVERY contactless row out of the
  // survivor set. That is the occupancy the folds dedupe against, so the folds
  // would stop seeing the rows they exist to protect.
  const sameContact = (id: string): SQL =>
    sql`${opts.contactIdCol} IS NOT DISTINCT FROM ${id}::uuid`;

  const byKey = opts.orphansOnly
    ? (and(
        inArray(opts.userIdCol, opts.loserKeys),
        isNull(opts.contactIdCol),
      ) as SQL)
    : inArray(opts.userIdCol, opts.loserKeys);
  const isLoser = opts.loserId ? or(byKey, sameContact(opts.loserId)) : byKey;
  const isSurvivor = and(
    or(eq(opts.userIdCol, opts.survivorKey), sameContact(opts.survivorId)),
    not(isLoser as SQL),
  );
  return { isLoser: isLoser as SQL, isSurvivor: isSurvivor as SQL };
}

/**
 * The orphan-adoption gate (PRD 09): ONE statement answering "does any of the
 * five history tables hold a row under `fromKey` that no contact owns?".
 *
 * The predicate is exactly the loser scope {@link adoptOrphanHistory}'s
 * statements use (`user_id = fromKey AND contact_id IS NULL`), deliberately
 * WITHOUT their `deleted_at` / `status` refinements: the probe only has to be
 * a superset, so a false positive costs the old eight statements and a false
 * negative is impossible.
 *
 * Every leg is indexed: `user_events` / `email_sends` through their partial
 * `*_orphan_user_id_idx` (migration 0075, which holds ONLY contactless rows,
 * so a known contact's probe never walks its history), the other three
 * through their existing `user_id`-leading indexes. The uncorrelated EXISTS
 * subqueries are init-plans Postgres evaluates lazily left to right, so the
 * OR stops at the first leg that finds a row.
 */
export async function hasOrphanHistory(
  tx: Database | Tx,
  fromKey: string,
): Promise<boolean> {
  const legs = CONTACT_HISTORY_TABLES.map(
    (table) =>
      sql`exists (select 1 from ${table} where ${table.userId} = ${fromKey} and ${table.contactId} is null)`,
  );
  const rows = (await tx.execute(
    sql`select (${sql.join(legs, sql` or `)}) as "found"`,
  )) as unknown as Array<{ found: boolean }>;
  return rows[0]?.found === true;
}
