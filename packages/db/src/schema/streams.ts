import { sql } from "drizzle-orm";
import {
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { timestamps } from "./_shared.js";

/**
 * Multi-app Streams (PRD 18) — first-class connected web apps, sites, mobile
 * apps, or backend services all streaming into one unified Hogsend People &
 * Groups graph.
 *
 * `slug` is PARTIAL-unique on live (non-archived) rows, matching `groups`, so
 * archiving a retired app frees its slug without breaking historical event
 * references (`user_events.stream_id`).
 *
 * `kind` is plain text (constrained by the engine to
 * `"web" | "mobile" | "backend" | "webhook"`) so new stream kinds never need
 * an enum migration.
 */
export const streams = pgTable(
  "streams",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id"),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    // "web" | "mobile" | "backend" | "webhook"
    kind: text("kind").notNull().default("web"),
    // Normalized browser origins (e.g. ["https://app.example.com"]) used both
    // to auto-wire publishable keys and to auto-route a shared universal snippet
    // by request `Origin`.
    origins: text("origins").array().notNull().default(sql`'{}'::text[]`),
    // Hex accent colour for Studio stream badges and portfolio cards.
    color: text("color").notNull().default("#f64838"),
    // Heartbeat updated (throttled in memory) whenever an event lands on this
    // stream — powers the portfolio live/quiet/waiting indicator without a full
    // scan of `user_events`.
    lastEventAt: timestamp("last_event_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("streams_slug_live_idx")
      .on(table.slug)
      .where(sql`archived_at IS NULL`),
    index("streams_archived_at_idx").on(table.archivedAt),
  ],
);
