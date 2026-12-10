import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Info,
  MailCheck,
  OctagonAlert,
  Send,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { useState } from "react";
import {
  CardsSkeleton,
  EmptyState,
  ErrorState,
  PageHeader,
} from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  type DeliverabilityDailyPoint,
  type DeliverabilityStatus,
  getDeliverabilityMetrics,
  qk,
} from "@/lib/admin-api";
import { formatDate, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

function formatRate(value: number, decimals = 2): string {
  return `${(value * 100).toFixed(decimals)}%`;
}

const STATUS_META: Record<
  DeliverabilityStatus,
  {
    bannerTitle: string;
    bannerDetail: string;
    badgeLabel: string;
    bannerClasses: string;
    badgeClasses: string;
    icon: typeof ShieldCheck;
    iconClass: string;
  }
> = {
  healthy: {
    bannerTitle: "Healthy — Gmail & Yahoo compliant",
    bannerDetail:
      "Spam complaints are below the 0.10% target and bounce rates remain well under 2.0%.",
    badgeLabel: "Healthy",
    bannerClasses: "border-emerald-500/30 bg-emerald-500/[0.06]",
    badgeClasses: "border-emerald-500/35 bg-emerald-500/15 text-emerald-300",
    icon: CheckCircle2,
    iconClass: "text-emerald-400",
  },
  warning: {
    bannerTitle: "Approaching threshold",
    bannerDetail:
      "Spam complaints have reached 0.10%+ or bounces hit 2.0%+. Review high-risk templates before inbox placement degrades.",
    badgeLabel: "Warning",
    bannerClasses: "border-amber-500/35 bg-amber-500/[0.07]",
    badgeClasses: "border-amber-500/40 bg-amber-500/15 text-amber-300",
    icon: AlertTriangle,
    iconClass: "text-amber-400",
  },
  critical: {
    bannerTitle: "Action required — ceiling exceeded",
    bannerDetail:
      "Spam complaints reached the 0.30% Gmail/Yahoo hard ceiling or bounces reached 5.0%+. Pause affected templates and audit list hygiene immediately.",
    badgeLabel: "Critical",
    bannerClasses: "border-red-500/40 bg-red-500/[0.08]",
    badgeClasses: "border-red-500/45 bg-red-500/15 text-red-300",
    icon: OctagonAlert,
    iconClass: "text-red-400",
  },
  insufficient_volume: {
    bannerTitle: "Low volume",
    bannerDetail:
      "Fewer than 10 sends in this window. Compliance verdicts activate automatically once 10+ emails have been dispatched.",
    badgeLabel: "Low volume",
    bannerClasses: "border-white/15 bg-white/[0.03]",
    badgeClasses: "border-white/15 bg-white/[0.06] text-white/70",
    icon: Info,
    iconClass: "text-white/60",
  },
};

function StatusBadge({ status }: { status: DeliverabilityStatus }) {
  const meta = STATUS_META[status];
  return (
    <Badge
      variant="outline"
      className={cn("whitespace-nowrap", meta.badgeClasses)}
    >
      {meta.badgeLabel}
    </Badge>
  );
}

function ThresholdBar({
  rate,
  warningAt,
  criticalAt,
  maxScale,
  status,
  warningLabel,
  criticalLabel,
}: {
  rate: number;
  warningAt: number;
  criticalAt: number;
  maxScale: number;
  status: DeliverabilityStatus;
  warningLabel: string;
  criticalLabel: string;
}) {
  const pct = Math.min(100, Math.max(0, (rate / maxScale) * 100));
  const warnPos = Math.min(100, (warningAt / maxScale) * 100);
  const critPos = Math.min(100, (criticalAt / maxScale) * 100);
  const fillClass =
    status === "critical"
      ? "bg-red-500"
      : status === "warning"
        ? "bg-amber-400"
        : status === "insufficient_volume"
          ? "bg-white/35"
          : "bg-emerald-400";

  return (
    <div className="space-y-1.5">
      <div className="relative h-2 w-full overflow-hidden rounded-full bg-white/[0.08]">
        <div
          className={cn(
            "h-full rounded-full transition-all duration-300",
            fillClass,
          )}
          style={{ width: `${pct}%` }}
        />
        <span
          aria-hidden="true"
          className="absolute inset-y-0 w-px bg-amber-400/75"
          style={{ left: `${warnPos}%` }}
        />
        <span
          aria-hidden="true"
          className="absolute inset-y-0 w-px bg-red-400/85"
          style={{ left: `${critPos}%` }}
        />
      </div>
      <div className="flex items-center justify-between text-[11px] text-white/50">
        <span>0%</span>
        <span className="text-amber-300/85">{warningLabel}</span>
        <span className="text-red-300/85">{criticalLabel}</span>
      </div>
    </div>
  );
}

function DailyTrendChart({ daily }: { daily: DeliverabilityDailyPoint[] }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (daily.length === 0) {
    return (
      <div className="flex h-44 items-center justify-center rounded-md border border-dashed border-white/10 text-xs text-white/45">
        No daily send activity recorded in this window yet.
      </div>
    );
  }

  // Scale bounce bars against max(5%, peak bounce) and complaint bars against max(0.3%, peak complaint)
  const maxBounce = Math.max(0.05, ...daily.map((d) => d.bounceRate));
  const maxComplaint = Math.max(0.003, ...daily.map((d) => d.complaintRate));
  const hovered = hoveredIdx !== null ? daily[hoveredIdx] : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-4 text-white/65">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-amber-400/85" />
            Bounce rate (scale max {formatRate(maxBounce, 1)})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-red-400/90" />
            Complaint rate (scale max {formatRate(maxComplaint, 2)})
          </span>
        </div>
        <div className="min-h-[1rem] font-mono text-[11px] text-white/70">
          {hovered ? (
            <span>
              {hovered.date} · {formatNumber(hovered.sent)} sent ·{" "}
              <span className="text-amber-300">
                {formatRate(hovered.bounceRate, 2)} bounce ({hovered.bounced})
              </span>{" "}
              ·{" "}
              <span className="text-red-300">
                {formatRate(hovered.complaintRate, 2)} complaint (
                {hovered.complained})
              </span>
            </span>
          ) : (
            <span className="text-white/40">Hover a day to inspect rates</span>
          )}
        </div>
      </div>

      <div className="relative rounded-md border border-hairline-faint bg-white/[0.015] px-3 pt-4 pb-2">
        {/* Reference dashed threshold lines */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-3 border-t border-dashed border-amber-400/30"
          style={{
            bottom: `${Math.min(92, (0.02 / maxBounce) * 144) + 28}px`,
          }}
        />
        <div
          className="flex h-36 items-end gap-0 sm:gap-1"
          role="img"
          aria-label="Daily bounce and complaint rate trend"
        >
          {daily.map((point, idx) => {
            const bounceHeightPct = Math.min(
              100,
              (point.bounceRate / maxBounce) * 100,
            );
            const complaintHeightPct = Math.min(
              100,
              (point.complaintRate / maxComplaint) * 100,
            );
            const active = hoveredIdx === idx;
            return (
              <button
                key={point.date}
                type="button"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onFocus={() => setHoveredIdx(idx)}
                onBlur={() => setHoveredIdx(null)}
                aria-label={`${point.date}: ${point.sent} sent, ${formatRate(point.bounceRate)} bounce, ${formatRate(point.complaintRate)} complaint`}
                className={cn(
                  "flex h-full min-w-0 flex-1 items-end justify-center gap-px rounded-t px-0 transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-white/40 sm:gap-0.5 sm:px-0.5",
                  active ? "bg-white/[0.06]" : "hover:bg-white/[0.04]",
                )}
                title={`${point.date}: ${point.sent} sent, ${formatRate(point.bounceRate)} bounce, ${formatRate(point.complaintRate)} complaint`}
              >
                <span
                  className="w-1/2 min-w-[2px] max-w-[10px] rounded-t-sm bg-amber-400/80 transition-all"
                  style={{
                    height: `${point.bounced > 0 ? Math.max(4, bounceHeightPct) : 1.5}%`,
                    opacity: point.bounced > 0 ? 1 : 0.2,
                  }}
                />
                <span
                  className="w-1/2 min-w-[2px] max-w-[10px] rounded-t-sm bg-red-400/90 transition-all"
                  style={{
                    height: `${point.complained > 0 ? Math.max(4, complaintHeightPct) : 1.5}%`,
                    opacity: point.complained > 0 ? 1 : 0.2,
                  }}
                />
              </button>
            );
          })}
        </div>

        <div className="mt-2 flex items-center justify-between font-mono text-[10px] text-white/40">
          <span>{formatDate(daily[0]?.date)}</span>
          {daily.length > 2 ? (
            <span>{formatDate(daily[Math.floor(daily.length / 2)]?.date)}</span>
          ) : null}
          <span>{formatDate(daily[daily.length - 1]?.date)}</span>
        </div>
      </div>
    </div>
  );
}

export function DeliverabilityView() {
  const [days, setDays] = useState<7 | 30>(30);

  const query = useQuery({
    queryKey: qk.deliverability(days),
    queryFn: () => getDeliverabilityMetrics(days),
  });

  const data = query.data;
  const summary = data?.summary;
  const bannerMeta = summary ? STATUS_META[summary.status] : null;
  const BannerIcon = bannerMeta?.icon ?? ShieldCheck;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Deliverability"
        description="Monitor Gmail and Yahoo bulk-sender compliance thresholds, daily bounce & complaint trends, and risky templates."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <fieldset
              aria-label="Deliverability window"
              className="inline-flex rounded-md border border-hairline-faint bg-white/[0.02] p-0.5"
            >
              {([7, 30] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setDays(option)}
                  className={cn(
                    "rounded px-2.5 py-1 text-xs font-medium transition-colors",
                    days === option
                      ? "bg-white/[0.12] text-white"
                      : "text-white/55 hover:text-white",
                  )}
                >
                  {option}d
                </button>
              ))}
            </fieldset>
            <Link
              to="/alerts"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              <BellRing className="h-3.5 w-3.5" />
              Configure alert rules
            </Link>
          </div>
        }
      />

      {query.isPending ? (
        <CardsSkeleton count={4} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : data && summary && bannerMeta ? (
        <>
          {/* Top Gmail & Yahoo Compliance Banner */}
          <div
            className={cn(
              "flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between",
              bannerMeta.bannerClasses,
            )}
          >
            <div className="flex items-start gap-3">
              <BannerIcon
                className={cn("mt-0.5 h-5 w-5 shrink-0", bannerMeta.iconClass)}
                strokeWidth={1.75}
              />
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-white">
                    {bannerMeta.bannerTitle}
                  </span>
                  <StatusBadge status={summary.status} />
                </div>
                <p className="text-xs text-white/65">
                  {bannerMeta.bannerDetail}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2 text-xs text-white/65">
              <span>
                7d rolling:{" "}
                <strong className="font-mono text-white">
                  {formatRate(data.rolling7d.complaintRate, 2)}
                </strong>{" "}
                complaints ·{" "}
                <strong className="font-mono text-white">
                  {formatRate(data.rolling7d.bounceRate, 2)}
                </strong>{" "}
                bounces
              </span>
            </div>
          </div>

          {/* 4 Metric Cards */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium text-white/60">
                  Spam Complaint Rate
                </CardTitle>
                <ShieldAlert
                  className="h-4 w-4 text-white/40"
                  strokeWidth={1.5}
                />
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-2xl font-semibold tracking-tight text-white">
                    {formatRate(summary.complaintRate, 2)}
                  </span>
                  <StatusBadge status={summary.complaintStatus} />
                </div>
                <ThresholdBar
                  rate={summary.complaintRate}
                  warningAt={data.thresholds.complaintTarget}
                  criticalAt={data.thresholds.complaintCeiling}
                  maxScale={0.004}
                  status={summary.complaintStatus}
                  warningLabel="0.10% target"
                  criticalLabel="0.30% ceiling"
                />
                <p className="text-[11px] text-white/45">
                  {formatNumber(summary.complained)} complaints across{" "}
                  {formatNumber(summary.sent)} sends
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium text-white/60">
                  Bounce Rate
                </CardTitle>
                <AlertTriangle
                  className="h-4 w-4 text-white/40"
                  strokeWidth={1.5}
                />
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-2xl font-semibold tracking-tight text-white">
                    {formatRate(summary.bounceRate, 2)}
                  </span>
                  <StatusBadge status={summary.bounceStatus} />
                </div>
                <ThresholdBar
                  rate={summary.bounceRate}
                  warningAt={data.thresholds.bounceWarning}
                  criticalAt={data.thresholds.bounceCritical}
                  maxScale={0.06}
                  status={summary.bounceStatus}
                  warningLabel="2.0% warning"
                  criticalLabel="5.0% critical"
                />
                <p className="text-[11px] text-white/45">
                  {formatNumber(summary.bounced)} bounces in last {days}d
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium text-white/60">
                  Delivery Rate
                </CardTitle>
                <MailCheck
                  className="h-4 w-4 text-white/40"
                  strokeWidth={1.5}
                />
              </CardHeader>
              <CardContent className="space-y-2">
                <div className="text-2xl font-semibold tracking-tight text-white">
                  {formatRate(summary.deliveryRate, 2)}
                </div>
                <p className="text-xs text-white/55">
                  {formatNumber(summary.delivered)} delivered of{" "}
                  {formatNumber(summary.sent)} sent
                </p>
                <p className="text-[11px] text-white/45">
                  Last {days} days · rolling 7d:{" "}
                  {formatRate(data.rolling7d.deliveryRate, 1)}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium text-white/60">
                  Total Sends / Suppressed
                </CardTitle>
                <Send className="h-4 w-4 text-white/40" strokeWidth={1.5} />
              </CardHeader>
              <CardContent className="space-y-2">
                <div className="text-2xl font-semibold tracking-tight text-white">
                  {formatNumber(summary.sent)}
                </div>
                <p className="text-xs text-white/55">
                  {formatNumber(summary.suppressed)} suppressed ·{" "}
                  {formatNumber(summary.unsubscribed)} unsubscribed ({days}d)
                </p>
                <Link
                  to="/suppressions"
                  className="inline-block text-[11px] font-medium text-accent hover:underline"
                >
                  View suppression list →
                </Link>
              </CardContent>
            </Card>
          </div>

          {/* Daily Bounce & Complaint Trend */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Daily Bounce &amp; Complaint Trend
              </CardTitle>
              <CardDescription>
                Daily bounce and spam complaint rates over the last {days} days
                (UTC). Dashed line marks the 2.0% bounce warning threshold.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <DailyTrendChart daily={data.daily} />
            </CardContent>
          </Card>

          {/* Template Risk Breakdown */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Template Risk Breakdown
              </CardTitle>
              <CardDescription>
                Templates ordered by deliverability risk — highest complaint and
                bounce rates first.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {data.templates.length === 0 ? (
                <EmptyState
                  icon={ShieldCheck}
                  title="No template send data yet"
                  description={`Send at least one email in the last ${days} days to evaluate per-template bounce and complaint rates.`}
                />
              ) : (
                <>
                  {/* Desktop table */}
                  <div className="hidden rounded-lg border bg-white/[0.015] md:block">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Template</TableHead>
                          <TableHead className="text-right">Sent</TableHead>
                          <TableHead className="text-right">Bounce %</TableHead>
                          <TableHead className="text-right">
                            Complaint %
                          </TableHead>
                          <TableHead className="text-right">Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.templates.map((tpl) => (
                          <TableRow key={tpl.templateKey}>
                            <TableCell className="font-mono text-xs font-medium text-white">
                              {tpl.templateKey}
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs text-white/75">
                              {formatNumber(tpl.sent)}
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs text-white/75">
                              {formatRate(tpl.bounceRate, 2)}{" "}
                              <span className="text-white/40">
                                ({formatNumber(tpl.bounced)})
                              </span>
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs text-white/75">
                              {formatRate(tpl.complaintRate, 2)}{" "}
                              <span className="text-white/40">
                                ({formatNumber(tpl.complained)})
                              </span>
                            </TableCell>
                            <TableCell className="text-right">
                              <StatusBadge status={tpl.status} />
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>

                  {/* Responsive mobile cards */}
                  <div className="space-y-3 md:hidden">
                    {data.templates.map((tpl) => (
                      <div
                        key={tpl.templateKey}
                        className="space-y-2.5 rounded-lg border border-hairline-faint bg-white/[0.02] p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="break-all font-mono text-xs font-medium text-white">
                            {tpl.templateKey}
                          </span>
                          <StatusBadge status={tpl.status} />
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-xs">
                          <div>
                            <div className="text-[11px] text-white/45">
                              Sent
                            </div>
                            <div className="font-mono text-white/85">
                              {formatNumber(tpl.sent)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] text-white/45">
                              Bounce %
                            </div>
                            <div className="font-mono text-white/85">
                              {formatRate(tpl.bounceRate, 2)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] text-white/45">
                              Complaint %
                            </div>
                            <div className="font-mono text-white/85">
                              {formatRate(tpl.complaintRate, 2)}
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}
