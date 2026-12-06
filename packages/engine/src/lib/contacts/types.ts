import type { contacts, Database } from "@hogsend/db";
import type { LinkOwner } from "../account-links.js";

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `contact_aliases.reason` values written by PRD 02's dual-write and backfill.
 * One exported const per value so the writer (here), the backfill job
 * (`workflows/identity-alias-backfill.ts`) and any rollback statement share a
 * single spelling — `reason` is bare text with no CHECK, so a typo would
 * silently escape a string-matched filter. The pre-existing `'promote'` /
 * `'merge'` literals are provenance events and are deliberately not touched.
 */
export const ALIAS_REASON_RESOLVE = "resolve";
export const ALIAS_REASON_BACKFILL = "backfill";

/**
 * Thrown by {@link resolveOrCreateContact} when a PUBLISHABLE (browser, pk_) anon
 * write would attach to / merge into / mutate a contact that already carries an
 * IDENTIFIED key (`external_id` or `email`), OR would drive a collide-MERGE.
 *
 * The `anonymousId` (PostHog `get_distinct_id()`) is browser-readable by design,
 * so on the publishable path it is NOT a secret and must never be a merge driver
 * or a path to a victim's identified contact. An anon-only publishable write may
 * only create or update its OWN anonymous-only contact. Handlers translate this
 * to a 403. The secret-key path NEVER sets `restrictToAnonymous`, so its behavior
 * is unchanged.
 */
export class PublishableAnonymousMergeError extends Error {
  constructor(
    message = "publishable anonymous write cannot attach to or merge an identified contact",
  ) {
    super(message);
    this.name = "PublishableAnonymousMergeError";
  }
}

/**
 * Thrown by the resolver when a supplied identity key's kind is absent from
 * the caller's declared `ResolvePolicy.trustedKinds` (PRD 06 T5).
 *
 * INTERNAL — deliberately NOT exported from `index.ts`. This is defence in
 * depth, not a request-shaping tool: every browser-facing route is already
 * gated one layer up (`gatePublishableIdentity` for `/v1/events`,
 * `/v1/contacts` and the `lists` handlers; `arrive`'s keys come from the
 * first-write-wins stamp; `feed`'s re-ingests are engine-internal full-trust
 * with a server-derived subject — the three-legged L3 proof), so this throw
 * is unreachable from every route today. It exists to catch a FUTURE route
 * that forgets the gate — a caller bug, surfaced loudly in dev, never a
 * condition for consumers to branch on. Thrown BEFORE any advisory lock is
 * taken and before the transaction opens, so a refused call leaves no lock
 * and no row behind.
 */
export class UntrustedKeyKindError extends Error {
  constructor(kind: string, trustedKinds: readonly string[]) {
    super(
      `identity key kind "${kind}" is not in this caller's declared ` +
        `trustedKinds [${trustedKinds.join(", ")}] — the caller supplied a ` +
        "key it is not authorized to assert (PRD 06 T5)",
    );
    this.name = "UntrustedKeyKindError";
  }
}

/**
 * Thrown by {@link resolveOrCreateContact}'s engine-internal `contactId` pin when
 * the pinned subject row no longer exists and no merge-alias chain leads to a live
 * survivor (the subject was hard-deleted). The internal re-emit is then dropped
 * (ingestEvent returns `{ stored: false }`, logs `identity.provenance.lost`) rather
 * than value-resolving — a value fall-back could mint the very phantom twin the
 * pin exists to prevent. Reachable ONLY for a hard-deleted/unfollowable subject.
 */
export class ContactProvenanceLostError extends Error {
  constructor(public readonly contactId: string) {
    super(
      `contact provenance lost: no live contact or survivor for ${contactId}`,
    );
    this.name = "ContactProvenanceLostError";
  }
}

/**
 * The transaction handle drizzle hands to a `db.transaction(cb)` callback. It
 * exposes the same `.select/.insert/.update/.execute/.query` surface as the
 * top-level `Database`, so the merge helpers below accept it interchangeably.
 */
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

export type ContactRow = typeof contacts.$inferSelect;

/**
 * The four key kinds identity resolution understands (PRD 06 — the module-local
 * `Kind` promoted to the public API). `phone` is deliberately absent: it is not
 * yet a merge-participating kind (SMS STOP resolves a contact by a direct
 * `contacts.phone` lookup, outside the resolver).
 */
export type IdentityKind = "external" | "email" | "anonymous" | "discord";

// Module-local shorthand retained so this file's existing signatures
// (`ResolveKey`, `resolveViaAlias`, …) don't churn.
export type Kind = IdentityKind;

/**
 * Explicit, caller-declared trust for ONE resolve call (PRD 06). Replaces the
 * legacy inference from `restrictToAnonymous`/`allowCreate` plus *which keys
 * happen to be present*: trust travels with the call instead of being
 * reconstructed inside the resolver. Pass at most one shape — `policy` OR the
 * legacy fields — never both (the resolver throws; no precedence rule exists).
 */
export interface ResolvePolicy {
  /**
   * MINT policy. `"on-miss"` is the historic create arm: when no live contact
   * owns any supplied key, insert one. `"refuse-on-miss"` is the D1 observation
   * refusal: return `{ id: null }` and mint nothing (reachable only through
   * {@link resolveContactNoCreate}). The refusal KEY is never accepted from the
   * caller — it stays DERIVED (`userId ?? anonymousId`) and D8-validated inside
   * `resolveContactNoCreate`: a caller-supplied key could diverge from what the
   * create arm would have made canonical and strand the event's history under a
   * key no contact will ever own (A1).
   */
  create: "on-miss" | "refuse-on-miss";
  /**
   * MERGE/ATTACH policy. `"any"` is the historic unrestricted behavior.
   * `"anonymous-only"` is the publishable clamp (§Phase 1 GAP-1, the legacy
   * `restrictToAnonymous`): it bites only when the supplied keys are EXACTLY
   * one `anonymous` key, and then refuses to fill-in-link to / merge with an
   * identified contact and ignores the `contactId` provenance pin.
   *
   * `"never-identified-pair"` is RESERVED and NOT IMPLEMENTED — selecting it
   * throws until it is. It names the rule the current vocabulary cannot
   * express: never merge two ALREADY-IDENTIFIED persons. The concrete harm it
   * will one day prevent: person A signs in on a browser (the browser's anon
   * id `V` is claimed onto A's identified contact), then person B signs in on
   * the SAME browser without `reset()` — the resolve `{ userId: B,
   * anonymousId: V }` finds two candidates, both identified, and
   * `mergeContacts` folds two real humans into one: {@link pickSurvivor}
   * prefers identified-then-oldest and never checks whether BOTH candidates
   * are identified. Shared computers, family devices and kiosks make this an
   * ordinary event, not an attack. Fixing it is a behaviour change and out of
   * this refactor's scope (D8); no built-in caller selects the value.
   */
  allowMerge: "any" | "anonymous-only" | "never-identified-pair";
  /**
   * The key kinds THIS CALLER is authorized to assert. ENFORCED (PRD 06 T5):
   * a supplied key whose kind is absent from this list throws
   * `UntrustedKeyKindError` — after the keys array is built, before any
   * advisory lock is taken and before the transaction opens. The default when
   * no policy is supplied is all four kinds, so legacy-shape callers are
   * unaffected.
   */
  trustedKinds: readonly IdentityKind[];
}

/** Every kind — the legacy shapes' implicit trust grant (the server default).
 * Exported (module-level, not public API) so policy-declaring callers state
 * the full grant without re-spelling the four literals (PRD 06 T3). */
export const ALL_IDENTITY_KINDS: readonly IdentityKind[] = [
  "external",
  "email",
  "anonymous",
  "discord",
];

export interface ResolveKey {
  kind: Kind;
  value: string;
}

/** Postgres uuid syntax — guards the `contacts.id` fallback cast below. */
export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The identity keys + options EVERY resolve entry point accepts. Named (rather
 * than inline) so {@link resolveOrCreateContact} and {@link
 * resolveContactNoCreate} declare one option shape over one implementation
 * ({@link resolveContactShared}) and can never drift apart. Purely an
 * extraction — the exported parameter type is structurally unchanged.
 */
export interface ResolveContactOptions {
  db: Database;
  userId?: string;
  email?: string;
  anonymousId?: string;
  discordId?: string;
  contactProperties?: Record<string, unknown>;
  /**
   * PUBLISHABLE (browser, pk_) safety clamp (§Phase 1 GAP-1). When set, an
   * anon-only write (no `userId`/`email`/`discordId`) may ONLY create or update
   * its own anonymous-only contact: it is forbidden from filling-in-linking to,
   * or merging with, any contact that already carries an `external_id`/`email`,
   * and from driving a collide-MERGE — throwing {@link
   * PublishableAnonymousMergeError}. The `anonymousId` is browser-readable
   * (`get_distinct_id()`), so without this clamp a pk_ key could forge events as
   * / poison a victim's identified contact via the anon resolution arm. The
   * secret-key path NEVER sets this, so its behavior is byte-for-byte unchanged.
   *
   * @deprecated PRD 06 — declare {@link ResolvePolicy} instead:
   * `policy: { allowMerge: "anonymous-only", … }`. Still fully accepted and
   * honoured (removal is a breaking change deferred to a later sweep), but
   * mutually exclusive with `policy` — supplying both shapes throws.
   */
  restrictToAnonymous?: boolean;
  /**
   * Explicit caller trust (PRD 06). Mutually exclusive with the legacy
   * `restrictToAnonymous` field (and, on the internal shared body, the derived
   * `refuseCreateWithKey` channel): supplying both shapes throws — no
   * precedence rule exists. Absent ⇒ the legacy fields (or their defaults)
   * apply unchanged.
   */
  policy?: ResolvePolicy;
  /**
   * ENGINE-INTERNAL provenance — the subject contact's UNFORGEABLE row id
   * (`contacts.id`, a server-minted uuid). Set ONLY by engine-internal re-emit
   * sites that already resolved the subject (ingestEvent's downstream re-ingests,
   * the feed mark/clear re-ingests, journey/bucket re-emits). When present (and
   * uuid-shaped, and not a clamped publishable write), the resolver PINS to that
   * exact row — never value-resolving, never minting — so an internal event whose
   * `userId` is a contact's own canonical key (its anonymous_id/id round-tripping)
   * folds back into that contact instead of minting a phantom `external_id` twin.
   * NEVER settable from a request body: the public `/v1/events`/`/v1/contacts`/
   * `/v1/feed` Zod schemas omit it and their handlers build the resolve call
   * literally, so an attacker cannot forge provenance. Mutually exclusive with
   * `restrictToAnonymous`.
   */
  contactId?: string;
  /**
   * PROVENANCE (best-effort metadata, NOT an identity key): the Source id that
   * created this contact — a Contact Source id ("clay"/"attio") or the ingest
   * `source`. First-touch: written on create, and on a fill-in-link/merge that
   * supplies one ONLY when the resolved row has none; never overwrites an
   * existing value. NEVER participates in key resolution or survivor selection,
   * so it cannot steer identity — a safe non-identity column threaded alongside.
   */
  source?: string;
  /** Timestamp paired with {@link source}; defaults to now() at create time. */
  sourcedAt?: Date;
  /**
   * JOURNEY-PLANE opt-out for the merge fold's `account.unlinked` re-ingest
   * (PRD 08 T5). Default `true`: an organic resolve (a live `/v1/events`
   * ingest that happens to fold two contacts) SHOULD enrol journeys on the
   * `account.unlinked` a merge produced, exactly as a direct unlink would.
   *
   * A BULK importer sets `false`. A CSV import is a statement about the PAST,
   * and one job can merge many rows whose losers each held a live linked
   * account — so left on, a single import would fan out one journey enrolment
   * per such row (the same amplification class the `/v1/accounts/import`
   * route gates with its own `enrollJourneys`). This suppresses ONLY the
   * journey plane; the outbound `account.unlinked` webhook still fires, so the
   * customer's mirror converges whether or not a journey ran.
   */
  enrollJourneys?: boolean;
}

/**
 * One `linked_accounts` soft-unlink the merge fold performed (PRD 04 T2): the
 * loser's live singleton link lost the arbitration to the survivor's. PRD 08
 * emits one `account.unlinked` per entry AFTER the resolve transaction
 * commits; nothing is emitted here (DECISIONS §8). `version` is that pair's
 * OWN next version, a STRING end to end (DECISIONS §5.1).
 */
export interface MergedLinkUnlink {
  provider: string;
  providerUserId: string;
  version: string;
  /** The loser contact that held the soft-unlinked row. */
  contactId: string;
  reason: "relinked";
  /**
   * The owner facts the store read INSIDE the fold's transaction (DECISIONS
   * §15.5). PRD 08's payload carries `userId` (`contactKey()`) and `email`,
   * and neither lives on `linked_accounts` — without carrying them here the
   * post-commit emit would either ship two nulls or bolt a second contacts
   * read on after the lock released, which is no longer the state that
   * committed. `unlinkAccountInTx`'s `unlinked` arm returns it
   * (`account-links.ts:260`) and the fold only narrows to that arm, so the
   * fold copies it straight across — no extra query.
   */
  owner: LinkOwner;
}

/**
 * The shared implementation's result. Identical to
 * {@link resolveOrCreateContact}'s (documented there) EXCEPT that `id` is
 * nullable: the refusal arm returns `null`. The two exported entry points
 * re-narrow it — `resolveOrCreateContact` back to `string`, so its published
 * type never widens (D3).
 */
export interface ResolveContactSharedResult {
  id: string | null;
  resolvedKey: string;
  created: boolean;
  linked: boolean;
  merged: boolean;
  mergedKeys?: string[];
  mergedIdentifiedKeys?: string[];
  /** PRD 04: link soft-unlinks a collide-MERGE performed (see
   * {@link MergedLinkUnlink}). Absent when the resolve unlinked nothing. */
  linkUnlinks?: MergedLinkUnlink[];
}

export interface ResolveCtx {
  userId?: string;
  email?: string;
  anonymousId?: string;
  discordId?: string;
  patch: Record<string, unknown>;
  hasPatch: boolean;
  /** First-touch provenance (see {@link resolveOrCreateContact} `source`). */
  source?: string;
  sourcedAt?: Date;
}
