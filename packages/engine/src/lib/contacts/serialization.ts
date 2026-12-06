import { contactAliases, contacts, type emailPreferences } from "@hogsend/db";
import { ilike, isNotNull, or, type SQL, sql } from "drizzle-orm";
import type { ContactRow } from "./types.js";

export interface SerializedContact {
  id: string;
  externalId: string | null;
  email: string | null;
  properties: Record<string, unknown>;
  firstSeenAt: string;
  lastSeenAt: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Serialize a contact row to its JSON shape (timestamps → ISO strings). The
 * PUBLIC `/v1/contacts` Contact shape (§2.5 / `@hogsend/client`) does NOT include
 * `anonymousId`; the admin surface does. `includeAnonymousId` toggles that single
 * field (and the return type) so both routes share one serializer without
 * diverging the public type.
 */
export function serializeContact(
  row: ContactRow,
  opts: { includeAnonymousId: true },
): SerializedContact & { anonymousId: string | null };
export function serializeContact(
  row: ContactRow,
  opts?: { includeAnonymousId?: false },
): SerializedContact;
export function serializeContact(
  row: ContactRow,
  opts?: { includeAnonymousId?: boolean },
): SerializedContact & { anonymousId?: string | null } {
  return {
    id: row.id,
    externalId: row.externalId,
    ...(opts?.includeAnonymousId ? { anonymousId: row.anonymousId } : {}),
    email: row.email,
    properties: (row.properties ?? {}) as Record<string, unknown>,
    firstSeenAt: row.firstSeenAt.toISOString(),
    lastSeenAt: row.lastSeenAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * The BROWSER-safe projection of a contact (`GET /v1/contacts/me`). Applies the
 * operator allowlist: only EXACT `publicProperties` keys survive, and `email`
 * is present only when `exposeEmail` is on. A missing row projects to
 * `{ identified: false, traits: {} }` — the route never 404s, so the absence of
 * a contact is indistinguishable from an empty allowlist.
 *
 * `identified` means the row carries a real identity (`externalId` or `email`);
 * an anonymous-only row reads its own traits but is NOT identified.
 */
export function projectPublicContact(
  row: ContactRow | null | undefined,
  config: { publicProperties: string[]; exposeEmail: boolean },
): {
  identified: boolean;
  traits: Record<string, unknown>;
  email?: string | null;
} {
  const props = (row?.properties ?? {}) as Record<string, unknown>;
  const traits: Record<string, unknown> = {};
  if (row) {
    for (const key of config.publicProperties) {
      if (Object.hasOwn(props, key)) traits[key] = props[key];
    }
  }
  return {
    identified: Boolean(row && (row.externalId || row.email)),
    traits,
    ...(config.exposeEmail ? { email: row?.email ?? null } : {}),
  };
}

export function serializePrefs(row: typeof emailPreferences.$inferSelect) {
  return {
    id: row.id,
    userId: row.userId,
    email: row.email,
    unsubscribedAll: row.unsubscribedAll,
    suppressed: row.suppressed,
    bounceCount: row.bounceCount,
    categories: (row.categories ?? {}) as Record<string, boolean>,
    suppressedAt: row.suppressedAt?.toISOString() ?? null,
    lastBounceAt: row.lastBounceAt?.toISOString() ?? null,
  };
}

export function contactSearchFilter(search: string) {
  return or(
    ilike(contacts.email, `%${search}%`),
    ilike(contacts.externalId, `%${search}%`),
    ilike(contacts.anonymousId, `%${search}%`),
    ilike(contacts.discordId, `%${search}%`),
    sql`exists (select 1 from ${contactAliases}
      where ${contactAliases.contactId} = ${contacts.id}
        and ${contactAliases.aliasValue} ilike ${`%${search}%`})`,
  );
}

/**
 * "Has this person EVER identified?" — the single display predicate behind
 * `GET /v1/admin/contacts?identity=…` and Studio's identified-only default.
 */
export function identifiedContactFilter(): SQL {
  return or(
    isNotNull(contacts.externalId),
    isNotNull(contacts.email),
    isNotNull(contacts.discordId),
    isNotNull(contacts.phone),
  ) as SQL;
}

/**
 * Normalized, sendable email: `trim` + `toLowerCase`. No dot/+tag stripping —
 * we store the normalized raw email so the address remains deliverable.
 */
export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/** `normalizeEmail` for a maybe-missing address. */
export function normalizeEmailOrNull(
  email: string | null | undefined,
): string | null {
  return email ? normalizeEmail(email) : null;
}

/**
 * Top-level property keys whose object value is DEEP-merged (one level) rather
 * than wholly replaced. The §2.1 shallow `||` contract clobbers a top-level key
 * outright, so a nested metadata object (e.g. the Discord connector's
 * `properties.discord`) would lose every field the current event doesn't carry
 * (a reaction knows `last_seen` but not `username`, so it would erase a
 * previously-captured `username`). Listing the key here makes ONLY that key
 * additive — siblings stay strictly shallow, preserving the documented contract
 * for everything else. NON-KEY metadata only; never an identity-resolution key.
 */
export const DEEP_MERGE_KEYS = ["discord", "telegram"] as const;

/**
 * Merge `patch` onto the existing jsonb properties (§2.1 contract): additive
 * `COALESCE(existing,'{}') || patch` where the patch wins on key conflict AND an
 * explicit `null` value in the patch CLEARS that key (it is not stored as JSON
 * null). `jsonb_strip_nulls` over the merged result drops every null-valued key
 * — so `{ plan: null }` removes `plan` rather than leaving `"plan": null`.
 *
 * Caveat: `jsonb_strip_nulls` also strips any PRE-EXISTING null-valued keys on
 * the contact, which is the intended "null === unset" model (the condition
 * engine already treats JSON null and absent identically).
 *
 * EXCEPTION — keys in {@link DEEP_MERGE_KEYS} that carry an object value are
 * merged ONE level deep: `existing.discord || patch.discord` instead of the
 * top-level `||` replacing `discord` wholesale. Postgres has no recursive `||`,
 * so we build the deep-merged sub-object explicitly and overlay it last. A
 * non-object value for such a key (or an absent one) falls through to the normal
 * shallow merge untouched.
 */
export function mergePropertiesSql(patch: Record<string, unknown>) {
  let merged = sql`COALESCE(${contacts.properties}, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb`;
  for (const key of DEEP_MERGE_KEYS) {
    const sub = patch[key];
    if (sub && typeof sub === "object" && !Array.isArray(sub)) {
      // existing[key] (already an object or absent) || patch[key] — the prior
      // sub-object's fields survive any field the current patch omits.
      // `${key}` is cast to ::text: jsonb_build_object is VARIADIC "any" and `->`
      // is overloaded (text key vs int index), so an untyped bound parameter
      // can't have its type inferred ("could not determine data type of $n").
      merged = sql`${merged} || jsonb_build_object(${key}::text, COALESCE(${contacts.properties} -> ${key}::text, '{}'::jsonb) || ${JSON.stringify(sub)}::jsonb)`;
    }
  }
  return sql`jsonb_strip_nulls(${merged})`;
}

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

/**
 * Spread-merge one `layer` onto the accumulated `acc` (incoming wins per key),
 * the in-memory analogue of {@link mergePropertiesSql}'s deep-merge exception
 * for the collide-MERGE fold (which folds properties via JS spread, not SQL).
 * For each {@link DEEP_MERGE_KEYS} key that is an object on BOTH `acc` and the
 * incoming `layer`, the sub-objects are themselves shallow-merged (incoming
 * wins per sub-key) so the layer can't clobber fields the accumulator already
 * holds — must read the PRE-spread `acc` value, hence a fresh result object.
 */
export function foldLayer(
  acc: Record<string, unknown>,
  layer: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...acc, ...layer };
  for (const key of DEEP_MERGE_KEYS) {
    const a = acc[key];
    const b = layer[key];
    if (isPlainObject(a) && isPlainObject(b)) {
      out[key] = { ...a, ...b };
    }
  }
  return out;
}

/**
 * The JS analogue of {@link mergePropertiesSql} for the in-memory merge-fold:
 * spread-merge then drop null-valued keys so explicit null clears a key (§2.1).
 */
export function stripNulls(
  props: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(props)) {
    if (v !== null) out[k] = v;
  }
  return out;
}

/** SURVIVOR RULE: identified (has external_id) > anonymous; then OLDEST
 * firstSeenAt; final tie-break lowest id. */
export function pickSurvivor(rows: ContactRow[]): {
  survivor: ContactRow;
  losers: ContactRow[];
} {
  const sorted = [...rows].sort((a, b) => {
    const aIdent = a.externalId ? 0 : 1;
    const bIdent = b.externalId ? 0 : 1;
    if (aIdent !== bIdent) return aIdent - bIdent;
    const aSeen = a.firstSeenAt.getTime();
    const bSeen = b.firstSeenAt.getTime();
    if (aSeen !== bSeen) return aSeen - bSeen;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  const [survivor, ...losers] = sorted;
  if (!survivor) {
    // Unreachable: callers only invoke this with >= 2 candidates.
    throw new Error("pickSurvivor called with no candidates");
  }
  return { survivor, losers };
}

/** The canonical text user_id key for a contact: external_id ?? anonymous_id ??
 * id. This is what the 5 contact-referencing tables join on (risk 1). */
export function contactKey(row: ContactRow): string {
  return row.externalId ?? row.anonymousId ?? row.id;
}

/**
 * The SQL analogue of {@link contactKey}: the canonical text user_id key as a
 * `coalesce(external_id, anonymous_id, id::text)` fragment. The `::text` cast on
 * `id` (uuid) is required — `coalesce(text, text, uuid)` is rejected by Postgres
 * (42804). Used by every set-based query that projects/joins on the resolved key
 * (bucket backfill + reconcile) so the cast lives in exactly one place.
 */
export function contactKeySql() {
  return sql<string>`coalesce(${contacts.externalId}, ${contacts.anonymousId}, ${contacts.id}::text)`;
}
