import { apiKeys, type Database, streams, userEvents } from "@hogsend/db";
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  sql,
} from "drizzle-orm";

export const STREAM_KINDS = ["web", "mobile", "backend", "webhook"] as const;
export type StreamKind = (typeof STREAM_KINDS)[number];

export const STREAM_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const STREAM_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export const DEFAULT_STREAM_COLORS = [
  "#f64838", // hogsend vermilion
  "#3b82f6", // blue
  "#10b981", // emerald
  "#f59e0b", // amber
  "#8b5cf6", // violet
  "#ec4899", // pink
  "#06b6d4", // cyan
  "#84cc16", // lime
] as const;

export type StreamHealth = "live" | "quiet" | "idle" | "waiting";

export interface StreamBadge {
  id: string;
  slug: string;
  name: string;
  color: string;
}

export interface SerializedStream {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  kind: StreamKind;
  origins: string[];
  color: string;
  lastEventAt: string | null;
  archivedAt: string | null;
  health: StreamHealth;
  createdAt: string;
  updatedAt: string;
}

export interface StreamOverviewItem extends SerializedStream {
  events24h: number;
  events7d: number;
  activeContacts24h: number;
  activeContacts7d: number;
  keyCount: number;
}

export interface PortfolioOverview {
  totals: {
    streams: number;
    liveStreams: number;
    events24h: number;
    events7d: number;
    activeContacts24h: number;
    activeContacts7d: number;
  };
  streams: StreamOverviewItem[];
}

export class StreamSlugConflictError extends Error {
  constructor(slug: string) {
    super(`A live stream with slug "${slug}" already exists`);
    this.name = "StreamSlugConflictError";
  }
}

export class InvalidStreamOriginError extends Error {
  constructor(raw: string) {
    super(`Invalid origin URL: "${raw}"`);
    this.name = "InvalidStreamOriginError";
  }
}

/** Normalize and deduplicate browser origin URLs (e.g. `https://app.example.com`). */
export function normalizeStreamOrigins(origins: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of origins) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new InvalidStreamOriginError(raw);
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new InvalidStreamOriginError(raw);
    }
    const origin = parsed.origin;
    if (!seen.has(origin)) {
      seen.add(origin);
      out.push(origin);
    }
  }
  return out;
}

/** Compute a stream's live/quiet/idle/waiting health from its `lastEventAt` heartbeat. */
export function computeStreamHealth(
  lastEventAt: Date | null,
  now = Date.now(),
): StreamHealth {
  if (!lastEventAt) return "waiting";
  const ageMs = now - lastEventAt.getTime();
  if (ageMs <= 60 * 60 * 1000) return "live";
  if (ageMs <= 7 * 24 * 60 * 60 * 1000) return "quiet";
  return "idle";
}

export function serializeStream(
  row: typeof streams.$inferSelect,
  now = Date.now(),
): SerializedStream {
  const kind = (STREAM_KINDS as readonly string[]).includes(row.kind)
    ? (row.kind as StreamKind)
    : "web";
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description ?? null,
    kind,
    origins: row.origins ?? [],
    color: row.color,
    lastEventAt: row.lastEventAt ? row.lastEventAt.toISOString() : null,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    health: computeStreamHealth(row.lastEventAt ?? null, now),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Hot-path-safe in-memory lookup cache (60s TTL, zero extra queries on idle/keyed ingest)
// ---------------------------------------------------------------------------

interface CachedStreamEntry {
  id: string;
  slug: string;
  name: string;
  color: string;
  origins: string[];
}

interface StreamCacheSnapshot {
  loadedAt: number;
  byId: Map<string, CachedStreamEntry>;
  bySlug: Map<string, CachedStreamEntry>;
  byOrigin: Map<string, CachedStreamEntry>;
}

const STREAM_CACHE_TTL_MS = 60_000;
const TOUCH_DEBOUNCE_MS = 60_000;

let streamCache: StreamCacheSnapshot | null = null;
const lastTouchByStream = new Map<string, number>();

export function evictStreamCache(): void {
  streamCache = null;
}

export function clearStreamCaches(): void {
  streamCache = null;
  lastTouchByStream.clear();
}

async function loadStreamCache(db: Database): Promise<StreamCacheSnapshot> {
  if (streamCache && Date.now() - streamCache.loadedAt < STREAM_CACHE_TTL_MS) {
    return streamCache;
  }

  const rows = await db
    .select({
      id: streams.id,
      slug: streams.slug,
      name: streams.name,
      color: streams.color,
      origins: streams.origins,
    })
    .from(streams)
    .where(isNull(streams.archivedAt))
    .orderBy(asc(streams.createdAt));

  const byId = new Map<string, CachedStreamEntry>();
  const bySlug = new Map<string, CachedStreamEntry>();
  const byOrigin = new Map<string, CachedStreamEntry>();

  for (const r of rows) {
    const entry: CachedStreamEntry = {
      id: r.id,
      slug: r.slug,
      name: r.name,
      color: r.color,
      origins: r.origins ?? [],
    };
    byId.set(entry.id, entry);
    bySlug.set(entry.slug, entry);
    for (const origin of entry.origins) {
      // First-created live stream claiming an origin wins deterministically.
      if (!byOrigin.has(origin)) {
        byOrigin.set(origin, entry);
      }
    }
  }

  streamCache = { loadedAt: Date.now(), byId, bySlug, byOrigin };
  return streamCache;
}

/**
 * Resolve the owning `streamId` for an incoming event on the ingest hot path.
 *
 * Precedence:
 *   1. Explicit `streamSlug` (body `stream` or `X-Hogsend-Stream` header)
 *   2. Key-bound `apiKeyStreamId` (zero extra DB queries — already cached on the API key)
 *   3. Request `origin` header matched against live streams' `origins` (universal snippet)
 *   4. `null`
 *
 * Fast path: when none of `streamSlug`, `apiKeyStreamId`, or `origin` is supplied,
 * returns `null` immediately without touching the database.
 */
export async function resolveStreamForIngest(opts: {
  db: Database;
  streamSlug?: string | null;
  apiKeyStreamId?: string | null;
  origin?: string | null;
}): Promise<string | null> {
  const slug = opts.streamSlug?.trim().toLowerCase() || null;
  if (slug) {
    const cache = await loadStreamCache(opts.db);
    const matched = cache.bySlug.get(slug);
    if (matched) return matched.id;
    // Allow UUID passthrough if a caller explicitly sends a stream id.
    const byId = cache.byId.get(slug);
    if (byId) return byId.id;
    return null;
  }

  if (opts.apiKeyStreamId) {
    return opts.apiKeyStreamId;
  }

  const rawOrigin = opts.origin?.trim();
  if (!rawOrigin) {
    return null;
  }

  let normalizedOrigin: string;
  try {
    normalizedOrigin = new URL(rawOrigin).origin;
  } catch {
    return null;
  }

  const cache = await loadStreamCache(opts.db);
  return cache.byOrigin.get(normalizedOrigin)?.id ?? null;
}

/**
 * Bump `streams.last_event_at` fire-and-forget, debounced to at most once per
 * 60 seconds per stream so hot-path ingest latency and statement count stay flat.
 */
export function touchStreamLastEvent(
  db: Database,
  streamId: string | null | undefined,
): void {
  if (!streamId) return;
  const now = Date.now();
  const prev = lastTouchByStream.get(streamId);
  if (prev !== undefined && now - prev < TOUCH_DEBOUNCE_MS) {
    return;
  }
  lastTouchByStream.set(streamId, now);
  db.update(streams)
    .set({ lastEventAt: new Date(now) })
    .where(eq(streams.id, streamId))
    .then(() => {})
    .catch(() => {});
}

/** Batch-hydrate `StreamBadge` metadata for a set of stream IDs (including archived streams). */
export async function getStreamBadgeMap(
  db: Database,
  streamIds: readonly (string | null | undefined)[],
): Promise<Map<string, StreamBadge>> {
  const unique = [
    ...new Set(streamIds.filter((id): id is string => Boolean(id))),
  ];
  const map = new Map<string, StreamBadge>();
  if (unique.length === 0) return map;

  const rows = await db
    .select({
      id: streams.id,
      slug: streams.slug,
      name: streams.name,
      color: streams.color,
    })
    .from(streams)
    .where(inArray(streams.id, unique));

  for (const r of rows) {
    map.set(r.id, r);
  }
  return map;
}

// ---------------------------------------------------------------------------
// CRUD + Portfolio overview
// ---------------------------------------------------------------------------

export async function listStreams(
  db: Database,
  opts: { includeArchived?: boolean } = {},
): Promise<SerializedStream[]> {
  const rows = await db
    .select()
    .from(streams)
    .where(opts.includeArchived ? undefined : isNull(streams.archivedAt))
    .orderBy(asc(streams.createdAt));
  const now = Date.now();
  return rows.map((r) => serializeStream(r, now));
}

export async function getStreamById(
  db: Database,
  id: string,
): Promise<typeof streams.$inferSelect | null> {
  const [row] = await db
    .select()
    .from(streams)
    .where(eq(streams.id, id))
    .limit(1);
  return row ?? null;
}

function isUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code =
    (err as { code?: string; cause?: { code?: string } }).code ??
    (err as { cause?: { code?: string } }).cause?.code;
  return code === "23505";
}

export async function createStream(
  db: Database,
  input: {
    name: string;
    slug: string;
    description?: string | null;
    kind?: StreamKind;
    origins?: string[];
    color?: string;
  },
): Promise<SerializedStream> {
  const normalizedSlug = input.slug.trim().toLowerCase();
  const origins = normalizeStreamOrigins(input.origins ?? []);

  try {
    const [created] = await db
      .insert(streams)
      .values({
        name: input.name.trim(),
        slug: normalizedSlug,
        description: input.description?.trim() || null,
        kind: input.kind ?? "web",
        origins,
        color: input.color ?? DEFAULT_STREAM_COLORS[0],
      })
      .returning();

    if (!created) throw new Error("Failed to create stream");
    evictStreamCache();
    return serializeStream(created);
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new StreamSlugConflictError(normalizedSlug);
    }
    throw err;
  }
}

export async function updateStream(
  db: Database,
  id: string,
  patch: {
    name?: string;
    slug?: string;
    description?: string | null;
    kind?: StreamKind;
    origins?: string[];
    color?: string;
  },
): Promise<SerializedStream | null> {
  const values: Partial<typeof streams.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (patch.name !== undefined) values.name = patch.name.trim();
  if (patch.slug !== undefined) values.slug = patch.slug.trim().toLowerCase();
  if (patch.description !== undefined) {
    values.description = patch.description?.trim() || null;
  }
  if (patch.kind !== undefined) values.kind = patch.kind;
  if (patch.origins !== undefined) {
    values.origins = normalizeStreamOrigins(patch.origins);
  }
  if (patch.color !== undefined) values.color = patch.color;

  try {
    const [updated] = await db
      .update(streams)
      .set(values)
      .where(and(eq(streams.id, id), isNull(streams.archivedAt)))
      .returning();

    if (!updated) return null;
    evictStreamCache();
    return serializeStream(updated);
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new StreamSlugConflictError(patch.slug ?? id);
    }
    throw err;
  }
}

export async function archiveStream(
  db: Database,
  id: string,
): Promise<SerializedStream | null> {
  const now = new Date();
  const [archived] = await db
    .update(streams)
    .set({ archivedAt: now, updatedAt: now })
    .where(and(eq(streams.id, id), isNull(streams.archivedAt)))
    .returning();
  if (!archived) return null;
  evictStreamCache();
  lastTouchByStream.delete(id);
  return serializeStream(archived);
}

/**
 * Portfolio Command Center rollup across all live streams:
 * 24h & 7d event counts, distinct active people (by contact_id / user_id),
 * live key counts, and portfolio-wide deduplicated totals.
 */
export async function getPortfolioOverview(
  db: Database,
): Promise<PortfolioOverview> {
  const now = Date.now();
  const since24hIso = new Date(now - 24 * 60 * 60 * 1000).toISOString();
  const since7d = new Date(now - 7 * 24 * 60 * 60 * 1000);

  const [streamRows, perStreamStats, portfolioTotals, keyCounts] =
    await Promise.all([
      db
        .select()
        .from(streams)
        .where(isNull(streams.archivedAt))
        .orderBy(desc(streams.lastEventAt), asc(streams.createdAt)),
      db
        .select({
          streamId: userEvents.streamId,
          events24h: sql<number>`count(*) filter (where ${userEvents.occurredAt} >= ${since24hIso}::timestamptz)::int`,
          events7d: sql<number>`count(*)::int`,
          activeContacts24h: sql<number>`count(distinct coalesce(${userEvents.contactId}::text, ${userEvents.userId})) filter (where ${userEvents.occurredAt} >= ${since24hIso}::timestamptz)::int`,
          activeContacts7d: sql<number>`count(distinct coalesce(${userEvents.contactId}::text, ${userEvents.userId}))::int`,
        })
        .from(userEvents)
        .where(
          and(
            isNotNull(userEvents.streamId),
            gte(userEvents.occurredAt, since7d),
          ),
        )
        .groupBy(userEvents.streamId),
      db
        .select({
          events24h: sql<number>`count(*) filter (where ${userEvents.occurredAt} >= ${since24hIso}::timestamptz)::int`,
          events7d: sql<number>`count(*)::int`,
          activeContacts24h: sql<number>`count(distinct coalesce(${userEvents.contactId}::text, ${userEvents.userId})) filter (where ${userEvents.occurredAt} >= ${since24hIso}::timestamptz)::int`,
          activeContacts7d: sql<number>`count(distinct coalesce(${userEvents.contactId}::text, ${userEvents.userId}))::int`,
        })
        .from(userEvents)
        .where(
          and(
            isNotNull(userEvents.streamId),
            gte(userEvents.occurredAt, since7d),
          ),
        ),
      db
        .select({
          streamId: apiKeys.streamId,
          count: sql<number>`count(*)::int`,
        })
        .from(apiKeys)
        .where(and(isNotNull(apiKeys.streamId), isNull(apiKeys.revokedAt)))
        .groupBy(apiKeys.streamId),
    ]);

  const statsByStream = new Map(
    perStreamStats
      .filter((r): r is typeof r & { streamId: string } => r.streamId !== null)
      .map((r) => [r.streamId, r]),
  );
  const keysByStream = new Map(
    keyCounts
      .filter((r): r is typeof r & { streamId: string } => r.streamId !== null)
      .map((r) => [r.streamId, r.count]),
  );

  const items: StreamOverviewItem[] = streamRows.map((row) => {
    const base = serializeStream(row, now);
    const stat = statsByStream.get(row.id);
    return {
      ...base,
      events24h: stat?.events24h ?? 0,
      events7d: stat?.events7d ?? 0,
      activeContacts24h: stat?.activeContacts24h ?? 0,
      activeContacts7d: stat?.activeContacts7d ?? 0,
      keyCount: keysByStream.get(row.id) ?? 0,
    };
  });

  const totalsRow = portfolioTotals[0];
  return {
    totals: {
      streams: items.length,
      liveStreams: items.filter((s) => s.health === "live").length,
      events24h: totalsRow?.events24h ?? 0,
      events7d: totalsRow?.events7d ?? 0,
      activeContacts24h: totalsRow?.activeContacts24h ?? 0,
      activeContacts7d: totalsRow?.activeContacts7d ?? 0,
    },
    streams: items,
  };
}
