import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  GitBranch,
  MailCheck,
  MailWarning,
  Send,
  UserMinus,
  Users,
  Zap,
} from "lucide-react";
import { useFireEvent } from "@/components/debug/debug-drawer";
import { StatCard } from "@/components/stat-card";
import { CardsSkeleton, ErrorState, PageHeader } from "@/components/states";
import { useStreamScope } from "@/components/streams/stream-context";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DocLink } from "@/components/ui/doc-link";
import {
  getOverview,
  getStreamsOverview,
  type OverviewMetrics,
  qk,
} from "@/lib/admin-api";
import { formatNumber, formatPercent } from "@/lib/format";
import { links } from "@/lib/links";
import { cn } from "@/lib/utils";

/** Brand-new install: nothing has happened yet across the board. */
function isFreshInstall(m: OverviewMetrics): boolean {
  return (
    m.totalContacts === 0 && m.activeJourneys === 0 && m.emailsSent30d === 0
  );
}

function OnboardingCard() {
  const fireEvent = useFireEvent();
  return (
    <Card className="border-accent/40 bg-accent-tint hover:border-accent/40">
      <CardHeader>
        <CardTitle className="text-base">Welcome to Hogsend Studio</CardTitle>
        <CardDescription>
          Studio observes your code-first lifecycle engine. Here's the path to
          your first running journey.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ol className="space-y-1.5 text-sm text-white/60">
          <li>
            <span className="font-medium text-white">1.</span> Define a journey
            in code and start the worker.
          </li>
          <li>
            <span className="font-medium text-white">2.</span> Fire its trigger
            event to enrol a test user.
          </li>
          <li>
            <span className="font-medium text-white">3.</span> Watch enrolments,
            sends, and exits land here.
          </li>
        </ol>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={cn(buttonVariants({ size: "sm" }))}
            onClick={fireEvent}
          >
            <Zap className="h-4 w-4" />
            Send a test event
          </button>
          <DocLink href={links.quickstart}>Quickstart</DocLink>
          <DocLink href={links.journeys} variant="ghost">
            Create a journey
          </DocLink>
        </div>
      </CardContent>
    </Card>
  );
}

export function OverviewView() {
  const { selectedStreamId, selectedStream, setSelectedStreamId } =
    useStreamScope();
  const query = useQuery({
    queryKey: qk.overview(selectedStreamId),
    queryFn: () => getOverview(selectedStreamId),
  });
  const portfolioQuery = useQuery({
    queryKey: qk.streamsOverview,
    queryFn: getStreamsOverview,
    enabled: selectedStreamId === null,
    staleTime: 30_000,
  });

  const portfolioStreams = portfolioQuery.data?.streams ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          selectedStream ? `${selectedStream.name} · Overview` : "Overview"
        }
        description={
          selectedStream
            ? `People and engagement scoped to ${selectedStream.name} (${selectedStream.slug}).`
            : "Key delivery and engagement metrics across your connected apps."
        }
      />

      {selectedStreamId === null && portfolioStreams.length > 0 ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-medium uppercase tracking-wide text-white/45">
              Connected streams ({portfolioStreams.length})
            </h2>
            <Link
              to="/streams"
              className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
            >
              Manage streams
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {portfolioStreams.slice(0, 8).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedStreamId(s.id)}
                className="flex flex-col gap-2 rounded-lg border border-hairline-faint bg-white/[0.02] p-3.5 text-left transition-colors hover:border-white/25 hover:bg-white/[0.04]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: s.color }}
                    />
                    <span className="truncate text-sm font-medium text-white">
                      {s.name}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "h-2 w-2 shrink-0 rounded-full",
                      s.health === "live"
                        ? "bg-emerald-400"
                        : s.health === "quiet"
                          ? "bg-amber-400"
                          : "bg-white/25",
                    )}
                    title={s.health}
                  />
                </div>
                <div className="flex items-center justify-between text-xs text-white/50">
                  <span>{formatNumber(s.events24h)} events / 24h</span>
                  <span>{formatNumber(s.activeContacts7d)} people</span>
                </div>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {query.isPending ? (
        <CardsSkeleton count={6} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : (
        <>
          {isFreshInstall(query.data) ? <OnboardingCard /> : null}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <StatCard
              label="Total contacts"
              value={formatNumber(query.data.totalContacts)}
              icon={Users}
            />
            <StatCard
              label="Active journeys"
              value={formatNumber(query.data.activeJourneys)}
              hint="Instances active or waiting"
              icon={GitBranch}
            />
            <StatCard
              label="Sent (24h)"
              value={formatNumber(query.data.emailsSent24h)}
              icon={Send}
            />
            <StatCard
              label="Sent (7d)"
              value={formatNumber(query.data.emailsSent7d)}
              icon={MailCheck}
            />
            <StatCard
              label="Sent (30d)"
              value={formatNumber(query.data.emailsSent30d)}
              icon={MailCheck}
            />
            <StatCard
              label="Bounce rate (30d)"
              value={formatPercent(query.data.bounceRate30d)}
              hint="Bounced / sent in last 30 days"
              icon={MailWarning}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <StatCard
              label="Unsubscribe rate"
              value={formatPercent(query.data.unsubscribeRate)}
              hint="Unsubscribed / total preferences"
              icon={UserMinus}
            />
          </div>
        </>
      )}
    </div>
  );
}
