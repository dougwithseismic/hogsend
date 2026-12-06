import { days, defineBucket } from "@hogsend/engine/journeys";

/**
 * Real-time behavioral segments ("Buckets").
 *
 * Unlike 24h batch warehouse cohorts, Buckets recompute as events arrive.
 * Every join/leave emits `bucket.entered` / `bucket.left`, so journeys can
 * subscribe directly via `bucketEntered("went-dormant")`.
 */
export const wentDormant = defineBucket({
  meta: {
    id: "went-dormant",
    name: "Went Dormant (7d)",
    enabled: true,
    timeBased: true,
    criteria: (b) =>
      b.all(
        b.event("app.active").exists(),
        b.event("app.active").within(days(7)).notExists(),
      ),
  },
});

export const powerUsers = defineBucket({
  meta: {
    id: "power-users",
    name: "Power Users (10+ runs in 7d)",
    enabled: true,
    timeBased: true,
    criteria: (b) => b.event("workflow.completed").within(days(7)).countGte(10),
  },
});

export const buckets = [wentDormant, powerUsers];
