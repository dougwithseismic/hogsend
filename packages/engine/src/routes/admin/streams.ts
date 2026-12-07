import crypto from "node:crypto";
import { apiKeys } from "@hogsend/db";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { AppEnv } from "../../app.js";
import { hashApiKey } from "../../lib/api-key-hash.js";
import { errorSchema } from "../../lib/schemas.js";
import {
  archiveStream,
  createStream,
  getPortfolioOverview,
  getStreamById,
  InvalidStreamOriginError,
  listStreams,
  STREAM_COLOR_RE,
  STREAM_KINDS,
  STREAM_SLUG_RE,
  StreamSlugConflictError,
  serializeStream,
  updateStream,
} from "../../lib/streams.js";
import { evictCachedApiKey } from "../../middleware/api-key.js";

const streamKindSchema = z.enum(STREAM_KINDS);

const streamSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  kind: streamKindSchema,
  origins: z.array(z.string()),
  color: z.string(),
  lastEventAt: z.string().nullable(),
  archivedAt: z.string().nullable(),
  health: z.enum(["live", "quiet", "idle", "waiting"]),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const streamOverviewItemSchema = streamSchema.extend({
  events24h: z.number(),
  events7d: z.number(),
  activeContacts24h: z.number(),
  activeContacts7d: z.number(),
  keyCount: z.number(),
});

const portfolioOverviewSchema = z.object({
  totals: z.object({
    streams: z.number(),
    liveStreams: z.number(),
    events24h: z.number(),
    events7d: z.number(),
    activeContacts24h: z.number(),
    activeContacts7d: z.number(),
  }),
  streams: z.array(streamOverviewItemSchema),
});

const listRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Admin — Streams"],
  summary: "List streams",
  request: {
    query: z.object({
      includeArchived: z.enum(["true", "false"]).optional(),
    }),
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({ streams: z.array(streamSchema) }),
        },
      },
      description: "Connected app/site streams",
    },
  },
});

const overviewRoute = createRoute({
  method: "get",
  path: "/overview",
  tags: ["Admin — Streams"],
  summary: "Portfolio overview across all live streams",
  responses: {
    200: {
      content: {
        "application/json": { schema: portfolioOverviewSchema },
      },
      description: "Portfolio totals and per-stream 24h/7d pulse",
    },
  },
});

const createStreamRoute = createRoute({
  method: "post",
  path: "/",
  tags: ["Admin — Streams"],
  summary: "Create a stream",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            name: z.string().min(1).max(100),
            slug: z
              .string()
              .regex(
                STREAM_SLUG_RE,
                "Slug must be lowercase alphanumeric and hyphens (1–64 chars)",
              ),
            description: z.string().max(500).nullable().optional(),
            kind: streamKindSchema.default("web"),
            origins: z.array(z.string().min(1)).default([]),
            color: z.string().regex(STREAM_COLOR_RE).optional(),
          }),
        },
      },
    },
  },
  responses: {
    201: {
      content: {
        "application/json": { schema: z.object({ stream: streamSchema }) },
      },
      description: "Stream created",
    },
    400: {
      content: { "application/json": { schema: errorSchema } },
      description: "Invalid origin URL",
    },
    409: {
      content: { "application/json": { schema: errorSchema } },
      description: "Slug already in use",
    },
  },
});

const getStreamRoute = createRoute({
  method: "get",
  path: "/{id}",
  tags: ["Admin — Streams"],
  summary: "Get a stream",
  request: {
    params: z.object({ id: z.string().uuid() }),
  },
  responses: {
    200: {
      content: {
        "application/json": { schema: z.object({ stream: streamSchema }) },
      },
      description: "Stream detail",
    },
    404: {
      content: { "application/json": { schema: errorSchema } },
      description: "Stream not found",
    },
  },
});

const updateStreamRoute = createRoute({
  method: "patch",
  path: "/{id}",
  tags: ["Admin — Streams"],
  summary: "Update a stream",
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: {
      content: {
        "application/json": {
          schema: z.object({
            name: z.string().min(1).max(100).optional(),
            slug: z
              .string()
              .regex(
                STREAM_SLUG_RE,
                "Slug must be lowercase alphanumeric and hyphens (1–64 chars)",
              )
              .optional(),
            description: z.string().max(500).nullable().optional(),
            kind: streamKindSchema.optional(),
            origins: z.array(z.string().min(1)).optional(),
            color: z.string().regex(STREAM_COLOR_RE).optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      content: {
        "application/json": { schema: z.object({ stream: streamSchema }) },
      },
      description: "Stream updated",
    },
    400: {
      content: { "application/json": { schema: errorSchema } },
      description: "Invalid origin URL",
    },
    404: {
      content: { "application/json": { schema: errorSchema } },
      description: "Stream not found",
    },
    409: {
      content: { "application/json": { schema: errorSchema } },
      description: "Slug already in use",
    },
  },
});

const archiveStreamRoute = createRoute({
  method: "delete",
  path: "/{id}",
  tags: ["Admin — Streams"],
  summary: "Archive a stream",
  request: {
    params: z.object({ id: z.string().uuid() }),
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({ archived: z.boolean(), stream: streamSchema }),
        },
      },
      description: "Stream archived",
    },
    404: {
      content: { "application/json": { schema: errorSchema } },
      description: "Stream not found",
    },
  },
});

const mintStreamKeyRoute = createRoute({
  method: "post",
  path: "/{id}/key",
  tags: ["Admin — Streams"],
  summary: "Mint a stream-bound API key (publishable or secret)",
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: {
      content: {
        "application/json": {
          schema: z.object({
            name: z.string().min(1).max(100).optional(),
            publishable: z.boolean().default(true),
          }),
        },
      },
    },
  },
  responses: {
    201: {
      content: {
        "application/json": {
          schema: z.object({
            id: z.string(),
            name: z.string(),
            key: z.string(),
            keyPrefix: z.string(),
            streamId: z.string(),
            publishable: z.boolean(),
            allowedOrigins: z.array(z.string()).nullable(),
            createdAt: z.string(),
          }),
        },
      },
      description: "Stream-bound key minted (raw key shown once)",
    },
    400: {
      content: { "application/json": { schema: errorSchema } },
      description:
        "Stream has no allowed origins configured for a publishable key",
    },
    404: {
      content: { "application/json": { schema: errorSchema } },
      description: "Stream not found",
    },
  },
});

// Literal `/overview` MUST register before `/{id}`.
export const streamsRouter = new OpenAPIHono<AppEnv>()
  .openapi(listRoute, async (c) => {
    const { db } = c.get("container");
    const { includeArchived } = c.req.valid("query");
    const items = await listStreams(db, {
      includeArchived: includeArchived === "true",
    });
    return c.json({ streams: items }, 200);
  })
  .openapi(overviewRoute, async (c) => {
    const { db } = c.get("container");
    const overview = await getPortfolioOverview(db);
    return c.json(overview, 200);
  })
  .openapi(createStreamRoute, async (c) => {
    const { db } = c.get("container");
    const body = c.req.valid("json");
    try {
      const stream = await createStream(db, body);
      return c.json({ stream }, 201);
    } catch (err) {
      if (err instanceof InvalidStreamOriginError) {
        return c.json({ error: err.message }, 400);
      }
      if (err instanceof StreamSlugConflictError) {
        return c.json({ error: err.message }, 409);
      }
      throw err;
    }
  })
  .openapi(getStreamRoute, async (c) => {
    const { db } = c.get("container");
    const { id } = c.req.valid("param");
    const row = await getStreamById(db, id);
    if (!row) {
      return c.json({ error: "Stream not found" }, 404);
    }
    return c.json({ stream: serializeStream(row) }, 200);
  })
  .openapi(updateStreamRoute, async (c) => {
    const { db } = c.get("container");
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    try {
      const updated = await updateStream(db, id, body);
      if (!updated) {
        return c.json({ error: "Stream not found" }, 404);
      }
      return c.json({ stream: updated }, 200);
    } catch (err) {
      if (err instanceof InvalidStreamOriginError) {
        return c.json({ error: err.message }, 400);
      }
      if (err instanceof StreamSlugConflictError) {
        return c.json({ error: err.message }, 409);
      }
      throw err;
    }
  })
  .openapi(archiveStreamRoute, async (c) => {
    const { db } = c.get("container");
    const { id } = c.req.valid("param");
    const archived = await archiveStream(db, id);
    if (!archived) {
      return c.json({ error: "Stream not found" }, 404);
    }
    return c.json({ archived: true, stream: archived }, 200);
  })
  .openapi(mintStreamKeyRoute, async (c) => {
    const { db } = c.get("container");
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");

    const stream = await getStreamById(db, id);
    if (!stream || stream.archivedAt) {
      return c.json({ error: "Stream not found" }, 404);
    }

    const origins = stream.origins ?? [];
    if (body.publishable && origins.length === 0) {
      return c.json(
        {
          error:
            "Add at least one allowed origin to this stream before minting a publishable browser key.",
        },
        400,
      );
    }

    const prefix = body.publishable ? "pk_live_" : "hsk_";
    const rawKey = `${prefix}${crypto.randomBytes(32).toString("hex")}`;
    const keyPrefix = rawKey.slice(0, 12);
    const keyHash = hashApiKey(rawKey);
    const scopes = body.publishable ? ["ingest-public"] : ["ingest"];
    const name =
      body.name?.trim() ||
      `${stream.name} (${body.publishable ? "browser" : "server"})`;
    const user = c.get("user");

    const [created] = await db
      .insert(apiKeys)
      .values({
        name,
        keyPrefix,
        keyHash,
        scopes,
        streamId: stream.id,
        allowedOrigins: body.publishable ? origins : null,
        createdBy: user?.id ?? null,
      })
      .returning();

    if (!created) throw new Error("Failed to create stream key");
    evictCachedApiKey(keyHash);

    return c.json(
      {
        id: created.id,
        name: created.name,
        key: rawKey,
        keyPrefix: created.keyPrefix,
        streamId: stream.id,
        publishable: body.publishable,
        allowedOrigins: created.allowedOrigins ?? null,
        createdAt: created.createdAt.toISOString(),
      },
      201,
    );
  });
