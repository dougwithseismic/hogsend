import { type FlagTargeting, flagTargetingSchema } from "@hogsend/core";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { AppEnv } from "../../app.js";
import { errorSchema } from "../../lib/schemas.js";
import {
  createStudioSegment,
  deleteStudioSegment,
  getStudioSegment,
  listStudioSegmentMembers,
  listStudioSegments,
  SegmentConflictError,
  type StudioSegmentRow,
  updateStudioSegment,
} from "../../lib/studio-segments.js";

/**
 * Admin CRUD + live member evaluation for DB-backed dynamic segments authored
 * in Studio using the shared `ConditionBuilder` (`flagTargetingSchema`).
 */

const segmentIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(
    /^[a-z0-9][a-z0-9-]{0,63}$/,
    "Segment ID must be a lowercase slug (letters, digits, hyphens, starting with alphanumeric)",
  );

const segmentSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  enabled: z.boolean(),
  targeting: flagTargetingSchema,
  archivedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const segmentMemberSchema = z.object({
  contactId: z.string(),
  externalId: z.string().nullable(),
  anonymousId: z.string().nullable(),
  email: z.string().nullable(),
  properties: z.record(z.string(), z.unknown()),
  updatedAt: z.string(),
});

function serializeSegment(row: StudioSegmentRow) {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? null,
    enabled: row.enabled,
    targeting: row.targeting as FlagTargeting,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const listRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Admin — Segments"],
  summary: "List Studio dynamic segments",
  request: {
    query: z.object({
      includeArchived: z.coerce.boolean().optional(),
    }),
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({ segments: z.array(segmentSchema) }),
        },
      },
      description: "Dynamic segments",
    },
  },
});

const createSegmentRoute = createRoute({
  method: "post",
  path: "/",
  tags: ["Admin — Segments"],
  summary: "Create a Studio dynamic segment",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            id: segmentIdSchema,
            name: z.string().min(1).max(200),
            description: z.string().max(1000).nullable().optional(),
            enabled: z.boolean().optional(),
            targeting: flagTargetingSchema,
          }),
        },
      },
    },
  },
  responses: {
    201: {
      content: {
        "application/json": {
          schema: z.object({ segment: segmentSchema }),
        },
      },
      description: "Created segment",
    },
    409: {
      content: { "application/json": { schema: errorSchema } },
      description: "Segment ID already exists",
    },
  },
});

const getSegmentRoute = createRoute({
  method: "get",
  path: "/{id}",
  tags: ["Admin — Segments"],
  summary: "Get one Studio dynamic segment",
  request: {
    params: z.object({ id: z.string() }),
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({ segment: segmentSchema }),
        },
      },
      description: "Dynamic segment",
    },
    404: {
      content: { "application/json": { schema: errorSchema } },
      description: "Segment not found",
    },
  },
});

const updateSegmentRoute = createRoute({
  method: "patch",
  path: "/{id}",
  tags: ["Admin — Segments"],
  summary: "Update a Studio dynamic segment",
  request: {
    params: z.object({ id: z.string() }),
    body: {
      content: {
        "application/json": {
          schema: z.object({
            name: z.string().min(1).max(200).optional(),
            description: z.string().max(1000).nullable().optional(),
            enabled: z.boolean().optional(),
            targeting: flagTargetingSchema.optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({ segment: segmentSchema }),
        },
      },
      description: "Updated segment",
    },
    404: {
      content: { "application/json": { schema: errorSchema } },
      description: "Segment not found",
    },
  },
});

const deleteSegmentRoute = createRoute({
  method: "delete",
  path: "/{id}",
  tags: ["Admin — Segments"],
  summary: "Archive (soft-delete) a Studio dynamic segment",
  request: {
    params: z.object({ id: z.string() }),
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({ deleted: z.boolean(), id: z.string() }),
        },
      },
      description: "Archived segment",
    },
    404: {
      content: { "application/json": { schema: errorSchema } },
      description: "Segment not found",
    },
  },
});

const membersRoute = createRoute({
  method: "get",
  path: "/{id}/members",
  tags: ["Admin — Segments"],
  summary: "Preview contacts currently matching a Studio dynamic segment",
  request: {
    params: z.object({ id: z.string() }),
    query: z.object({
      limit: z.coerce.number().min(1).max(200).default(50),
      offset: z.coerce.number().min(0).default(0),
    }),
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            segmentId: z.string(),
            members: z.array(segmentMemberSchema),
            total: z.number(),
            sampled: z.number(),
            estimatedTotal: z.number(),
            limit: z.number(),
            offset: z.number(),
          }),
        },
      },
      description: "Matching contacts",
    },
    404: {
      content: { "application/json": { schema: errorSchema } },
      description: "Segment not found",
    },
  },
});

export const segmentsRouter = new OpenAPIHono<AppEnv>()
  .openapi(listRoute, async (c) => {
    const { db } = c.get("container");
    const { includeArchived } = c.req.valid("query");
    const rows = await listStudioSegments(db, { includeArchived });
    return c.json({ segments: rows.map(serializeSegment) }, 200);
  })
  .openapi(createSegmentRoute, async (c) => {
    const { db } = c.get("container");
    const body = c.req.valid("json");
    try {
      const row = await createStudioSegment(db, {
        id: body.id,
        name: body.name,
        description: body.description ?? null,
        enabled: body.enabled ?? true,
        targeting: body.targeting,
      });
      return c.json({ segment: serializeSegment(row) }, 201);
    } catch (err) {
      if (err instanceof SegmentConflictError) {
        return c.json({ error: err.message }, 409);
      }
      throw err;
    }
  })
  .openapi(membersRoute, async (c) => {
    const { db } = c.get("container");
    const { id } = c.req.valid("param");
    const { limit, offset } = c.req.valid("query");

    const segment = await getStudioSegment(db, id);
    if (!segment) {
      return c.json({ error: "Segment not found" }, 404);
    }

    const result = await listStudioSegmentMembers(db, segment, {
      limit,
      offset,
    });
    return c.json(result, 200);
  })
  .openapi(getSegmentRoute, async (c) => {
    const { db } = c.get("container");
    const { id } = c.req.valid("param");

    const segment = await getStudioSegment(db, id);
    if (!segment) {
      return c.json({ error: "Segment not found" }, 404);
    }
    return c.json({ segment: serializeSegment(segment) }, 200);
  })
  .openapi(updateSegmentRoute, async (c) => {
    const { db } = c.get("container");
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");

    const updated = await updateStudioSegment(db, id, body);
    if (!updated) {
      return c.json({ error: "Segment not found" }, 404);
    }
    return c.json({ segment: serializeSegment(updated) }, 200);
  })
  .openapi(deleteSegmentRoute, async (c) => {
    const { db } = c.get("container");
    const { id } = c.req.valid("param");

    const deleted = await deleteStudioSegment(db, id);
    if (!deleted) {
      return c.json({ error: "Segment not found" }, 404);
    }
    return c.json({ deleted: true, id: deleted.id }, 200);
  });
