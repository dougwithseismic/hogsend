import { boolean, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { timestamps } from "./_shared.js";

/**
 * Structural mirror of @hogsend/core's `FlagTargeting` / `PropertyCondition`.
 * `@hogsend/db` cannot import `@hogsend/core` (core depends on db), so the
 * targeting jsonb shape is restated here for column typing; `@hogsend/core`'s
 * `flagTargetingSchema` owns runtime validation.
 */
interface SegmentPropertyCondition {
  type: "property";
  property: string;
  operator:
    | "eq"
    | "neq"
    | "gt"
    | "gte"
    | "lt"
    | "lte"
    | "exists"
    | "not_exists"
    | "contains";
  value?: string | number | boolean;
}

interface SegmentBucketCondition {
  type: "bucket";
  bucketId?: unknown;
  negate?: unknown;
}

interface SegmentJourneyCondition {
  type: "journey";
  journeyId?: unknown;
  state?: unknown;
  negate?: unknown;
}

interface SegmentDealCondition {
  type: "deal";
  predicate?: unknown;
  stage?: unknown;
  negate?: unknown;
}

interface SegmentEventCondition {
  type: "event";
  eventName?: unknown;
  check?: unknown;
  operator?: unknown;
  value?: unknown;
  within?: unknown;
}

interface SegmentEmailEngagementCondition {
  type: "email_engagement";
  templateKey?: unknown;
  check?: unknown;
}

interface SegmentTargetingComposite {
  type: "composite";
  operator: "and" | "or";
  conditions: SegmentTargetingNode[];
}

export type SegmentTargetingNode =
  | SegmentPropertyCondition
  | SegmentBucketCondition
  | SegmentJourneyCondition
  | SegmentDealCondition
  | SegmentEventCondition
  | SegmentEmailEngagementCondition
  | SegmentTargetingComposite;

/**
 * DB-backed dynamic audience segments authored in Studio using the shared
 * condition builder (`flagTargetingSchema`). Evaluated on demand against live
 * contact targeting snapshots without requiring a code deploy.
 */
export const studioSegments = pgTable("studio_segments", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id"),
  name: text("name").notNull(),
  description: text("description"),
  enabled: boolean("enabled").notNull().default(true),
  targeting: jsonb("targeting")
    .$type<SegmentTargetingNode | SegmentPropertyCondition[]>()
    .notNull()
    .default([]),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  ...timestamps,
});
