import { type Database, emailPreferences, emailSends } from "@hogsend/db";
import { and, count, eq, gte, or, sql } from "drizzle-orm";

/**
 * Gmail & Yahoo bulk-sender compliance thresholds (2024+ sender requirements):
 * - Spam complaints: stay below 0.1% (target), never hit 0.3% (hard ceiling).
 * - Bounces: warn at 2.0%, critical at 5.0%.
 * - Minimum sample size: 10 sends before flagging status/alerts.
 */
export const DELIVERABILITY_THRESHOLDS = {
  complaintTarget: 0.001,
  complaintCeiling: 0.003,
  bounceWarning: 0.02,
  bounceCritical: 0.05,
  minSampleSize: 10,
} as const;

export type DeliverabilityThresholds = typeof DELIVERABILITY_THRESHOLDS;

export type DeliverabilityStatus =
  | "healthy"
  | "warning"
  | "critical"
  | "insufficient_volume";

export interface DeliverabilityEvaluation {
  status: DeliverabilityStatus;
  bounceStatus: DeliverabilityStatus;
  complaintStatus: DeliverabilityStatus;
  bounceRate: number;
  complaintRate: number;
}

export interface DeliverabilitySummary {
  sent: number;
  delivered: number;
  bounced: number;
  complained: number;
  unsubscribed: number;
  suppressed: number;
  deliveryRate: number;
  bounceRate: number;
  complaintRate: number;
  status: DeliverabilityStatus;
  bounceStatus: DeliverabilityStatus;
  complaintStatus: DeliverabilityStatus;
}

export interface DeliverabilityDailyPoint {
  date: string;
  sent: number;
  delivered: number;
  bounced: number;
  complained: number;
  bounceRate: number;
  complaintRate: number;
}

export interface DeliverabilityTemplateRow {
  templateKey: string;
  sent: number;
  delivered: number;
  bounced: number;
  complained: number;
  bounceRate: number;
  complaintRate: number;
  status: DeliverabilityStatus;
}

export interface DeliverabilityReport {
  windowDays: number;
  summary: DeliverabilitySummary;
  rolling7d: DeliverabilitySummary;
  thresholds: DeliverabilityThresholds;
  daily: DeliverabilityDailyPoint[];
  templates: DeliverabilityTemplateRow[];
}

export interface DeliverabilityWindowCounts {
  sent: number;
  delivered: number;
  bounced: number;
  complained: number;
}

const STATUS_SEVERITY: Record<DeliverabilityStatus, number> = {
  insufficient_volume: 0,
  healthy: 1,
  warning: 2,
  critical: 3,
};

/** Guarded divide rounded to 6 decimal places (preserves 0.0001% precision). */
function preciseRate(num: number, denom: number): number {
  if (denom <= 0) return 0;
  return Math.round((num / denom) * 1_000_000) / 1_000_000;
}

/**
 * Evaluate bounce & complaint counts against Gmail/Yahoo bulk-sender
 * thresholds. Returns `insufficient_volume` when `sent < minSampleSize`.
 */
export function evaluateDeliverabilityStatus(counts: {
  sent: number;
  bounced: number;
  complained: number;
}): DeliverabilityEvaluation {
  const { sent, bounced, complained } = counts;
  const rawBounce = sent > 0 ? bounced / sent : 0;
  const rawComplaint = sent > 0 ? complained / sent : 0;
  const bounceRate = preciseRate(bounced, sent);
  const complaintRate = preciseRate(complained, sent);

  if (sent < DELIVERABILITY_THRESHOLDS.minSampleSize) {
    return {
      status: "insufficient_volume",
      bounceStatus: "insufficient_volume",
      complaintStatus: "insufficient_volume",
      bounceRate,
      complaintRate,
    };
  }

  let complaintStatus: DeliverabilityStatus = "healthy";
  if (rawComplaint >= DELIVERABILITY_THRESHOLDS.complaintCeiling) {
    complaintStatus = "critical";
  } else if (rawComplaint >= DELIVERABILITY_THRESHOLDS.complaintTarget) {
    complaintStatus = "warning";
  }

  let bounceStatus: DeliverabilityStatus = "healthy";
  if (rawBounce >= DELIVERABILITY_THRESHOLDS.bounceCritical) {
    bounceStatus = "critical";
  } else if (rawBounce >= DELIVERABILITY_THRESHOLDS.bounceWarning) {
    bounceStatus = "warning";
  }

  const status: DeliverabilityStatus =
    STATUS_SEVERITY[complaintStatus] >= STATUS_SEVERITY[bounceStatus]
      ? complaintStatus
      : bounceStatus;

  return {
    status,
    bounceStatus,
    complaintStatus,
    bounceRate,
    complaintRate,
  };
}

const sentFilterSql = sql<number>`count(*) filter (where ${emailSends.sentAt} is not null or ${emailSends.status} in ('sent', 'delivered', 'opened', 'clicked', 'bounced', 'complained'))`;
const deliveredFilterSql = sql<number>`count(*) filter (where ${emailSends.status} in ('delivered', 'opened', 'clicked') or ${emailSends.deliveredAt} is not null)`;
const bouncedFilterSql = sql<number>`count(*) filter (where ${emailSends.status} = 'bounced' or ${emailSends.bouncedAt} is not null)`;
const complainedFilterSql = sql<number>`count(*) filter (where ${emailSends.status} = 'complained' or ${emailSends.complainedAt} is not null)`;

/**
 * Aggregate email send/delivery/bounce/complaint counts since a timestamp.
 * Shared by the deliverability report and `surfaceDeliverabilityAlerts`.
 */
export async function getDeliverabilityWindowCounts(opts: {
  db: Database;
  since: Date;
}): Promise<DeliverabilityWindowCounts> {
  const { db, since } = opts;
  const rows = await db
    .select({
      sent: sentFilterSql,
      delivered: deliveredFilterSql,
      bounced: bouncedFilterSql,
      complained: complainedFilterSql,
    })
    .from(emailSends)
    .where(gte(emailSends.createdAt, since));

  const row = rows[0];
  return {
    sent: Number(row?.sent ?? 0),
    delivered: Number(row?.delivered ?? 0),
    bounced: Number(row?.bounced ?? 0),
    complained: Number(row?.complained ?? 0),
  };
}

function buildSummary(
  counts: DeliverabilityWindowCounts,
  unsubscribed: number,
  suppressed: number,
): DeliverabilitySummary {
  const evalResult = evaluateDeliverabilityStatus(counts);
  return {
    sent: counts.sent,
    delivered: counts.delivered,
    bounced: counts.bounced,
    complained: counts.complained,
    unsubscribed,
    suppressed,
    deliveryRate: preciseRate(counts.delivered, counts.sent),
    bounceRate: evalResult.bounceRate,
    complaintRate: evalResult.complaintRate,
    status: evalResult.status,
    bounceStatus: evalResult.bounceStatus,
    complaintStatus: evalResult.complaintStatus,
  };
}

/**
 * Compute full Gmail/Yahoo deliverability report for a rolling window
 * (`days` clamped 1..90, default 30), including a 7-day rolling summary,
 * chronological daily series, and risk-sorted per-template breakdown.
 */
export async function getDeliverabilityReport(opts: {
  db: Database;
  days?: number;
}): Promise<DeliverabilityReport> {
  const { db } = opts;
  const rawDays =
    typeof opts.days === "number" && Number.isFinite(opts.days)
      ? opts.days
      : 30;
  const windowDays = Math.min(90, Math.max(1, Math.trunc(rawDays)));

  const now = new Date();
  const windowFrom = new Date(now.getTime() - windowDays * 24 * 60 * 60 * 1000);
  const rolling7dFrom = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const dayExpr = sql<string>`to_char(date_trunc('day', ${emailSends.createdAt} AT TIME ZONE 'UTC'), 'YYYY-MM-DD')`;

  const [
    windowCounts,
    rolling7dCounts,
    unsubscribedWindow,
    unsubscribed7d,
    suppressedTotal,
    dailyRows,
    templateRows,
  ] = await Promise.all([
    getDeliverabilityWindowCounts({ db, since: windowFrom }),
    getDeliverabilityWindowCounts({ db, since: rolling7dFrom }),
    db
      .select({ count: count() })
      .from(emailPreferences)
      .where(
        and(
          eq(emailPreferences.unsubscribedAll, true),
          gte(emailPreferences.updatedAt, windowFrom),
        ),
      )
      .then((r) => r[0]?.count ?? 0),
    db
      .select({ count: count() })
      .from(emailPreferences)
      .where(
        and(
          eq(emailPreferences.unsubscribedAll, true),
          gte(emailPreferences.updatedAt, rolling7dFrom),
        ),
      )
      .then((r) => r[0]?.count ?? 0),
    db
      .select({ count: count() })
      .from(emailPreferences)
      .where(
        or(
          eq(emailPreferences.suppressed, true),
          eq(emailPreferences.unsubscribedAll, true),
        ),
      )
      .then((r) => r[0]?.count ?? 0),
    db
      .select({
        date: dayExpr,
        sent: sentFilterSql,
        delivered: deliveredFilterSql,
        bounced: bouncedFilterSql,
        complained: complainedFilterSql,
      })
      .from(emailSends)
      .where(gte(emailSends.createdAt, windowFrom))
      .groupBy(dayExpr)
      .orderBy(dayExpr),
    db
      .select({
        templateKey: emailSends.templateKey,
        sent: sentFilterSql,
        delivered: deliveredFilterSql,
        bounced: bouncedFilterSql,
        complained: complainedFilterSql,
      })
      .from(emailSends)
      .where(gte(emailSends.createdAt, windowFrom))
      .groupBy(emailSends.templateKey),
  ]);

  const summary = buildSummary(
    windowCounts,
    unsubscribedWindow,
    suppressedTotal,
  );
  const rolling7d = buildSummary(
    rolling7dCounts,
    unsubscribed7d,
    suppressedTotal,
  );

  const daily: DeliverabilityDailyPoint[] = dailyRows.map((row) => {
    const sent = Number(row.sent);
    const delivered = Number(row.delivered);
    const bounced = Number(row.bounced);
    const complained = Number(row.complained);
    return {
      date: row.date,
      sent,
      delivered,
      bounced,
      complained,
      bounceRate: preciseRate(bounced, sent),
      complaintRate: preciseRate(complained, sent),
    };
  });

  const templates: DeliverabilityTemplateRow[] = templateRows
    .map((row) => {
      const sent = Number(row.sent);
      const delivered = Number(row.delivered);
      const bounced = Number(row.bounced);
      const complained = Number(row.complained);
      const evalResult = evaluateDeliverabilityStatus({
        sent,
        bounced,
        complained,
      });
      return {
        templateKey: row.templateKey ?? "(untemplated)",
        sent,
        delivered,
        bounced,
        complained,
        bounceRate: evalResult.bounceRate,
        complaintRate: evalResult.complaintRate,
        status: evalResult.status,
      };
    })
    .filter((row) => row.sent > 0)
    .sort((a, b) => {
      const sevDiff = STATUS_SEVERITY[b.status] - STATUS_SEVERITY[a.status];
      if (sevDiff !== 0) return sevDiff;
      if (b.complaintRate !== a.complaintRate) {
        return b.complaintRate - a.complaintRate;
      }
      if (b.bounceRate !== a.bounceRate) {
        return b.bounceRate - a.bounceRate;
      }
      if (b.sent !== a.sent) {
        return b.sent - a.sent;
      }
      return a.templateKey.localeCompare(b.templateKey);
    })
    .slice(0, 50);

  return {
    windowDays,
    summary,
    rolling7d,
    thresholds: DELIVERABILITY_THRESHOLDS,
    daily,
    templates,
  };
}
