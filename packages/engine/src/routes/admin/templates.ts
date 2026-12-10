import {
  getTemplate,
  getTemplateDefinition,
  getTemplateNames,
  renderToHtml,
  renderToPlainText,
  type TemplateName,
  type TemplateRegistry,
} from "@hogsend/email";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { AppEnv } from "../../app.js";
import { isOperatorAddress } from "../../lib/operator.js";
import { errorSchema } from "../../lib/schemas.js";
import {
  createStudioTemplate,
  deleteStudioTemplate,
  getStudioTemplateByKey,
  interpolateText,
  listStudioTemplates,
  renderStudioTemplate,
  type StudioTemplateRow,
  updateStudioTemplate,
} from "../../lib/studio-templates.js";
import { requireScope } from "../../middleware/api-key.js";

// ---------------------------------------------------------------------------
// Engine-injected preview defaults
//
// At real send time `sendEmail()` (lib/email.ts) always injects `name`,
// `unsubscribeUrl`, `journeyName`, `eventName`, and `body`. We mirror that here
// so previews render the same shape a recipient would actually receive, then
// layer the template's `examples` and any caller-supplied props on top.
// ---------------------------------------------------------------------------

function engineInjectedDefaults(key: string): Record<string, unknown> {
  return {
    name: "there",
    journeyName: key,
    eventName: key,
    body: "This is a preview of the email body.",
    // A no-op preview URL: never a real tracking domain, so previewing never
    // writes tracked_links or otherwise touches the send pipeline.
    unsubscribeUrl: "https://example.com/unsubscribe?preview=1",
  };
}

function decodeProps(raw?: string): Record<string, unknown> {
  if (!raw) return {};
  const json = Buffer.from(raw, "base64").toString("utf8");
  const parsed = JSON.parse(json);
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("props must decode to a JSON object");
  }
  return parsed as Record<string, unknown>;
}

const templateSourceSchema = z.enum(["code", "studio", "override"]);

const templateKeySchema = z
  .string()
  .min(1)
  .max(128)
  .regex(
    /^[a-z0-9][a-z0-9._-]{0,127}$/,
    "Key must start with a lowercase letter or number and contain only lowercase letters, numbers, '.', '_', or '-'",
  );

const templateCatalogEntrySchema = z.object({
  key: z.string(),
  name: z.string(),
  defaultSubject: z.string(),
  preheader: z.string().nullable(),
  category: z.string().nullable(),
  hasPreview: z.boolean(),
  source: templateSourceSchema,
  updatedAt: z.string().nullable(),
});

const templateDetailSchema = z.object({
  id: z.string().nullable(),
  key: z.string(),
  name: z.string(),
  subject: z.string(),
  preheader: z.string().nullable(),
  category: z.string().nullable(),
  bodyHtml: z.string(),
  bodyText: z.string().nullable(),
  exampleProps: z.record(z.string(), z.unknown()),
  source: templateSourceSchema,
  hasCodeDefault: z.boolean(),
  createdAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
});

const createTemplateBodySchema = z.object({
  key: templateKeySchema,
  name: z.string().min(1).max(200),
  subject: z.string().min(1).max(500),
  preheader: z.string().max(500).nullable().optional(),
  category: z.string().max(100).nullable().optional(),
  bodyHtml: z.string().min(1),
  bodyText: z.string().nullable().optional(),
  exampleProps: z.record(z.string(), z.unknown()).optional(),
});

const updateTemplateBodySchema = z.object({
  name: z.string().min(1).max(200).optional(),
  subject: z.string().min(1).max(500).optional(),
  preheader: z.string().max(500).nullable().optional(),
  category: z.string().max(100).nullable().optional(),
  bodyHtml: z.string().min(1).optional(),
  bodyText: z.string().nullable().optional(),
  exampleProps: z.record(z.string(), z.unknown()).optional(),
});

function serializeDbTemplate(row: StudioTemplateRow, hasCodeDefault: boolean) {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    subject: row.subject,
    preheader: row.preheader ?? null,
    category: row.category ?? null,
    bodyHtml: row.bodyHtml,
    bodyText: row.bodyText ?? null,
    exampleProps: (row.exampleProps ?? {}) as Record<string, unknown>,
    source: (hasCodeDefault ? "override" : "studio") as
      | "override"
      | "studio"
      | "code",
    hasCodeDefault,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function isUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = (err as { code?: unknown }).code;
  if (code === "23505") return true;
  const cause = (err as { cause?: unknown }).cause;
  return cause !== undefined && isUniqueViolation(cause);
}

// ---------------------------------------------------------------------------
// GET /templates — catalog of code + Studio templates
// ---------------------------------------------------------------------------

const catalogRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Admin — Templates"],
  summary: "List all registered code and Studio email templates",
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            templates: z.array(templateCatalogEntrySchema),
          }),
        },
      },
      description: "Template catalog",
    },
  },
});

// ---------------------------------------------------------------------------
// POST /templates — create a Studio template (or override a code template)
// ---------------------------------------------------------------------------

const createRouteDef = createRoute({
  method: "post",
  path: "/",
  tags: ["Admin — Templates"],
  summary: "Create a Studio email template or override a code template by key",
  request: {
    body: {
      content: {
        "application/json": {
          schema: createTemplateBodySchema,
        },
      },
    },
  },
  responses: {
    201: {
      content: {
        "application/json": {
          schema: z.object({ template: templateDetailSchema }),
        },
      },
      description: "Created Studio template",
    },
    409: {
      content: { "application/json": { schema: errorSchema } },
      description: "A live Studio template with this key already exists",
    },
  },
});

// ---------------------------------------------------------------------------
// GET /templates/{key} — get editable template detail
// ---------------------------------------------------------------------------

const getDetailRoute = createRoute({
  method: "get",
  path: "/{key}",
  tags: ["Admin — Templates"],
  summary: "Get editable detail for a code or Studio email template",
  request: {
    params: z.object({ key: z.string() }),
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({ template: templateDetailSchema }),
        },
      },
      description: "Template detail",
    },
    404: {
      content: { "application/json": { schema: errorSchema } },
      description: "Template not found",
    },
    500: {
      content: { "application/json": { schema: errorSchema } },
      description: "Failed to render code template default",
    },
  },
});

// ---------------------------------------------------------------------------
// PATCH /templates/{key} — update an existing Studio template / override
// ---------------------------------------------------------------------------

const updateRouteDef = createRoute({
  method: "patch",
  path: "/{key}",
  tags: ["Admin — Templates"],
  summary: "Update an existing Studio email template or override",
  request: {
    params: z.object({ key: z.string() }),
    body: {
      content: {
        "application/json": {
          schema: updateTemplateBodySchema,
        },
      },
    },
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({ template: templateDetailSchema }),
        },
      },
      description: "Updated Studio template",
    },
    404: {
      content: { "application/json": { schema: errorSchema } },
      description: "Studio template not found",
    },
  },
});

// ---------------------------------------------------------------------------
// DELETE /templates/{key} — delete Studio template or revert override to code
// ---------------------------------------------------------------------------

const deleteRouteDef = createRoute({
  method: "delete",
  path: "/{key}",
  tags: ["Admin — Templates"],
  summary: "Delete a Studio template or revert an override back to code",
  request: {
    params: z.object({ key: z.string() }),
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            deleted: z.boolean(),
            revertedToCode: z.boolean(),
            key: z.string(),
          }),
        },
      },
      description: "Template deleted or reverted to code",
    },
    404: {
      content: { "application/json": { schema: errorSchema } },
      description: "Studio template not found",
    },
  },
});

// ---------------------------------------------------------------------------
// GET /templates/{key}/preview — render one template
// ---------------------------------------------------------------------------

const previewRoute = createRoute({
  method: "get",
  path: "/{key}/preview",
  tags: ["Admin — Templates"],
  summary: "Render a template preview (HTML + plain text)",
  request: {
    params: z.object({ key: z.string() }),
    query: z.object({
      props: z.string().optional(),
      format: z.enum(["html", "text"]).optional(),
    }),
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            key: z.string(),
            subject: z.string(),
            category: z.string().nullable(),
            preview: z.string().nullable(),
            html: z.string(),
            text: z.string(),
            source: templateSourceSchema,
          }),
        },
        "text/html": { schema: z.string() },
        "text/plain": { schema: z.string() },
      },
      description: "Rendered preview",
    },
    400: {
      content: { "application/json": { schema: errorSchema } },
      description: "Invalid props payload",
    },
    404: {
      content: { "application/json": { schema: errorSchema } },
      description: "Template not found",
    },
    500: {
      content: { "application/json": { schema: errorSchema } },
      description: "Template failed to render",
    },
  },
});

// ---------------------------------------------------------------------------
// POST /templates/{key}/send-test — send one real email
// ---------------------------------------------------------------------------

const sendTestRoute = createRoute({
  method: "post",
  path: "/{key}/send-test",
  tags: ["Admin — Templates"],
  summary: "Send a single test email of a template",
  middleware: [requireScope("full-admin")] as const,
  request: {
    params: z.object({ key: z.string() }),
    body: {
      content: {
        "application/json": {
          schema: z.object({
            to: z.string().email(),
            props: z.record(z.string(), z.unknown()).optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            status: z.string(),
            emailSendId: z.string().optional(),
          }),
        },
      },
      description: "Test email dispatched",
    },
    403: {
      content: { "application/json": { schema: errorSchema } },
      description: "Recipient is not a verified operator/team address",
    },
    404: {
      content: { "application/json": { schema: errorSchema } },
      description: "Template not found",
    },
    500: {
      content: { "application/json": { schema: errorSchema } },
      description: "Test send failed",
    },
  },
});

function templateExists(registry: TemplateRegistry, key: string): boolean {
  return getTemplateNames(registry).includes(key as TemplateName);
}

export const templatesRouter = new OpenAPIHono<AppEnv>()
  .openapi(catalogRoute, async (c) => {
    const { templates, db } = c.get("container");
    const dbRows = await listStudioTemplates(db);
    const dbByKey = new Map<string, StudioTemplateRow>();
    for (const row of dbRows) {
      dbByKey.set(row.key, row);
    }

    const codeNames = getTemplateNames(templates) as string[];
    const seen = new Set<string>();

    const catalog: Array<z.infer<typeof templateCatalogEntrySchema>> =
      codeNames.map((key) => {
        seen.add(key);
        const override = dbByKey.get(key);
        if (override) {
          return {
            key,
            name: override.name,
            defaultSubject: override.subject,
            preheader: override.preheader ?? null,
            category: override.category ?? null,
            hasPreview: true,
            source: "override" as const,
            updatedAt: override.updatedAt.toISOString(),
          };
        }
        const def = getTemplateDefinition({
          key: key as TemplateName,
          registry: templates,
        });
        return {
          key,
          name: key,
          defaultSubject: def.defaultSubject,
          preheader: null,
          category: def.category ?? null,
          hasPreview: typeof def.preview === "function",
          source: "code" as const,
          updatedAt: null,
        };
      });

    for (const row of dbRows) {
      if (seen.has(row.key)) continue;
      catalog.push({
        key: row.key,
        name: row.name,
        defaultSubject: row.subject,
        preheader: row.preheader ?? null,
        category: row.category ?? null,
        hasPreview: true,
        source: "studio" as const,
        updatedAt: row.updatedAt.toISOString(),
      });
    }

    return c.json({ templates: catalog }, 200);
  })
  .openapi(createRouteDef, async (c) => {
    const { db, templates } = c.get("container");
    const body = c.req.valid("json");

    const existing = await getStudioTemplateByKey(db, body.key);
    if (existing) {
      return c.json(
        { error: `A Studio template with key "${body.key}" already exists` },
        409,
      );
    }

    try {
      const row = await createStudioTemplate(db, {
        key: body.key,
        name: body.name,
        subject: body.subject,
        preheader: body.preheader ?? null,
        category: body.category ?? null,
        bodyHtml: body.bodyHtml,
        bodyText: body.bodyText ?? null,
        exampleProps: body.exampleProps ?? {},
      });
      const hasCodeDefault = templateExists(templates, row.key);
      return c.json(
        { template: serializeDbTemplate(row, hasCodeDefault) },
        201,
      );
    } catch (err) {
      if (isUniqueViolation(err)) {
        return c.json(
          { error: `A Studio template with key "${body.key}" already exists` },
          409,
        );
      }
      throw err;
    }
  })
  .openapi(previewRoute, async (c) => {
    const { templates, db } = c.get("container");
    const { key } = c.req.valid("param");
    const { props: encodedProps, format } = c.req.valid("query");

    const dbRow = await getStudioTemplateByKey(db, key);
    const hasCode = templateExists(templates, key);

    if (!dbRow && !hasCode) {
      return c.json({ error: "Template not found" }, 404);
    }

    let decoded: Record<string, unknown>;
    try {
      decoded = decodeProps(encodedProps);
    } catch {
      return c.json(
        { error: "Invalid props: expected base64 JSON object" },
        400,
      );
    }

    if (dbRow) {
      const props: Record<string, unknown> = {
        ...engineInjectedDefaults(key),
        ...((dbRow.exampleProps ?? {}) as Record<string, unknown>),
        ...decoded,
      };
      const rendered = renderStudioTemplate(dbRow, props);

      if (format === "html") {
        return c.body(rendered.html, 200, {
          "Content-Type": "text/html; charset=utf-8",
        });
      }
      if (format === "text") {
        return c.body(rendered.text, 200, {
          "Content-Type": "text/plain; charset=utf-8",
        });
      }

      return c.json(
        {
          key,
          subject: rendered.subject,
          category: rendered.category ?? null,
          preview: rendered.preheader,
          html: rendered.html,
          text: rendered.text,
          source: (hasCode ? "override" : "studio") as "override" | "studio",
        },
        200,
      );
    }

    const definition = getTemplateDefinition({
      key: key as TemplateName,
      registry: templates,
    });

    // Engine defaults < template examples < caller-supplied props.
    const props = {
      ...engineInjectedDefaults(key),
      ...(definition.examples ?? {}),
      ...decoded,
    } as never;

    try {
      const { element, subject, category } = getTemplate({
        key: key as TemplateName,
        props,
        registry: templates,
      });

      if (format === "html") {
        const html = await renderToHtml(element);
        return c.body(html, 200, {
          "Content-Type": "text/html; charset=utf-8",
        });
      }
      if (format === "text") {
        const text = await renderToPlainText(element);
        return c.body(text, 200, {
          "Content-Type": "text/plain; charset=utf-8",
        });
      }

      const [html, text] = await Promise.all([
        renderToHtml(element),
        renderToPlainText(element),
      ]);
      const preview = definition.preview?.(props) ?? null;

      return c.json(
        {
          key,
          subject,
          category: category ?? null,
          preview,
          html,
          text,
          source: "code" as const,
        },
        200,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "Render failed";
      return c.json({ error: `Failed to render template: ${message}` }, 500);
    }
  })
  .openapi(sendTestRoute, async (c) => {
    const { emailService, templates, db, env, logger } = c.get("container");
    const { key } = c.req.valid("param");
    const { to, props: bodyProps } = c.req.valid("json");

    const dbRow = await getStudioTemplateByKey(db, key);
    const hasCode = templateExists(templates, key);

    if (!dbRow && !hasCode) {
      return c.json({ error: "Template not found" }, 404);
    }

    // Restrict test sends to a verified operator/team address. This route is
    // full-admin-key-only (its `requireScope`), which is exactly how the MCP
    // server / an external agent authenticates — and the send below skips
    // preference checks. Bounding the recipient to the admin team removes the
    // "reach an unintended recipient" capability from a prompt-injected agent.
    if (!(await isOperatorAddress({ db, env, email: to }))) {
      return c.json(
        {
          error:
            "Test sends are restricted to your team's verified addresses (an admin user, HOGSEND_TEST_EMAIL, or STUDIO_ADMIN_EMAIL).",
        },
        403,
      );
    }

    const apiKey = c.get("apiKey");
    logger.info("[templates] test send", {
      template: key,
      to,
      actor: apiKey?.id ?? "session",
      source: dbRow ? (hasCode ? "override" : "studio") : "code",
    });

    let props: Record<string, unknown>;
    let subject: string;
    let category: string;

    if (dbRow) {
      props = {
        ...engineInjectedDefaults(key),
        ...((dbRow.exampleProps ?? {}) as Record<string, unknown>),
        ...(bodyProps ?? {}),
      };
      subject = interpolateText(dbRow.subject, props);
      category = dbRow.category ?? "transactional";
    } else {
      const definition = getTemplateDefinition({
        key: key as TemplateName,
        registry: templates,
      });
      props = {
        ...engineInjectedDefaults(key),
        ...(definition.examples ?? {}),
        ...(bodyProps ?? {}),
      };
      subject = definition.defaultSubject;
      category = definition.category ?? "transactional";
    }

    try {
      const result = await emailService.send({
        template: key as TemplateName,
        props: props as never,
        to,
        subject,
        category,
        skipPreferenceCheck: true,
      });

      return c.json(
        { status: result.status, emailSendId: result.emailSendId },
        200,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "Send failed";
      return c.json({ error: `Test send failed: ${message}` }, 500);
    }
  })
  .openapi(getDetailRoute, async (c) => {
    const { db, templates } = c.get("container");
    const { key } = c.req.valid("param");

    const dbRow = await getStudioTemplateByKey(db, key);
    const hasCode = templateExists(templates, key);

    if (dbRow) {
      return c.json({ template: serializeDbTemplate(dbRow, hasCode) }, 200);
    }

    if (!hasCode) {
      return c.json({ error: "Template not found" }, 404);
    }

    const definition = getTemplateDefinition({
      key: key as TemplateName,
      registry: templates,
    });
    const exampleProps = (definition.examples ?? {}) as Record<string, unknown>;
    const props = {
      ...engineInjectedDefaults(key),
      ...exampleProps,
    } as never;

    try {
      const { element, subject, category } = getTemplate({
        key: key as TemplateName,
        props,
        registry: templates,
      });
      const [bodyHtml, bodyText] = await Promise.all([
        renderToHtml(element),
        renderToPlainText(element),
      ]);
      const preheader = definition.preview?.(props) ?? null;

      return c.json(
        {
          template: {
            id: null,
            key,
            name: key,
            subject,
            preheader,
            category: category ?? null,
            bodyHtml,
            bodyText,
            exampleProps,
            source: "code" as const,
            hasCodeDefault: true,
            createdAt: null,
            updatedAt: null,
          },
        },
        200,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "Render failed";
      return c.json({ error: `Failed to render template: ${message}` }, 500);
    }
  })
  .openapi(updateRouteDef, async (c) => {
    const { db, templates } = c.get("container");
    const { key } = c.req.valid("param");
    const body = c.req.valid("json");

    const updated = await updateStudioTemplate(db, key, body);
    if (!updated) {
      return c.json({ error: "Studio template not found" }, 404);
    }

    const hasCode = templateExists(templates, key);
    return c.json({ template: serializeDbTemplate(updated, hasCode) }, 200);
  })
  .openapi(deleteRouteDef, async (c) => {
    const { db, templates } = c.get("container");
    const { key } = c.req.valid("param");

    const deleted = await deleteStudioTemplate(db, key);
    if (!deleted) {
      return c.json({ error: "Studio template not found" }, 404);
    }

    return c.json(
      {
        deleted: true,
        revertedToCode: templateExists(templates, key),
        key,
      },
      200,
    );
  });
