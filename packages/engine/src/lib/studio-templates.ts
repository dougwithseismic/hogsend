import type { Database } from "@hogsend/db";
import { emailTemplates } from "@hogsend/db";
import {
  getTemplate,
  renderToHtml,
  renderToPlainText,
  type TemplateName,
  type TemplateRegistry,
} from "@hogsend/email";
import { and, desc, eq, isNull } from "drizzle-orm";

type CodeTemplateElement = ReturnType<typeof getTemplate>["element"];

export type StudioTemplateRow = typeof emailTemplates.$inferSelect;

export interface CreateStudioTemplateInput {
  key: string;
  name: string;
  subject: string;
  preheader?: string | null;
  category?: string | null;
  bodyHtml: string;
  bodyText?: string | null;
  exampleProps?: Record<string, unknown>;
  organizationId?: string | null;
}

export interface UpdateStudioTemplateInput {
  name?: string;
  subject?: string;
  preheader?: string | null;
  category?: string | null;
  bodyHtml?: string;
  bodyText?: string | null;
  exampleProps?: Record<string, unknown>;
}

export type ResolvedEmailTemplate =
  | {
      source: "studio";
      subject: string;
      category: string | undefined;
      preheader: string | null;
      html: string;
      text: string;
      renderHtml: () => Promise<string>;
      renderText: () => Promise<string>;
    }
  | {
      source: "code";
      subject: string;
      category: string | undefined;
      preheader: string | null;
      element: CodeTemplateElement;
      renderHtml: () => Promise<string>;
      renderText: () => Promise<string>;
    };

// ---------------------------------------------------------------------------
// Safe {{variable}} interpolation + HTML-to-text fallback
// ---------------------------------------------------------------------------

const FORBIDDEN_SEGMENTS = new Set(["__proto__", "constructor", "prototype"]);

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function lookupPath(
  props: Record<string, unknown>,
  path: string,
): string | undefined {
  const segments = path.split(".");
  let current: unknown = props;
  for (const segment of segments) {
    if (
      FORBIDDEN_SEGMENTS.has(segment) ||
      current === null ||
      current === undefined ||
      typeof current !== "object"
    ) {
      return undefined;
    }
    if (!Object.hasOwn(current, segment)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[segment];
  }
  if (current === null || current === undefined) return undefined;
  if (typeof current === "string") return current;
  if (typeof current === "number" || typeof current === "boolean") {
    return String(current);
  }
  try {
    return JSON.stringify(current);
  } catch {
    return "";
  }
}

const TEMPLATE_TOKEN_RE =
  /\{\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}\}|\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;

/**
 * Interpolate `{{var}}` (HTML-escaped) and `{{{rawVar}}}` (unescaped) in a
 * single pass so interpolated values are never re-parsed. Unknown variables
 * resolve to the empty string.
 */
export function interpolateHtml(
  template: string,
  props: Record<string, unknown>,
): string {
  return template.replace(
    TEMPLATE_TOKEN_RE,
    (_match, rawKey?: string, escapedKey?: string) => {
      const path = rawKey ?? escapedKey;
      if (!path) return "";
      const val = lookupPath(props, path);
      if (val === undefined) return "";
      return rawKey ? val : escapeHtml(val);
    },
  );
}

/**
 * Interpolate `{{var}}` / `{{{var}}}` for plain-text surfaces (subject,
 * preheader, text body) without HTML entity escaping.
 */
export function interpolateText(
  template: string,
  props: Record<string, unknown>,
): string {
  return template.replace(
    TEMPLATE_TOKEN_RE,
    (_match, rawKey?: string, escapedKey?: string) => {
      const path = rawKey ?? escapedKey;
      if (!path) return "";
      return lookupPath(props, path) ?? "";
    },
  );
}

/**
 * Derive a readable plain-text body from HTML when `bodyText` is omitted.
 */
export function htmlToPlainText(html: string): string {
  return html
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|tr|blockquote|section|article)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function renderStudioTemplate(
  row: Pick<
    StudioTemplateRow,
    "subject" | "preheader" | "category" | "bodyHtml" | "bodyText"
  >,
  props: Record<string, unknown>,
): {
  subject: string;
  preheader: string | null;
  category: string | undefined;
  html: string;
  text: string;
} {
  const subject = interpolateText(row.subject, props);
  const preheader = row.preheader
    ? interpolateText(row.preheader, props)
    : null;
  const html = interpolateHtml(row.bodyHtml, props);
  const text =
    row.bodyText && row.bodyText.trim().length > 0
      ? interpolateText(row.bodyText, props)
      : htmlToPlainText(html);

  return {
    subject,
    preheader,
    category: row.category ?? undefined,
    html,
    text,
  };
}

// ---------------------------------------------------------------------------
// 60s TTL in-memory cache with write eviction
// ---------------------------------------------------------------------------

const STUDIO_TEMPLATE_CACHE_TTL_MS = 60_000;

interface CacheEntry {
  epoch: number;
  expiresAt: number;
  byKey: Map<string, StudioTemplateRow>;
}

let cacheEpoch = 0;
const cacheByDb = new WeakMap<Database, CacheEntry>();

export function invalidateStudioTemplateCache(db?: Database): void {
  cacheEpoch += 1;
  if (db) {
    cacheByDb.delete(db);
  }
}

async function loadLiveTemplateMap(
  db: Database,
): Promise<Map<string, StudioTemplateRow>> {
  const now = Date.now();
  const cached = cacheByDb.get(db);
  if (cached && cached.epoch === cacheEpoch && cached.expiresAt > now) {
    return cached.byKey;
  }

  const rows = await db
    .select()
    .from(emailTemplates)
    .where(isNull(emailTemplates.archivedAt));

  const byKey = new Map<string, StudioTemplateRow>();
  for (const row of rows) {
    if (typeof row.key === "string" && row.key.length > 0) {
      byKey.set(row.key, row);
    }
  }

  cacheByDb.set(db, {
    epoch: cacheEpoch,
    expiresAt: now + STUDIO_TEMPLATE_CACHE_TTL_MS,
    byKey,
  });

  return byKey;
}

// ---------------------------------------------------------------------------
// CRUD
// ---------------------------------------------------------------------------

export async function listStudioTemplates(
  db: Database,
): Promise<StudioTemplateRow[]> {
  return db
    .select()
    .from(emailTemplates)
    .where(isNull(emailTemplates.archivedAt))
    .orderBy(desc(emailTemplates.updatedAt));
}

export async function getStudioTemplateByKey(
  db: Database,
  key: string,
): Promise<StudioTemplateRow | null> {
  const rows = await db
    .select()
    .from(emailTemplates)
    .where(and(eq(emailTemplates.key, key), isNull(emailTemplates.archivedAt)))
    .limit(1);
  return rows[0] ?? null;
}

export async function createStudioTemplate(
  db: Database,
  input: CreateStudioTemplateInput,
): Promise<StudioTemplateRow> {
  const [row] = await db
    .insert(emailTemplates)
    .values({
      key: input.key,
      name: input.name,
      subject: input.subject,
      preheader: input.preheader ?? null,
      category: input.category ?? null,
      bodyHtml: input.bodyHtml,
      bodyText: input.bodyText ?? null,
      exampleProps: input.exampleProps ?? {},
      organizationId: input.organizationId ?? null,
    })
    .returning();

  if (!row) {
    throw new Error("Failed to insert email_templates row");
  }

  invalidateStudioTemplateCache(db);
  return row;
}

export async function updateStudioTemplate(
  db: Database,
  key: string,
  patch: UpdateStudioTemplateInput,
): Promise<StudioTemplateRow | null> {
  const values: Partial<typeof emailTemplates.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (patch.name !== undefined) values.name = patch.name;
  if (patch.subject !== undefined) values.subject = patch.subject;
  if (patch.preheader !== undefined) values.preheader = patch.preheader;
  if (patch.category !== undefined) values.category = patch.category;
  if (patch.bodyHtml !== undefined) values.bodyHtml = patch.bodyHtml;
  if (patch.bodyText !== undefined) values.bodyText = patch.bodyText;
  if (patch.exampleProps !== undefined) {
    values.exampleProps = patch.exampleProps;
  }

  const [row] = await db
    .update(emailTemplates)
    .set(values)
    .where(and(eq(emailTemplates.key, key), isNull(emailTemplates.archivedAt)))
    .returning();

  if (row) {
    invalidateStudioTemplateCache(db);
  }
  return row ?? null;
}

export async function deleteStudioTemplate(
  db: Database,
  key: string,
): Promise<StudioTemplateRow | null> {
  const now = new Date();
  const [row] = await db
    .update(emailTemplates)
    .set({ archivedAt: now, updatedAt: now })
    .where(and(eq(emailTemplates.key, key), isNull(emailTemplates.archivedAt)))
    .returning();

  if (row) {
    invalidateStudioTemplateCache(db);
  }
  return row ?? null;
}

// ---------------------------------------------------------------------------
// Unified resolver (DB Studio template first, code registry fallback)
// ---------------------------------------------------------------------------

export async function resolveEmailTemplate(opts: {
  db?: Database;
  key: string;
  props: unknown;
  registry: TemplateRegistry;
}): Promise<ResolvedEmailTemplate> {
  const { db, key, props, registry } = opts;

  if (db) {
    const liveMap = await loadLiveTemplateMap(db);
    const dbRow = liveMap.get(key);
    if (dbRow) {
      const propsRecord =
        props !== null && typeof props === "object" && !Array.isArray(props)
          ? (props as Record<string, unknown>)
          : {};
      const rendered = renderStudioTemplate(dbRow, propsRecord);
      return {
        source: "studio",
        subject: rendered.subject,
        category: rendered.category,
        preheader: rendered.preheader,
        html: rendered.html,
        text: rendered.text,
        renderHtml: async () => rendered.html,
        renderText: async () => rendered.text,
      };
    }
  }

  const { element, subject, category } = getTemplate({
    key: key as TemplateName,
    props: props as never,
    registry,
  });

  return {
    source: "code",
    subject,
    category,
    preheader: null,
    element,
    renderHtml: () => renderToHtml(element),
    renderText: () => renderToPlainText(element),
  };
}
