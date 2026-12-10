import { sql } from "drizzle-orm";
import {
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { timestamps } from "./_shared.js";

/**
 * DB-backed email templates authored or overridden in Studio without a deploy.
 * When a live row (`archived_at IS NULL`) shares a `key` with a code-registered
 * React Email template, the DB row takes precedence at send & preview time and
 * can be reverted back to code by archiving the row.
 */
export const emailTemplates = pgTable(
  "email_templates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id"),
    key: text("key").notNull(),
    name: text("name").notNull(),
    subject: text("subject").notNull(),
    preheader: text("preheader"),
    category: text("category"),
    bodyHtml: text("body_html").notNull(),
    bodyText: text("body_text"),
    exampleProps: jsonb("example_props")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("email_templates_key_unique_idx")
      .on(table.key)
      .where(sql`archived_at IS NULL`),
  ],
);
