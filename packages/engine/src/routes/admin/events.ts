import { bySubject } from "@hogsend/core";
import { contacts, userEvents } from "@hogsend/db";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  and,
  count,
  desc,
  eq,
  gte,
  isNotNull,
  isNull,
  lte,
  max,
  min,
} from "drizzle-orm";
import type { AppEnv } from "../../app.js";
import { lookupContactIdByKey } from "../../lib/contacts.js";
import {
  eventNameEntrySchema,
  listEventNameVocabulary,
} from "../../lib/event-names.js";
import { ingestEvent } from "../../lib/ingestion.js";
import { getStreamBadgeMap, type StreamBadge } from "../../lib/streams.js";

const streamBadgeSchema = z
  .object({
    id: z.string(),
    slug: z.string(),
    name: z.string(),
    color: z.string(),
  })
  .nullable();

const eventSchema = z.object({
  id: z.string(),
  userId: z.string(),
  event: z.string(),
  properties: z.record(z.string(), z.unknown()).nullable(),
  occurredAt: z.string(),
  // Where the event entered the pipeline ("posthog", "api", "studio", …).
  source: z.string().nullable(),
  // PRD 18 — owning Stream id + hydrated badge metadata.
  streamId: z.string().nullable(),
  stream: streamBadgeSchema,
  // Resolved from the event's owning contact (`user_events.contact_id`) when
  // that contact is still live — shows WHO an event is from.
  userEmail: z.string().nullable(),
  contactId: z.string().nullable(),
});

const errorSchema = z.object({ error: z.string() });

/** A `userEvents` row joined to its (optional) live contact. */
type JoinedEvent = {
  event: typeof userEvents.$inferSelect;
  contact: { id: string; email: string | null } | null;
};

function serializeEvent(row: JoinedEvent, streamMap: Map<string, StreamBadge>) {
  const e = row.event;
  const streamId = e.streamId ?? null;
  return {
    id: e.id,
    userId: e.userId,
    event: e.event,
    properties: (e.properties ?? null) as Record<string, unknown> | null,
    occurredAt: e.occurredAt.toISOString(),
    source: e.source ?? null,
    streamId,
    stream: streamId ? (streamMap.get(streamId) ?? null) : null,
    userEmail: row.contact?.email ?? null,
    contactId: row.contact?.id ?? null,
  };
}

/**
 * The event's owning contact, named directly by the `contact_id` FK.
 *
 * This replaces a LATERAL that re-derived the owner by matching
 * `user_events.user_id` against all three key columns (external_id,
 * anonymous_id, id::text) under a priority `case`, because the three
 * namespaces are not guaranteed disjoint and a bare OR-join fanned one event
 * into a display row per matching contact. The FK carries the answer, so the
 * three-way guess is gone. `deleted_at IS NULL` stays inside the join
 * condition: a soft-deleted owner must yield NO contact rather than a
 * tombstone.
 */
const liveContactJoin = and(
  eq(contacts.id, userEvents.contactId),
  isNull(contacts.deletedAt),
);

const listRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Admin — Events"],
  summary: "List events",
  request: {
    query: z.object({
      limit: z.coerce.number().min(1).max(100).default(50),
      offset: z.coerce.number().min(0).default(0),
      userId: z.string().optional(),
      event: z.string().optional(),
      source: z.string().optional(),
      streamId: z.string().uuid().optional(),
      from: z.string().datetime().optional(),
      to: z.string().datetime().optional(),
    }),
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            events: z.array(eventSchema),
            total: z.number(),
            limit: z.number(),
            offset: z.number(),
          }),
        },
      },
      description: "Paginated event list",
    },
  },
});

const getRoute = createRoute({
  method: "get",
  path: "/{id}",
  tags: ["Admin — Events"],
  summary: "Get event detail",
  request: {
    params: z.object({ id: z.string().uuid() }),
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({ event: eventSchema }),
        },
      },
      description: "Event detail",
    },
    404: {
      content: { "application/json": { schema: errorSchema } },
      description: "Event not found",
    },
  },
});

const namesRoute = createRoute({
  method: "get",
  path: "/names",
  tags: ["Admin — Events"],
  summary: "List event names (observed + declared)",
  description:
    "Best-effort event-name vocabulary for authoring triggers, waits, and " +
    "exitOn rules. Event names are an OPEN vocabulary (no closed registry " +
    "exists anywhere in the engine), so this merges: events actually " +
    "observed in the event store (with occurrence counts, most recently " +
    "seen first) and events referenced as code-journey or blueprint " +
    "triggers. Any other event name is also valid — it just hasn't been " +
    "seen yet.",
  request: {
    query: z.object({
      // Case-insensitive substring filter on the event name.
      search: z.string().min(1).optional(),
      limit: z.coerce.number().int().min(1).max(200).default(100),
    }),
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            note: z.string(),
            events: z.array(eventNameEntrySchema),
          }),
        },
      },
      description: "Merged observed + declared event-name vocabulary",
    },
  },
});

/**
 * One-line explanations for the engine-stamped ingest origins, so the Studio
 * source picker can say what a source IS rather than just echo its slug.
 * Anything not listed here and not a registered connector is "observed" —
 * sources are an open vocabulary exactly like event names.
 */
const BUILTIN_SOURCES: Record<string, string> = {
  api: "Server-side ingest — the secret-key /v1/events endpoint and SDKs.",
  inapp: "Browser SDK ingest (publishable key).",
  studio: "Fired from the Studio (debug drawer, admin tools).",
  journey: "Emitted by a journey via ctx.trigger().",
  connector: "Inbound connector engagement (Discord, Telegram, …).",
  tracking: "First-party email tracking — opens, clicks, semantic actions.",
  bucket: "Bucket entry/exit transitions.",
  import: "Contact import jobs.",
  sms: "SMS pipeline — delivery status, link clicks, inbound messages.",
};

const sourceEntrySchema = z.object({
  name: z.string(),
  occurrences: z.number(),
  firstSeenAt: z.string().nullable(),
  lastSeenAt: z.string().nullable(),
  // "connector" = a registered inbound connector (label = its display name),
  // "builtin" = an engine-stamped origin (label = what it means),
  // "observed" = seen in the event store but not otherwise known.
  kind: z.enum(["connector", "builtin", "observed"]),
  label: z.string().nullable(),
});

const sourcesRoute = createRoute({
  method: "get",
  path: "/sources",
  tags: ["Admin — Events"],
  summary: "List event sources (observed + registered)",
  description:
    "Best-effort source vocabulary for the events filter. Merges sources " +
    "actually observed on stored events (with occurrence counts and " +
    "first/last seen) with registered inbound connectors that haven't " +
    "fired yet (zero-backfilled). Sources are an open vocabulary — any " +
    "other value is also valid.",
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({ sources: z.array(sourceEntrySchema) }),
        },
      },
      description: "Merged observed + registered source vocabulary",
    },
  },
});

const exitSchema = z.object({
  journeyId: z.string(),
  stateId: z.string(),
  exited: z.boolean(),
});

const ingestRoute = createRoute({
  method: "post",
  path: "/",
  tags: ["Admin — Events"],
  summary: "Ingest a test event",
  description:
    "Session-authed ingest for the Studio Debug panel. Runs an event " +
    "through the full ingest pipeline (stores it, routes it to journeys, " +
    "evaluates exits). Inherits requireAdmin session auth from the admin " +
    "mount — does NOT accept an hsk_ API key.",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            event: z.string().min(1),
            userId: z.string().optional(),
            userEmail: z.string().optional(),
            properties: z.record(z.string(), z.unknown()).optional(),
            streamId: z.string().uuid().optional(),
          }),
        },
      },
    },
  },
  responses: {
    202: {
      content: {
        "application/json": {
          schema: z.object({
            stored: z.boolean(),
            exits: z.array(exitSchema),
          }),
        },
      },
      description: "Event accepted and ingested",
    },
  },
});

export const eventsRouter = new OpenAPIHono<AppEnv>()
  .openapi(ingestRoute, async (c) => {
    const { db, registry, hatchet, logger } = c.get("container");
    const { event, userId, userEmail, properties, streamId } =
      c.req.valid("json");

    const result = await ingestEvent({
      db,
      registry,
      hatchet,
      logger,
      event: {
        event,
        userId,
        userEmail,
        eventProperties: properties ?? {},
        // The Studio Debug panel ("Fire event").
        source: "studio",
        streamId: streamId ?? null,
      },
    });

    return c.json(result, 202);
  })
  .openapi(listRoute, async (c) => {
    const { db } = c.get("container");
    const { limit, offset, userId, event, source, streamId, from, to } =
      c.req.valid("query");

    const conditions = [];
    // The `userId` filter is a text key an operator typed (or clicked through
    // from a contact row). Resolve it to the owning contact first so the
    // filter returns that person's WHOLE history — including events stamped
    // under a key they have since moved off (anon → external). On a key no
    // contact owns, `bySubject` falls back to the literal string match, which
    // is the pre-flip behaviour.
    if (userId) {
      const contactId = await lookupContactIdByKey(db, userId);
      conditions.push(bySubject(userEvents, { contactId, userKey: userId }));
    }
    if (event) conditions.push(eq(userEvents.event, event));
    if (source) conditions.push(eq(userEvents.source, source));
    if (streamId) conditions.push(eq(userEvents.streamId, streamId));
    if (from) conditions.push(gte(userEvents.occurredAt, new Date(from)));
    if (to) conditions.push(lte(userEvents.occurredAt, new Date(to)));

    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [rows, totalRows] = await Promise.all([
      db
        .select({
          event: userEvents,
          contact: { id: contacts.id, email: contacts.email },
        })
        .from(userEvents)
        .leftJoin(contacts, liveContactJoin)
        .where(where)
        .orderBy(desc(userEvents.occurredAt))
        .limit(limit)
        .offset(offset),
      db.select({ count: count() }).from(userEvents).where(where),
    ]);

    const streamMap = await getStreamBadgeMap(
      db,
      rows.map((r) => r.event.streamId),
    );

    return c.json(
      {
        events: rows.map((r) => serializeEvent(r, streamMap)),
        total: totalRows[0]?.count ?? 0,
        limit,
        offset,
      },
      200,
    );
  })
  // Registered before getRoute so the literal "names" is never captured as
  // an {id}. Delegates to the shared vocabulary helper (lib/event-names.ts)
  // — the same implementation the blueprint tools' `list_events` serves, so
  // the HTTP surface and the in-process tool can never drift.
  .openapi(namesRoute, async (c) => {
    const { db, registry } = c.get("container");
    const { search, limit } = c.req.valid("query");

    const { note, events } = await listEventNameVocabulary({
      db,
      registry,
      search,
      limit,
    });
    return c.json({ note, events }, 200);
  })
  // Registered before getRoute so the literal "sources" is never captured as
  // an {id}. One grouped scan over the indexed source column (sources number
  // in the dozens at most), then registered-connector + builtin labeling.
  .openapi(sourcesRoute, async (c) => {
    const container = c.get("container");
    const { db } = container;

    const observed = await db
      .select({
        name: userEvents.source,
        occurrences: count(),
        firstSeenAt: min(userEvents.occurredAt),
        lastSeenAt: max(userEvents.occurredAt),
      })
      .from(userEvents)
      .where(isNotNull(userEvents.source))
      .groupBy(userEvents.source)
      .orderBy(desc(count()));

    const connectors = new Map(
      container.connectorRegistry
        .getAll()
        .map((conn) => [conn.meta.id, conn.meta.name ?? conn.meta.id]),
    );

    const entries = observed
      .filter((row) => row.name !== null)
      .map((row) => {
        const name = row.name as string;
        const connectorLabel = connectors.get(name);
        return {
          name,
          occurrences: row.occurrences,
          firstSeenAt: row.firstSeenAt?.toISOString() ?? null,
          lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
          kind: connectorLabel
            ? ("connector" as const)
            : BUILTIN_SOURCES[name]
              ? ("builtin" as const)
              : ("observed" as const),
          label: connectorLabel ?? BUILTIN_SOURCES[name] ?? null,
        };
      });

    // Zero-backfill registered connectors that haven't fired yet, so a
    // freshly-wired source is pickable before its first event arrives.
    const seen = new Set(entries.map((e) => e.name));
    for (const [id, label] of connectors) {
      if (seen.has(id)) continue;
      entries.push({
        name: id,
        occurrences: 0,
        firstSeenAt: null,
        lastSeenAt: null,
        kind: "connector" as const,
        label,
      });
    }

    return c.json({ sources: entries }, 200);
  })
  .openapi(getRoute, async (c) => {
    const { db } = c.get("container");
    const { id } = c.req.valid("param");

    const rows = await db
      .select({
        event: userEvents,
        contact: { id: contacts.id, email: contacts.email },
      })
      .from(userEvents)
      .leftJoin(contacts, liveContactJoin)
      .where(eq(userEvents.id, id))
      .limit(1);

    const row = rows[0];
    if (!row) {
      return c.json({ error: "Event not found" }, 404);
    }

    const streamMap = await getStreamBadgeMap(db, [row.event.streamId]);

    return c.json({ event: serializeEvent(row, streamMap) }, 200);
  });
