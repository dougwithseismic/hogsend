import type { FlagTargeting, PropertyCondition } from "@hogsend/core";
import type { Database } from "@hogsend/db";
import { contacts, studioSegments } from "@hogsend/db";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import {
  emptySnapshot,
  evaluateTargeting,
  loadTargetingSnapshot,
} from "./flags.js";

export type StudioSegmentRow = typeof studioSegments.$inferSelect;

export interface CreateStudioSegmentInput {
  id: string;
  name: string;
  description?: string | null;
  enabled?: boolean;
  targeting: FlagTargeting | PropertyCondition[];
  organizationId?: string | null;
}

export interface UpdateStudioSegmentInput {
  name?: string;
  description?: string | null;
  enabled?: boolean;
  targeting?: FlagTargeting | PropertyCondition[];
}

export interface SegmentMemberPreview {
  contactId: string;
  externalId: string | null;
  anonymousId: string | null;
  email: string | null;
  properties: Record<string, unknown>;
  updatedAt: string;
}

export interface SegmentMembersResult {
  segmentId: string;
  members: SegmentMemberPreview[];
  total: number;
  sampled: number;
  estimatedTotal: number;
  limit: number;
  offset: number;
}

const MAX_SEGMENT_SAMPLE = 2000;
const SEGMENT_EVAL_CONCURRENCY = 25;

/**
 * Returns true if any leaf in the targeting tree requires DB snapshot state
 * beyond the contact's own `properties` + `email` (which we already selected
 * in the initial sample query). Pure property-only segments skip ~4 queries
 * per sampled contact, evaluating 2000 contacts in milliseconds.
 */
function targetingNeedsSnapshot(
  node: FlagTargeting | PropertyCondition[],
): boolean {
  if (Array.isArray(node)) {
    return false;
  }
  if (node.type === "composite") {
    return node.conditions.some((c) => targetingNeedsSnapshot(c));
  }
  return node.type !== "property";
}

export async function listStudioSegments(
  db: Database,
  opts?: { includeArchived?: boolean },
): Promise<StudioSegmentRow[]> {
  const query = db.select().from(studioSegments);
  if (opts?.includeArchived) {
    return query.orderBy(desc(studioSegments.updatedAt));
  }
  return query
    .where(isNull(studioSegments.archivedAt))
    .orderBy(desc(studioSegments.updatedAt));
}

export async function getStudioSegment(
  db: Database,
  id: string,
): Promise<StudioSegmentRow | null> {
  const rows = await db
    .select()
    .from(studioSegments)
    .where(and(eq(studioSegments.id, id), isNull(studioSegments.archivedAt)))
    .limit(1);
  return rows[0] ?? null;
}

export class SegmentConflictError extends Error {
  constructor(id: string) {
    super(`Segment "${id}" already exists`);
    this.name = "SegmentConflictError";
  }
}

export async function createStudioSegment(
  db: Database,
  input: CreateStudioSegmentInput,
): Promise<StudioSegmentRow> {
  // Check whether a row with this slug exists (live → 409; archived → restore).
  const existingRows = await db
    .select()
    .from(studioSegments)
    .where(eq(studioSegments.id, input.id))
    .limit(1);
  const existing = existingRows[0];

  if (existing && existing.archivedAt === null) {
    throw new SegmentConflictError(input.id);
  }

  const now = new Date();
  if (existing && existing.archivedAt !== null) {
    const [restored] = await db
      .update(studioSegments)
      .set({
        name: input.name,
        description: input.description ?? null,
        enabled: input.enabled ?? true,
        targeting:
          input.targeting as typeof studioSegments.$inferInsert.targeting,
        organizationId: input.organizationId ?? null,
        archivedAt: null,
        updatedAt: now,
      })
      .where(eq(studioSegments.id, input.id))
      .returning();
    if (!restored) {
      throw new Error("Failed to restore studio_segments row");
    }
    return restored;
  }

  const [row] = await db
    .insert(studioSegments)
    .values({
      id: input.id,
      name: input.name,
      description: input.description ?? null,
      enabled: input.enabled ?? true,
      targeting:
        input.targeting as typeof studioSegments.$inferInsert.targeting,
      organizationId: input.organizationId ?? null,
    })
    .returning();

  if (!row) {
    throw new Error("Failed to insert studio_segments row");
  }
  return row;
}

export async function updateStudioSegment(
  db: Database,
  id: string,
  patch: UpdateStudioSegmentInput,
): Promise<StudioSegmentRow | null> {
  const values: Partial<typeof studioSegments.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (patch.name !== undefined) values.name = patch.name;
  if (patch.description !== undefined) values.description = patch.description;
  if (patch.enabled !== undefined) values.enabled = patch.enabled;
  if (patch.targeting !== undefined) {
    values.targeting =
      patch.targeting as typeof studioSegments.$inferInsert.targeting;
  }

  const [row] = await db
    .update(studioSegments)
    .set(values)
    .where(and(eq(studioSegments.id, id), isNull(studioSegments.archivedAt)))
    .returning();

  return row ?? null;
}

export async function deleteStudioSegment(
  db: Database,
  id: string,
): Promise<StudioSegmentRow | null> {
  const now = new Date();
  const [row] = await db
    .update(studioSegments)
    .set({ archivedAt: now, updatedAt: now })
    .where(and(eq(studioSegments.id, id), isNull(studioSegments.archivedAt)))
    .returning();

  return row ?? null;
}

/**
 * Evaluate a segment's targeting tree over the most-recently-updated live
 * contacts (bounded at `MAX_SEGMENT_SAMPLE`) using the canonical
 * `loadTargetingSnapshot` + `evaluateTargeting` pipeline from `lib/flags.ts`.
 */
export async function listStudioSegmentMembers(
  db: Database,
  segment: StudioSegmentRow,
  opts?: { limit?: number; offset?: number },
): Promise<SegmentMembersResult> {
  const limit = Math.max(1, Math.min(200, opts?.limit ?? 50));
  const offset = Math.max(0, opts?.offset ?? 0);

  const [sample, totalRows] = await Promise.all([
    db
      .select({
        id: contacts.id,
        externalId: contacts.externalId,
        anonymousId: contacts.anonymousId,
        email: contacts.email,
        properties: contacts.properties,
        updatedAt: contacts.updatedAt,
      })
      .from(contacts)
      .where(isNull(contacts.deletedAt))
      .orderBy(desc(contacts.updatedAt))
      .limit(MAX_SEGMENT_SAMPLE),
    db
      .select({ total: sql<number>`count(*)`.mapWith(Number) })
      .from(contacts)
      .where(isNull(contacts.deletedAt)),
  ]);

  const liveTotal = totalRows[0]?.total ?? 0;
  const targeting = segment.targeting as FlagTargeting | PropertyCondition[];
  const needsSnapshot = targetingNeedsSnapshot(targeting);

  const evaluateOne = async (row: (typeof sample)[number]) => {
    const contactKey = row.externalId ?? row.anonymousId ?? row.id;
    const snapshot = needsSnapshot
      ? await loadTargetingSnapshot({
          db,
          contactKey,
          contactId: row.id,
        })
      : {
          ...emptySnapshot((row.properties ?? {}) as Record<string, unknown>),
          email: row.email ?? null,
        };
    const matched = await evaluateTargeting(targeting, {
      snapshot,
      mode: "server",
      db,
      userId: contactKey,
      contactId: row.id,
    });
    return { row, matched };
  };

  const matchedRows: (typeof sample)[number][] = [];
  for (let i = 0; i < sample.length; i += SEGMENT_EVAL_CONCURRENCY) {
    const chunk = sample.slice(i, i + SEGMENT_EVAL_CONCURRENCY);
    const results = await Promise.all(chunk.map(evaluateOne));
    for (const item of results) {
      if (item.matched) matchedRows.push(item.row);
    }
  }

  const sampled = sample.length;
  const total = matchedRows.length;
  const population = Math.max(liveTotal, sampled);
  const estimatedTotal =
    sampled === 0 ? 0 : Math.round((total / sampled) * population);

  const page = matchedRows.slice(offset, offset + limit).map((row) => ({
    contactId: row.id,
    externalId: row.externalId ?? null,
    anonymousId: row.anonymousId ?? null,
    email: row.email ?? null,
    properties: (row.properties ?? {}) as Record<string, unknown>,
    updatedAt: row.updatedAt.toISOString(),
  }));

  return {
    segmentId: segment.id,
    members: page,
    total,
    sampled,
    estimatedTotal,
    limit,
    offset,
  };
}
