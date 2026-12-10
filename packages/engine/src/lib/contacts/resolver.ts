import { contacts } from "@hogsend/db";
import { and, eq, isNull, sql } from "drizzle-orm";
import { emitAccountUnlinked } from "../account-link-emit.js";
import { ingestAccountUnlinked } from "../account-link-ingest.js";
import { createLogger } from "../logger.js";
import {
  ensureIdentityAliases,
  findByKey,
  findByKeyViaAlias,
  keysAnotherContact,
  resolveByContactId,
} from "./aliases.js";
import { adoptOrphanHistory } from "./folds.js";
import { fillInLink, mergeContacts } from "./merge.js";
import { contactKey, normalizeEmail, stripNulls } from "./serialization.js";
import { hasOrphanHistory } from "./subject-tables.js";
import {
  ALL_IDENTITY_KINDS,
  type ContactRow,
  type Kind,
  type MergedLinkUnlink,
  PublishableAnonymousMergeError,
  type ResolveContactOptions,
  type ResolveContactSharedResult,
  type ResolveKey,
  type ResolvePolicy,
  UntrustedKeyKindError,
  UUID_REGEX,
} from "./types.js";

const logger = createLogger(process.env.LOG_LEVEL);

/**
 * THE resolver (D1). Transactional. Resolves any combination of identity keys
 * (external_id / email / anonymous_id, in any subset — incl. anon-only or
 * email-only) to a single canonical `contacts` row, handling three cases:
 *
 *   - create        — no existing row owns any provided key.
 *   - fill-in-link  — exactly one row matches; missing keys are filled and a
 *                     `'promote'` alias is recorded for each newly-attached key.
 *   - collide-MERGE — 2-3 distinct rows match; a survivor is chosen (SURVIVOR
 *                     RULE) and the losers are re-pointed across all 5 tables,
 *                     folded, soft-deleted, and aliased (9-step order).
 *
 * …plus a fourth arm reachable ONLY through {@link resolveContactNoCreate}:
 *
 *   - refuse        — no existing row owns any provided key AND the caller
 *                     passed `refuseCreateWithKey`. Returns `id: null` and mints
 *                     nothing (D1: a contact is minted by identity, not by
 *                     observation).
 *
 * INSERT RACE strategy: a `pg_advisory_xact_lock(hashtext(kind||value))` is taken
 * per provided key at the TOP of the tx (before any SELECT). Two concurrent
 * resolves for the same key serialize on the lock, so the second sees the first's
 * insert and links/merges instead of racing a duplicate row. The lock is held
 * until the tx commits/rolls back (xact-scoped) — no manual unlock.
 */
export async function resolveContactShared(
  opts: ResolveContactOptions & {
    /**
     * REFUSAL key (D1/D8). When set, the create arm does not insert — it returns
     * `{ id: null, resolvedKey: <this key> }`. The caller
     * ({@link resolveContactNoCreate}) is responsible for supplying the key the
     * create arm WOULD have made canonical, which is why refusal is legal only
     * when the highest-precedence supplied key is `userId` or `anonymousId`:
     * `contactKey = external_id ?? anonymous_id ?? id`, so for any other shape
     * the canonical key is a freshly-minted row uuid that refusal cannot
     * reproduce. Absent ⇒ the historic create-on-miss behavior, unchanged.
     *
     * @deprecated PRD 06 — the legacy internal channel for the derived refusal
     * key. The policy shape re-derives the identical key inside the shared
     * body instead; mutually exclusive with `policy` (supplying both throws).
     */
    refuseCreateWithKey?: string;
  },
): Promise<ResolveContactSharedResult> {
  const { db, contactProperties } = opts;
  const userId = opts.userId?.trim() || undefined;
  const email = opts.email ? normalizeEmail(opts.email) : undefined;
  const anonymousId = opts.anonymousId?.trim() || undefined;
  const discordId = opts.discordId?.trim() || undefined;
  const contactId = opts.contactId?.trim() || undefined;
  const source = opts.source?.trim() || undefined;
  const sourcedAt = opts.sourcedAt;

  // --- POLICY NORMALIZATION (PRD 06 T1) --- EITHER input shape — the explicit
  // `policy` object or the legacy fields — normalises into this ONE local.
  // Supplying both shapes at once is a caller bug and throws: no precedence
  // rule ever ships.
  if (
    opts.policy &&
    (opts.restrictToAnonymous !== undefined ||
      opts.refuseCreateWithKey !== undefined)
  ) {
    throw new Error(
      "resolveContact: pass either `policy` or the legacy fields " +
        "(`restrictToAnonymous` / `allowCreate` / `refuseCreateWithKey`), " +
        "never both — no precedence rule exists",
    );
  }
  const policy: ResolvePolicy = opts.policy ?? {
    create:
      opts.refuseCreateWithKey !== undefined ? "refuse-on-miss" : "on-miss",
    allowMerge: opts.restrictToAnonymous === true ? "anonymous-only" : "any",
    trustedKinds: ALL_IDENTITY_KINDS,
  };
  // The refusal key stays DERIVED, never caller-supplied (PRD 06 A1): the
  // legacy channel carries `resolveContactNoCreate`'s already-D8-validated key
  // verbatim; the policy shape re-derives the IDENTICAL `userId ?? anonymousId`
  // from the same normalized locals above.
  const refuseWithKey =
    policy.create === "on-miss"
      ? undefined
      : (opts.refuseCreateWithKey ?? userId ?? anonymousId);

  const keys: ResolveKey[] = [];
  if (userId) keys.push({ kind: "external", value: userId });
  if (email) keys.push({ kind: "email", value: email });
  if (anonymousId) keys.push({ kind: "anonymous", value: anonymousId });
  if (discordId) keys.push({ kind: "discord", value: discordId });

  if (keys.length === 0) {
    throw new Error(
      "resolveOrCreateContact requires at least one of userId, email, " +
        "anonymousId, discordId",
    );
  }

  // --- TRUST ENFORCEMENT (PRD 06 T5) --- Every supplied key's kind must be in
  // the caller's declared `trustedKinds`. Placed AFTER the keys array is built
  // and BEFORE the transaction opens — so a refused call takes no advisory
  // lock, opens no transaction, and writes no row. The default policy (no
  // `policy` supplied) grants all four kinds, so every legacy-shape caller is
  // unaffected. Unreachable from every route today (the three-legged L3
  // unreachability proof — see {@link UntrustedKeyKindError}); this is defence
  // in depth against a future route that forgets the gate.
  for (const key of keys) {
    if (!policy.trustedKinds.includes(key.kind)) {
      throw new UntrustedKeyKindError(key.kind, policy.trustedKinds);
    }
  }

  // §Phase 1 GAP-1: the publishable clamp only bites an ANON-ONLY write (the
  // only shape a token-less pk_ key can produce — the gate 403s any
  // email/userId without a verified userToken before we get here). An identified
  // arm (token-authorized userId, or the secret path) is never clamped.
  // Provably identical to the legacy derivation (`opts.restrictToAnonymous ===
  // true && !userId && !email && !discordId && !!anonymousId`): the
  // supplied-kinds test IS that key-shape test over the same locals (PRD 06 L2).
  const suppliedKinds = keys.map((k) => k.kind);
  const clamped =
    policy.allowMerge === "anonymous-only" &&
    suppliedKinds.length === 1 &&
    suppliedKinds[0] === "anonymous";

  const patch = contactProperties ?? {};
  const hasPatch = Object.keys(patch).length > 0;

  // --- LOCK-FREE WARM FAST PATH (PRD 12 B1) ---
  // Returning traffic (95%+ of ingest calls) carries already-known keys, no
  // property patch, and no first-touch provenance to stamp. Probe `contact_aliases`
  // lock-free first: when every supplied key resolves to the SAME live row, all
  // dual-write columns for supplied kinds are already populated, and no orphan
  // history awaits adoption, touch `last_seen_at` with an optimistic
  // `deleted_at IS NULL` predicate and skip `BEGIN` / `pg_advisory_xact_lock` /
  // `ensureIdentityAliases` / `COMMIT` entirely. On ANY miss, change, orphan, or
  // concurrent soft-delete (0 rows updated), fall straight through to the
  // transactional advisory-locked path which re-probes under lock.
  let fastResolved: ResolveContactSharedResult | null = null;
  if (!contactId && !hasPatch) {
    const fastMatched = await Promise.all(
      keys.map((k) => findByKeyViaAlias(db, k)),
    );
    if (fastMatched.every((row): row is ContactRow => row !== null)) {
      const fastDistinct = new Map<string, ContactRow>();
      for (const row of fastMatched) {
        fastDistinct.set(row.id, row);
      }
      if (fastDistinct.size === 1) {
        const single = fastMatched[0];
        if (single) {
          if (clamped && (single.externalId || single.email)) {
            throw new PublishableAnonymousMergeError();
          }
          const needsSourceStamp = Boolean(source && !single.source);
          const columnsPopulated =
            (!userId || single.externalId != null) &&
            (!email || single.email != null) &&
            (!anonymousId || single.anonymousId != null) &&
            (!discordId || single.discordId != null);
          if (!needsSourceStamp && columnsPopulated) {
            const resolvedKey = contactKey(single);
            const hasOrphans = await hasOrphanHistory(db, resolvedKey);
            if (!hasOrphans) {
              const now = new Date();
              const touched = await db
                .update(contacts)
                .set({ lastSeenAt: now, updatedAt: now })
                .where(
                  and(eq(contacts.id, single.id), isNull(contacts.deletedAt)),
                )
                .returning({ id: contacts.id });
              if (touched.length > 0) {
                fastResolved = {
                  id: single.id,
                  resolvedKey,
                  created: false,
                  linked: true,
                  merged: false,
                };
              }
            }
          }
        }
      }
    }
  }

  const committed: ResolveContactSharedResult =
    fastResolved ??
    (await db.transaction(async (tx) => {
      // (−1) ENGINE-INTERNAL PROVENANCE PIN. A uuid-shaped `contactId` from a
      // trusted internal re-emit pins resolution to that exact row (no value-key
      // probe, no mint), so a contact's own canonical key round-tripping back as a
      // `userId` folds into it instead of minting a phantom `external_id` twin.
      // Gated on `!clamped` (mutually exclusive with the publishable
      // clamp — a clamped pk_ write can never carry provenance) so it is never an
      // attacker-reachable path. Runs BEFORE the value-key advisory locks: the pin
      // serializes on the concrete row PK via `FOR UPDATE`, not on value locks.
      if (contactId && UUID_REGEX.test(contactId) && !clamped) {
        return resolveByContactId(tx, contactId, { patch, hasPatch });
      }

      // (0) Advisory locks per key — serialize concurrent resolves on the same
      // identity so the INSERT race can't mint duplicates. Sorted to keep a stable
      // acquisition order across callers (deadlock-safe).
      const lockArgs = keys
        .map((k) => `${k.kind}:${k.value}`)
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      for (const arg of lockArgs) {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${arg}))`);
      }

      // (1) Resolve every provided key to its owning live contact (alias-aware).
      const matched = await Promise.all(keys.map((k) => findByKey(tx, k)));
      const matchedByKey = keys.map((key, idx) => ({
        key,
        row: matched[idx] ?? null,
      }));

      const distinct = new Map<string, ContactRow>();
      for (const row of matched) {
        if (row) distinct.set(row.id, row);
      }
      const candidates = [...distinct.values()];

      // --- CASE: create (no existing row) ---
      if (candidates.length === 0) {
        // --- ARM: refuse (D1) --- Observation is not identity: a caller that
        // opted out of minting gets `id: null` and the key it supplied, and NO
        // `contacts` row is written. The event still stores under this key
        // (D2) — and a later identify ADOPTS that history, so nothing is
        // orphaned by the refusal. TWO arms do that adoption, and which one runs
        // depends on whether a contact already exists by the time the anon id
        // arrives: the create arm below when the identify supplies both keys at
        // once, and `fillInLink` when identity was folded server-side first (the
        // shape the docs sign-in produces). Both are gated on the anon key not
        // naming another contact.
        if (policy.create !== "on-miss") {
          if (refuseWithKey === undefined) {
            // Unreachable: `refuse-on-miss` enters only through
            // `resolveContactNoCreate`, whose D8 precondition already threw when
            // neither `userId` nor `anonymousId` was supplied. Narrows without a
            // cast.
            throw new Error(
              "refuse-on-miss resolve without a derivable refusal key",
            );
          }
          return {
            id: null,
            resolvedKey: refuseWithKey,
            created: false,
            linked: false,
            merged: false,
          };
        }
        const inserted = await tx
          .insert(contacts)
          .values({
            externalId: userId ?? null,
            email: email ?? null,
            anonymousId: anonymousId ?? null,
            discordId: discordId ?? null,
            // First-touch provenance: stamp source (+ paired sourcedAt) on the
            // brand-new row; both stay null when no source was supplied.
            source: source ?? null,
            sourcedAt: source ? (sourcedAt ?? new Date()) : null,
            // §2.1: explicit null clears a key — never persist a null-valued prop.
            properties: stripNulls(patch),
          })
          .returning();
        const createdRow = inserted[0];
        if (!createdRow) throw new Error("Contact insert returned no row");

        // PRD 02 dual-write: the create arm historically wrote ZERO alias rows.
        await ensureIdentityAliases(tx, createdRow);

        // HISTORY ADOPTION (D2). Once observation stops minting a row, a later
        // identify no longer finds an anon contact to fill-in-link — it lands
        // HERE, in the create arm. Everything already keyed on the anon id
        // (user_events, journey_states, bucket_memberships, email_sends,
        // email_preferences — incl. an unsubscribe) would otherwise be silently
        // orphaned under a key no contact owns.
        //
        // Adoption is self-gating (T9): `adoptOrphanHistory` touches only
        // `contact_id IS NULL` rows, so a value that is some other live
        // contact's key cannot surrender their history — those rows carry their
        // owner's id. `keysAnotherContact` therefore no longer gates adoption;
        // it survives below ONLY to gate the `mergedKeys` REPORT — a foreign
        // anon id must never enter the analytics stitch.
        const createdKey = contactKey(createdRow);
        // History written under the row's OWN key BEFORE it existed. Not a
        // merge: no key is absorbed, so it reports nothing in `mergedKeys` and
        // fires no analytics stitch.
        await adoptOrphanHistory(tx, createdKey, createdRow);
        let mergedKeys: string[] | undefined;
        if (anonymousId && anonymousId !== createdKey) {
          // The anon key was just superseded as canonical — stamp its orphans.
          // Only ever FROM `anonymousId`: an email/discord-shaped key is never
          // canonical, so it never keyed history.
          await adoptOrphanHistory(tx, anonymousId, createdRow);
          if (!(await keysAnotherContact(tx, anonymousId, createdRow.id))) {
            // §5.3 emission point 2 (canonical-key flip): report the absorbed
            // anon key so `ingestEvent` still fires `mergeAnalyticsIdentities({
            // reason: "key_flip" })` — otherwise the DB history is adopted but
            // the PostHog anon→known stitch stays broken. Safe to alias by
            // construction (an anonymous key never identified a person — MF-2).
            mergedKeys = [anonymousId];
          }
        }

        return {
          id: createdRow.id,
          resolvedKey: createdKey,
          created: true,
          linked: false,
          merged: false,
          mergedKeys,
        };
      }

      // --- CASE: fill-in-link (single existing row) ---
      const single = candidates[0];
      if (candidates.length === 1 && single) {
        // §Phase 1 GAP-1: an anon-only publishable write resolved to an EXISTING
        // contact that already carries an identified key (`external_id`/`email`)
        // is a forge/poison attempt — the browser-readable anonymousId pointed at
        // a victim. Refuse to fill-in-link / mutate it. (Resolving to its OWN
        // anonymous-only contact — no external_id, no email — is allowed.)
        if (clamped && (single.externalId || single.email)) {
          throw new PublishableAnonymousMergeError();
        }

        // PRD 14 (#629) — shared-browser guard for a BRAND-NEW identified user:
        // when `allowMerge === "never-identified-pair"`, a supplied `userId` that
        // missed its own lookup (`externalMatch === null`) must NOT attach onto an
        // existing contact that ALREADY carries a different `external_id` (matched
        // via a shared browser's `anonymousId` / `email` / `discordId`). Leave the
        // existing identified person untouched and create/refuse cleanly for the
        // incoming `userId` using only keys that did NOT match `single`.
        if (
          policy.allowMerge === "never-identified-pair" &&
          userId &&
          single.externalId &&
          single.externalId !== userId
        ) {
          const externalMatch = matchedByKey.find(
            (m) => m.key.kind === "external",
          )?.row;
          if (!externalMatch || externalMatch.id !== single.id) {
            const refusedKey = single.externalId;
            logger.warn("identity.merge.refused_identified_pair", {
              reason: "new_identified_on_shared_browser",
              incomingUserId: userId,
              refusedContactIds: [single.id],
              mergedIdentifiedKeys: [refusedKey],
            });
            if (policy.create !== "on-miss") {
              return {
                id: null,
                resolvedKey: refuseWithKey ?? userId,
                created: false,
                linked: false,
                merged: false,
                mergedIdentifiedKeys: [refusedKey],
              };
            }
            const safeForNew = (kind: Kind): string | undefined => {
              const entry = matchedByKey.find((m) => m.key.kind === kind);
              if (!entry) return undefined;
              return entry.row?.id === single.id ? undefined : entry.key.value;
            };
            const inserted = await tx
              .insert(contacts)
              .values({
                externalId: userId,
                email: safeForNew("email") ?? null,
                anonymousId: safeForNew("anonymous") ?? null,
                discordId: safeForNew("discord") ?? null,
                source: source ?? null,
                sourcedAt: source ? (sourcedAt ?? new Date()) : null,
                properties: stripNulls(patch),
              })
              .returning();
            const createdRow = inserted[0];
            if (!createdRow) throw new Error("Contact insert returned no row");
            await ensureIdentityAliases(tx, createdRow);
            const createdKey = contactKey(createdRow);
            await adoptOrphanHistory(tx, createdKey, createdRow);
            return {
              id: createdRow.id,
              resolvedKey: createdKey,
              created: true,
              linked: false,
              merged: false,
              mergedIdentifiedKeys: [refusedKey],
            };
          }
        }

        const { id, resolvedKey, mergedKeys, mergedIdentifiedKeys } =
          await fillInLink(tx, single, {
            userId,
            email,
            anonymousId,
            discordId,
            patch,
            hasPatch,
            source,
            sourcedAt,
          });
        return {
          id,
          resolvedKey,
          created: false,
          linked: true,
          merged: false,
          mergedKeys,
          mergedIdentifiedKeys,
        };
      }

      // --- CASE: collide-MERGE (2-3 distinct rows) ---
      // §Phase 1 GAP-1: an anon-only publishable write must NEVER drive a merge —
      // the browser-readable anonymousId would let an attacker fold two of a
      // victim's contacts together (identity-graph corruption). Refuse.
      //
      // UNREACHABLE BY CONSTRUCTION (PRD 06 T1 mutation-gate note) — do not
      // burn time hunting a test that can kill this guard; none can. `clamped`
      // requires `suppliedKinds` to be exactly `["anonymous"]`, so `keys` holds
      // ONE entry, `findByKey` returns at most ONE row per key, and
      // `candidates.length <= 1` — but this arm runs only when
      // `candidates.length >= 2`. The same argument means PRD 06 T2's planned
      // {anon-only key × two-colliding-rows} equivalence cell cannot actually
      // drive a collide-MERGE — an anon-only fixture lands in the create or
      // fill-in-link arm no matter what rows are seeded; don't be confused when
      // that cell never reaches here. The guard stays anyway: it is a behaviour
      // of record (removing it is not a refactor) and it becomes load-bearing
      // the moment key construction lets a clamped resolve supply a second key.
      if (clamped) {
        throw new PublishableAnonymousMergeError();
      }

      // PRD 14 (#629) — refuse merging two ALREADY-IDENTIFIED contacts when
      // `allowMerge === "never-identified-pair"`. Keep the other identified
      // contact(s) untouched, resolve to the highest-precedence identified
      // candidate (`external` > `email` > `discord` > `anonymous`), merge any
      // anonymous-only candidates into it if present, and surface the refused
      // `external_id`(s) in `mergedIdentifiedKeys` as the refusal's evidence.
      if (policy.allowMerge === "never-identified-pair") {
        const identifiedCandidates = candidates.filter(
          (c) => c.externalId !== null,
        );
        if (identifiedCandidates.length >= 2) {
          const primary =
            matchedByKey.find(
              (m) => m.row !== null && m.row.externalId !== null,
            )?.row ?? identifiedCandidates[0];
          if (primary) {
            const refused = identifiedCandidates.filter(
              (c) => c.id !== primary.id,
            );
            const refusedIds = new Set(refused.map((c) => c.id));
            const refusedKeys = refused
              .map((c) => c.externalId)
              .filter((k): k is string => Boolean(k));
            logger.warn("identity.merge.refused_identified_pair", {
              reason: "colliding_identified_contacts",
              primaryContactId: primary.id,
              refusedContactIds: refused.map((c) => c.id),
              mergedIdentifiedKeys: refusedKeys,
            });
            const safeKey = (kind: Kind): string | undefined => {
              const entry = matchedByKey.find((m) => m.key.kind === kind);
              if (!entry) return undefined;
              if (entry.row && refusedIds.has(entry.row.id)) return undefined;
              return entry.key.value;
            };
            const anonCandidates = candidates.filter(
              (c) => c.externalId === null,
            );
            if (anonCandidates.length > 0) {
              const {
                id,
                resolvedKey,
                mergedKeys,
                mergedIdentifiedKeys,
                linkUnlinks,
              } = await mergeContacts(tx, [primary, ...anonCandidates], {
                userId: safeKey("external"),
                email: safeKey("email"),
                anonymousId: safeKey("anonymous"),
                discordId: safeKey("discord"),
                patch,
                hasPatch,
                source,
                sourcedAt,
              });
              const allRefused = [
                ...(mergedIdentifiedKeys ?? []),
                ...refusedKeys,
              ];
              return {
                id,
                resolvedKey,
                created: false,
                linked: true,
                merged: true,
                mergedKeys,
                mergedIdentifiedKeys:
                  allRefused.length > 0 ? allRefused : undefined,
                linkUnlinks,
              };
            }
            const { id, resolvedKey, mergedKeys, mergedIdentifiedKeys } =
              await fillInLink(tx, primary, {
                userId: safeKey("external"),
                email: safeKey("email"),
                anonymousId: safeKey("anonymous"),
                discordId: safeKey("discord"),
                patch,
                hasPatch,
                source,
                sourcedAt,
              });
            const allRefused = [
              ...(mergedIdentifiedKeys ?? []),
              ...refusedKeys,
            ];
            return {
              id,
              resolvedKey,
              created: false,
              linked: true,
              merged: false,
              mergedKeys,
              mergedIdentifiedKeys:
                allRefused.length > 0 ? allRefused : undefined,
            };
          }
        }
      }

      const { id, resolvedKey, mergedKeys, mergedIdentifiedKeys, linkUnlinks } =
        await mergeContacts(tx, candidates, {
          userId,
          email,
          anonymousId,
          discordId,
          patch,
          hasPatch,
          source,
          sourcedAt,
        });
      return {
        id,
        resolvedKey,
        created: false,
        linked: true,
        merged: true,
        mergedKeys,
        mergedIdentifiedKeys,
        linkUnlinks,
      };
    }));

  // One widening step: the callback's inferred return is a UNION of per-arm
  // object literals and only the merge arm declares `linkUnlinks`, so the
  // field is unreadable off the raw union. This is the declared result type
  // the old `return db.transaction(...)` was checked against — no cast, no
  // behaviour change.
  const resolved: ResolveContactSharedResult = committed;

  // THE MERGE'S `account.unlinked` EMIT (PRD 08 T3), and the reason this
  // function `await`s its own transaction instead of returning it.
  //
  // `foldLinkedAccounts` produced these facts INSIDE the transaction above, so
  // it cannot emit them itself: a merge that rolled back after the fold must
  // never have announced an unlink that never happened. Here we are strictly
  // past the COMMIT — the transaction promise has resolved, so a rollback took
  // the `throw` path and never reached this line. This is the commit/intent
  // layer DECISIONS §8 names, and it is ONE owner for every call site of
  // `resolveOrCreateContact` / `resolveContactNoCreate`.
  //
  // Only the singleton-COLLISION soft-unlinks are here. The repoint that moves
  // the loser's surviving links to the survivor is deliberately silent — see
  // the note on step 4 of `foldLinkedAccounts`.
  // REFERRAL BIND (PRD 05 stage 3), post-commit for the same reason the
  // account-link emit above is: `bindReferral` announces `referral.bound` on
  // both planes, and a resolve that rolled back must never have announced a
  // bind that never happened. This is the ONE bind site precisely because
  // `resolveContactShared` is the ONE owner of every `resolveOrCreateContact`
  // / `resolveContactNoCreate` call.
  //
  // The keys scanned are every key this resolve just made this contact's:
  // the resolved canonical key (which the create arm's `adoptOrphanHistory`
  // just stamped history under), the anon key supplied by the identify call,
  // and any key a merge absorbed. `bindTouches` is a no-op for a key with no
  // unbound touch, so the extra scans cost one indexed lookup on a partial
  // index built for exactly this query.
  if (resolved.id !== null) {
    const boundContactId = resolved.id;
    const keys = new Set<string>([resolved.resolvedKey]);
    if (opts.anonymousId) keys.add(opts.anonymousId);
    for (const key of resolved.mergedKeys ?? []) keys.add(key);
    // AWAITED, not fire-and-forget: the same ingest that identifies the
    // referee may ALSO be the qualify event (a `signup` carrying the email),
    // and `ingestEvent`'s qualify hook runs after this resolve and reads
    // `status = 'bound'`. A detached bind would lose that race and the touch
    // would sit at `touched` until the next qualifying event. Errors are still
    // swallowed with an attributed log: an identify must never fail because a
    // referral edge could not be stamped.
    try {
      const { bindReferral } = await import("../referral-intent.js");
      for (const refereeKey of keys) {
        await bindReferral({ db, refereeKey, contactId: boundContactId });
      }
    } catch (error: unknown) {
      logger.warn("referral bind failed", {
        contactId: boundContactId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  if (resolved.linkUnlinks && resolved.linkUnlinks.length > 0) {
    emitAccountUnlinked(db, resolved.linkUnlinks);
    // THE JOURNEY PLANE, beside the outbound one (PRD 08 T5). TWO DIFFERENT
    // PLANES: `emitAccountUnlinked` writes a `webhook_deliveries` row for the
    // CUSTOMER'S subscriber; this writes `user_events` + pushes to Hatchet so
    // a journey can trigger on `account.unlinked`. Neither may be collapsed
    // into the other — see the header of `lib/account-link-ingest.ts`.
    //
    // Yes, this re-enters `ingestEvent`, which is what called this resolver.
    // It is bounded at one hop and cannot loop: `fact.owner.contactId` is the
    // LOSER row (soft-deleted by the merge just above), so the re-ingest takes
    // the provenance-pin branch, which follows the merge alias to the SURVIVOR
    // and returns without probing value keys — so it can neither merge again
    // nor produce a second `linkUnlinks`. It is also fire-and-forget and
    // strictly post-commit, so it cannot slow or fail the resolve.
    //
    // A BULK importer opts OUT here (`enrollJourneys: false`): one job can fold
    // many rows, and left on it would fan out one enrolment per merged row that
    // dropped a live link. The outbound `emitAccountUnlinked` above is
    // deliberately NOT gated — the customer's mirror converges regardless.
    if (opts.enrollJourneys !== false) {
      for (const fact of resolved.linkUnlinks) {
        ingestAccountUnlinked(db, fact);
      }
    }
  }

  return resolved;
}

/**
 * THE resolver (D1) — create-on-miss. A thin entry point over
 * {@link resolveContactShared} (see there for the create / fill-in-link /
 * collide-MERGE arms and the INSERT-race lock strategy). Behavior and published
 * type are unchanged by the extraction: `id` is a plain `string`, never `null`,
 * because this entry point never passes `refuseCreateWithKey` — the refusal arm
 * is unreachable from here. That matters concretely (D3): three sites annotate
 * on `Awaited<ReturnType<typeof resolveOrCreateContact>>`, one of them the
 * published `IdentityService.linkContact`, so widening `id` here would ripple
 * into the semver surface. Callers that want the refusal reach for
 * {@link resolveContactNoCreate} instead.
 */
export async function resolveOrCreateContact(
  opts: ResolveContactOptions,
): Promise<{
  id: string;
  /**
   * The contact's canonical text user_id key AFTER this resolve
   * (`external_id ?? anonymous_id ?? id`), i.e. {@link contactKey} of the final
   * row — for a merge, the SURVIVOR's key. Lets callers (ingestEvent) key the
   * history tables without a second read-back of the contact row.
   */
  resolvedKey: string;
  created: boolean;
  linked: boolean;
  merged: boolean;
  /**
   * SAFE-to-absorb loser keys (§5.3 MF-2): the anonymous/uuid keys the resolver
   * folded INTO `resolvedKey` this call — populated only on a collide-MERGE or a
   * canonical-key flip that absorbed an anon/uuid key. Callers fan these out via
   * `mergeAnalyticsIdentities({ distinctId: resolvedKey, alias: <key> })`. An
   * `external_id` is NEVER listed here (it carried an identified PostHog person;
   * aliasing it is the merge PostHog refuses — R2/R4); it surfaces in
   * {@link mergedIdentifiedKeys} instead. Empty/absent ⇒ nothing to stitch.
   */
  mergedKeys?: string[];
  /**
   * Loser keys MF-2 could NOT safely absorb — already-identified `external_id`s
   * (and the superseded `external_id` on a key flip). These are the known
   * steady-state twin residual (§10, OQ-1); callers log them as
   * `identity.merge.residual_twin` for observability. Never aliased.
   */
  mergedIdentifiedKeys?: string[];
  /**
   * PRD 04: the `linked_accounts` soft-unlinks a collide-MERGE performed
   * (loser's live singleton link lost the arbitration — see
   * {@link MergedLinkUnlink}). PRD 08 emits one `account.unlinked` per entry
   * post-commit. Absent when the resolve unlinked nothing.
   */
  linkUnlinks?: MergedLinkUnlink[];
}> {
  // PRD 06: this entry point is create-on-miss BY CONTRACT — honouring a
  // refuse-on-miss policy here would make the refusal arm reachable and force
  // the published `id: string` to widen (D3). Reject loudly rather than guess.
  if (opts.policy && opts.policy.create !== "on-miss") {
    throw new Error(
      "resolveOrCreateContact is create-on-miss by contract (D3: `id` is " +
        'never null) — use resolveContactNoCreate for `create: "refuse-on-miss"`',
    );
  }
  const resolved = await resolveContactShared(opts);
  if (resolved.id === null) {
    // Unreachable: `refuseCreateWithKey` is never set on this path (and a
    // refuse-on-miss policy is rejected above), so every arm either resolves a
    // row or inserts one. Narrows `id` without a cast.
    throw new Error("resolveOrCreateContact resolved to no contact");
  }
  return { ...resolved, id: resolved.id };
}

/**
 * THE resolver's refuse-on-miss sibling (D1/D3). Same implementation, same
 * fill-in-link and collide-MERGE behavior — the ONLY difference is that a miss
 * returns `{ id: null }` instead of minting a `contacts` row. Use it wherever a
 * write is pure OBSERVATION (an unidentified browser, a chat-gateway presence
 * ping): seeing traffic is not grounds for a CRM row, and the event still
 * stores under `resolvedKey` (D2), so journey routing, exit checks and
 * analytics mirroring are untouched.
 *
 * PRECONDITION (D8) — THROWS unless the highest-precedence supplied key is
 * `userId` or `anonymousId`. The canonical key is
 * `contactKey = external_id ?? anonymous_id ?? id`, so `email` and `discord_id`
 * are NEVER canonical: for an email-only / discord-only call today's code keys
 * history on the freshly-minted row's uuid, which a refusal cannot reproduce and
 * for which no repoint path back exists. Refusal there would strand history, so
 * the shape is rejected as a misuse rather than silently mis-keyed.
 *
 * The refusal key is exactly what the create arm would have made canonical for
 * the two permitted shapes (`userId ?? anonymousId`), so a refused call and a
 * creating one agree on `resolvedKey` byte-for-byte.
 */
export async function resolveContactNoCreate(
  opts: ResolveContactOptions,
): Promise<{
  /** `null` ⇒ REFUSED: no live contact owned any supplied key, and none was
   * minted. Otherwise the resolved (linked/merged) contact's id. */
  id: string | null;
  /** As {@link resolveOrCreateContact}; on a refusal, the supplied key. */
  resolvedKey: string;
  /** Always false — this entry point never mints. */
  created: false;
  linked: boolean;
  merged: boolean;
  mergedKeys?: string[];
  mergedIdentifiedKeys?: string[];
  /** As {@link resolveOrCreateContact} (PRD 04). */
  linkUnlinks?: MergedLinkUnlink[];
}> {
  // Mirror the shared body's normalization so the precondition reads the same
  // keys resolution will (a whitespace-only `userId` is not a supplied key).
  const userId = opts.userId?.trim() || undefined;
  const anonymousId = opts.anonymousId?.trim() || undefined;
  const refuseCreateWithKey = userId ?? anonymousId;
  if (!refuseCreateWithKey) {
    throw new Error(
      "resolveContactNoCreate requires userId or anonymousId as the " +
        "highest-precedence key (D8): email/discordId are never canonical, so " +
        "a refusal there would key history on a row uuid that was never minted",
    );
  }

  // PRD 06: with a declared policy the legacy internal channel stays UNSET —
  // the shared body re-derives the identical `userId ?? anonymousId` refusal
  // key from the same normalized locals (validated present above), so `policy`
  // and `refuseCreateWithKey` can never collide.
  if (opts.policy) {
    if (opts.policy.create !== "refuse-on-miss") {
      throw new Error(
        "resolveContactNoCreate never mints (`created` is pinned false) — " +
          'its policy must declare `create: "refuse-on-miss"`; use ' +
          "resolveOrCreateContact for create-on-miss",
      );
    }
    const resolved = await resolveContactShared(opts);
    return { ...resolved, created: false };
  }

  const resolved = await resolveContactShared({ ...opts, refuseCreateWithKey });
  // Structurally always false (the create arm is refused above); pinned in the
  // type so callers can't branch on a create this entry point cannot perform.
  return { ...resolved, created: false };
}
