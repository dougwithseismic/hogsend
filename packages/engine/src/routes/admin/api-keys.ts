import { apiKeys } from "@hogsend/db";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, count, desc, eq, isNull } from "drizzle-orm";
import type { AppEnv } from "../../app.js";
import { generateApiKey } from "../../lib/api-key-hash.js";
import { errorSchema } from "../../lib/schemas.js";
import { evictCachedApiKey } from "../../middleware/api-key.js";

const apiKeySchema = z.object({
  id: z.string(),
  name: z.string(),
  keyPrefix: z.string(),
  scopes: z.array(z.string()),
  // Per-key browser Origin allowlist for publishable (pk_) keys; null for
  // secret keys.
  allowedOrigins: z.array(z.string()).nullable(),
  // PRD 18 — optional Stream binding (null for global keys).
  streamId: z.string().nullable(),
  createdBy: z.string().nullable(),
  lastUsedAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  createdAt: z.string(),
});

// The authenticated credential's identity, discriminated on how the request
// authenticated. The Bearer path echoes the key requireAdmin already resolved
// (id/name/scopes only — NEVER the key material); the cookie path echoes the
// session user.
const selfApiKeyActorSchema = z.object({
  actor: z.literal("api-key"),
  id: z.string(),
  name: z.string(),
  scopes: z.array(z.string()),
});

const selfSessionActorSchema = z.object({
  actor: z.literal("session"),
  email: z.string(),
});

const selfRoute = createRoute({
  method: "get",
  path: "/self",
  tags: ["Admin — API Keys"],
  summary: "Identify the authenticated credential",
  description:
    "Returns the identity this request authenticated as — the resolved API " +
    "key (id, name, scopes; never the key material) for Bearer auth, or the " +
    "session user's email for cookie auth.",
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.discriminatedUnion("actor", [
            selfApiKeyActorSchema,
            selfSessionActorSchema,
          ]),
        },
      },
      description: "The authenticated credential's identity",
    },
    401: {
      content: { "application/json": { schema: errorSchema } },
      description: "No resolved credential on the request",
    },
  },
});

const listRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Admin — API Keys"],
  summary: "List API keys",
  request: {
    query: z.object({
      limit: z.coerce.number().min(1).max(100).default(50),
      offset: z.coerce.number().min(0).default(0),
      includeRevoked: z.enum(["true", "false"]).default("false"),
    }),
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            keys: z.array(apiKeySchema),
            total: z.number(),
            limit: z.number(),
            offset: z.number(),
          }),
        },
      },
      description: "Paginated API key list",
    },
  },
});

const createKeyRoute = createRoute({
  method: "post",
  path: "/",
  tags: ["Admin — API Keys"],
  summary: "Create a new API key",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z
            .object({
              name: z.string().min(1).max(100),
              scopes: z
                .array(
                  z.enum([
                    "read",
                    "journey-admin",
                    "full-admin",
                    "ingest",
                    "ingest-public",
                    // The account-link data plane (`/v1/accounts`, the reverse
                    // lookup + unlink, import, mint-link). ORTHOGONAL, like
                    // `ingest`: `hasScope` treats an unrecognised required
                    // scope as "explicit grant or full-admin", so this needs no
                    // SCOPE_HIERARCHY edit and no migration (`api_keys.scopes`
                    // is a jsonb string array).
                    "accounts",
                    // The referral data plane (`/v1/referrals` report, tree,
                    // touch, import). ORTHOGONAL for the same reason
                    // `accounts` is; `/v1/referrals/me` is NOT covered by it
                    // (that one is publishable + userToken).
                    "referrals",
                  ]),
                )
                .min(1)
                .default(["read"]),
              expiresAt: z.string().datetime().optional(),
              // Mint a PUBLISHABLE (pk_) browser key: forces scope
              // `["ingest-public"]` and requires a non-empty `allowedOrigins`.
              publishable: z.boolean().optional().default(false),
              allowedOrigins: z.array(z.string().url()).optional(),
            })
            .refine(
              (b) => !b.publishable || (b.allowedOrigins?.length ?? 0) > 0,
              {
                message:
                  "publishable keys require at least one allowedOrigins entry",
                path: ["allowedOrigins"],
              },
            ),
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
            scopes: z.array(z.string()),
            allowedOrigins: z.array(z.string()).nullable(),
            expiresAt: z.string().nullable(),
            createdAt: z.string(),
          }),
        },
      },
      description: "API key created — key is shown only once",
    },
  },
});

const revokeRoute = createRoute({
  method: "delete",
  path: "/{id}",
  tags: ["Admin — API Keys"],
  summary: "Revoke an API key",
  request: {
    params: z.object({ id: z.string().uuid() }),
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({ revoked: z.boolean() }),
        },
      },
      description: "API key revoked",
    },
    404: {
      content: { "application/json": { schema: errorSchema } },
      description: "API key not found",
    },
  },
});

/** How long a rotated-out key keeps working by default: 24 hours. */
const DEFAULT_ROTATION_GRACE_SECONDS = 24 * 60 * 60;
/** The longest grace a rotation accepts: 30 days. */
const MAX_ROTATION_GRACE_SECONDS = 30 * 24 * 60 * 60;

const rotateRoute = createRoute({
  method: "post",
  path: "/{id}/rotate",
  tags: ["Admin — API Keys"],
  summary: "Rotate an API key",
  description:
    "Mints a replacement key with the same name, scopes, key class (secret " +
    "or publishable) and Origin allowlist, and sets the old key to expire " +
    "after a grace period so running deployments can switch over. An earlier " +
    "existing expiry on the old key is kept. The new key is shown only once.",
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: {
      required: false,
      content: {
        "application/json": {
          schema: z.object({
            // Seconds the OLD key keeps working. 0 expires it now.
            gracePeriodSeconds: z
              .number()
              .int()
              .min(0)
              .max(MAX_ROTATION_GRACE_SECONDS)
              .optional(),
            // Expiry for the NEW key. Omitted: no expiry.
            expiresAt: z.string().datetime().optional(),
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
            scopes: z.array(z.string()),
            allowedOrigins: z.array(z.string()).nullable(),
            expiresAt: z.string().nullable(),
            createdAt: z.string(),
            rotatedFrom: z.object({
              id: z.string(),
              // When the old key stops being accepted.
              expiresAt: z.string(),
            }),
          }),
        },
      },
      description: "Replacement key created — key is shown only once",
    },
    404: {
      content: { "application/json": { schema: errorSchema } },
      description: "API key not found or already revoked",
    },
  },
});

function serializeKey(row: typeof apiKeys.$inferSelect) {
  return {
    id: row.id,
    name: row.name,
    keyPrefix: row.keyPrefix,
    scopes: row.scopes as string[],
    allowedOrigins: row.allowedOrigins ?? null,
    streamId: row.streamId ?? null,
    createdBy: row.createdBy,
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export const apiKeysRouter = new OpenAPIHono<AppEnv>()
  // Registered before any param route so a literal "self" can never be
  // captured as an {id}.
  .openapi(selfRoute, (c) => {
    const apiKey = c.get("apiKey");
    if (apiKey) {
      return c.json(
        {
          actor: "api-key" as const,
          id: apiKey.id,
          name: apiKey.name,
          scopes: apiKey.scopes,
        },
        200,
      );
    }

    const sessionUser = c.get("user");
    if (sessionUser) {
      return c.json(
        { actor: "session" as const, email: sessionUser.email },
        200,
      );
    }

    // requireAdmin always resolves one of the two before this handler runs —
    // defensive fallback only.
    return c.json({ error: "Unauthorized" }, 401);
  })
  .openapi(listRoute, async (c) => {
    const { db } = c.get("container");
    const { limit, offset, includeRevoked } = c.req.valid("query");

    const where =
      includeRevoked === "true" ? undefined : isNull(apiKeys.revokedAt);

    const [rows, totalRows] = await Promise.all([
      db
        .select()
        .from(apiKeys)
        .where(where)
        .orderBy(desc(apiKeys.createdAt))
        .limit(limit)
        .offset(offset),
      db.select({ count: count() }).from(apiKeys).where(where),
    ]);

    return c.json(
      {
        keys: rows.map(serializeKey),
        total: totalRows[0]?.count ?? 0,
        limit,
        offset,
      },
      200,
    );
  })
  .openapi(createKeyRoute, async (c) => {
    const { db } = c.get("container");
    const body = c.req.valid("json");
    const actor = c.get("apiKey");

    const { key, prefix, hash } = generateApiKey({
      publishable: body.publishable,
    });

    // A publishable (pk_) key is FORCED to exactly `["ingest-public"]` —
    // regardless of any submitted `scopes` — so it can never carry
    // `ingest`/`full-admin` (non-negotiable: no escalation). Secret keys keep
    // their submitted scopes and a null allowlist (path untouched).
    const scopes = body.publishable ? ["ingest-public"] : body.scopes;

    const [created] = await db
      .insert(apiKeys)
      .values({
        name: body.name,
        keyPrefix: prefix,
        keyHash: hash,
        scopes,
        allowedOrigins: body.publishable ? (body.allowedOrigins ?? null) : null,
        createdBy: actor?.name ?? null,
        expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
      })
      .returning();

    if (!created) throw new Error("Failed to create API key");

    return c.json(
      {
        id: created.id,
        name: created.name,
        key,
        keyPrefix: prefix,
        scopes: created.scopes as string[],
        allowedOrigins: created.allowedOrigins ?? null,
        expiresAt: created.expiresAt?.toISOString() ?? null,
        createdAt: created.createdAt.toISOString(),
      },
      201,
    );
  })
  .openapi(revokeRoute, async (c) => {
    const { db } = c.get("container");
    const { id } = c.req.valid("param");

    const rows = await db
      .select()
      .from(apiKeys)
      .where(and(eq(apiKeys.id, id), isNull(apiKeys.revokedAt)))
      .limit(1);

    if (!rows[0]) {
      return c.json({ error: "API key not found or already revoked" }, 404);
    }

    await db
      .update(apiKeys)
      .set({ revokedAt: new Date(), updatedAt: new Date() })
      .where(eq(apiKeys.id, id));
    // Takes effect at once on this instance; other instances drop their
    // cached entry within its 60s TTL.
    evictCachedApiKey(rows[0].keyHash);

    return c.json({ revoked: true }, 200);
  })
  .openapi(rotateRoute, async (c) => {
    const { db } = c.get("container");
    const { id } = c.req.valid("param");
    // The body is optional: with no JSON body the validator hands back `{}`.
    const body = c.req.valid("json");
    const actor = c.get("apiKey");
    const graceSeconds =
      body.gracePeriodSeconds ?? DEFAULT_ROTATION_GRACE_SECONDS;

    const result = await db.transaction(async (tx) => {
      const [old] = await tx
        .select()
        .from(apiKeys)
        .where(and(eq(apiKeys.id, id), isNull(apiKeys.revokedAt)))
        .limit(1);
      if (!old) return null;

      // The class lives in the token prefix (lib/api-key-hash.ts), so the
      // replacement is minted in the same class. A publishable key keeps
      // exactly `["ingest-public"]` and its Origin allowlist, as on create.
      const publishable = old.keyPrefix.startsWith("pk_");
      const { key, prefix, hash } = generateApiKey({ publishable });

      const now = new Date();
      const graceEnd = new Date(now.getTime() + graceSeconds * 1000);
      // Never EXTEND the old key's life: an earlier expiry already set wins.
      const oldExpiresAt =
        old.expiresAt && old.expiresAt < graceEnd ? old.expiresAt : graceEnd;

      const [created] = await tx
        .insert(apiKeys)
        .values({
          organizationId: old.organizationId,
          streamId: old.streamId,
          name: old.name,
          keyPrefix: prefix,
          keyHash: hash,
          scopes: publishable ? ["ingest-public"] : (old.scopes as string[]),
          allowedOrigins: publishable ? (old.allowedOrigins ?? null) : null,
          createdBy: actor?.name ?? null,
          expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
        })
        .returning();
      if (!created) throw new Error("Failed to create API key");

      await tx
        .update(apiKeys)
        .set({ expiresAt: oldExpiresAt, updatedAt: now })
        .where(eq(apiKeys.id, old.id));

      return { old, created, key, prefix, oldExpiresAt };
    });

    if (!result) {
      return c.json({ error: "API key not found or already revoked" }, 404);
    }

    // The old key's cached entry still carries its previous expiry.
    evictCachedApiKey(result.old.keyHash);

    const { created } = result;
    return c.json(
      {
        id: created.id,
        name: created.name,
        key: result.key,
        keyPrefix: result.prefix,
        scopes: created.scopes as string[],
        allowedOrigins: created.allowedOrigins ?? null,
        expiresAt: created.expiresAt?.toISOString() ?? null,
        createdAt: created.createdAt.toISOString(),
        rotatedFrom: {
          id: result.old.id,
          expiresAt: result.oldExpiresAt.toISOString(),
        },
      },
      201,
    );
  });
