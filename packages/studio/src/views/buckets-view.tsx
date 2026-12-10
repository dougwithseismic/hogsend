import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2, Users } from "lucide-react";
import { useState } from "react";
import {
  EmptyState,
  ErrorState,
  PageHeader,
  TableSkeleton,
} from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { DocLink } from "@/components/ui/doc-link";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useToast } from "@/components/ui/toast";
import {
  type BucketListItem,
  type BucketMetric,
  deleteSegment,
  type FlagTargeting,
  type FlagTargetingCondition,
  getBucket,
  listBucketMetrics,
  listBuckets,
  listSegments,
  qk,
  type StudioSegment,
  setBucketEnabled,
  updateSegment,
} from "@/lib/admin-api";
import { ApiError } from "@/lib/api";
import {
  formatDate,
  formatDuration,
  formatDurationObject,
  formatNumber,
} from "@/lib/format";
import { links } from "@/lib/links";
import { cn } from "@/lib/utils";
import { BucketTrend } from "./buckets/bucket-trend";
import {
  SegmentEditorDrawer,
  SegmentMembersDrawer,
} from "./buckets/segment-editor-drawer";

type Row = BucketMetric & {
  enabled: boolean;
  kind: "dynamic" | "manual";
  timeBased: boolean;
};

function summarizeTargeting(
  targeting: FlagTargeting | FlagTargetingCondition[],
): string {
  if (Array.isArray(targeting)) {
    if (targeting.length === 0) return "Matches everyone";
    return `${targeting.length} rule${targeting.length === 1 ? "" : "s"} (AND)`;
  }
  if (targeting.type === "composite") {
    const count = targeting.conditions.length;
    if (count === 0) return "Matches everyone";
    return `${count} rule${count === 1 ? "" : "s"} (${targeting.operator.toUpperCase()})`;
  }
  return `1 ${targeting.type} rule`;
}

/**
 * Buckets & Dynamic Segments view:
 * - Dynamic Segments (Studio): visual ConditionBuilder segments stored in DB,
 *   with live audience count estimates and live member previews — no deploy.
 * - Code Buckets: real-time, code-defined audiences (`defineBucket()`),
 *   observe-only with enable/disable toggle and enter/leave trends.
 */
export function BucketsView() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<"segments" | "buckets">(
    "segments",
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [toggleTarget, setToggleTarget] = useState<Row | null>(null);

  // Studio Segments UI state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSegment, setEditingSegment] = useState<StudioSegment | null>(
    null,
  );
  const [membersSegment, setMembersSegment] = useState<StudioSegment | null>(
    null,
  );
  const [deleteTarget, setDeleteTarget] = useState<StudioSegment | null>(null);

  const segmentsQuery = useQuery({
    queryKey: qk.segments,
    queryFn: listSegments,
  });
  const metricsQuery = useQuery({
    queryKey: qk.bucketMetrics,
    queryFn: listBucketMetrics,
  });
  const bucketsQuery = useQuery({
    queryKey: qk.buckets,
    queryFn: listBuckets,
  });

  const toggleBucket = useMutation({
    mutationFn: (vars: { id: string; enabled: boolean }) =>
      setBucketEnabled(vars.id, vars.enabled),
    onSuccess: (_res, vars) => {
      toast({
        title: vars.enabled ? "Bucket enabled" : "Bucket disabled",
      });
      setToggleTarget(null);
      void queryClient.invalidateQueries({ queryKey: qk.buckets });
      void queryClient.invalidateQueries({ queryKey: qk.bucketMetrics });
    },
    onError: (error) => {
      toast({
        variant: "error",
        title: "Update failed",
        description:
          error instanceof ApiError ? error.message : "Unexpected error.",
      });
      setToggleTarget(null);
    },
  });

  const toggleSegment = useMutation({
    mutationFn: (vars: { id: string; enabled: boolean }) =>
      updateSegment(vars.id, { enabled: vars.enabled }),
    onSuccess: (_res, vars) => {
      toast({
        title: vars.enabled ? "Segment enabled" : "Segment disabled",
      });
      void queryClient.invalidateQueries({ queryKey: qk.segments });
    },
    onError: (error) => {
      toast({
        variant: "error",
        title: "Update failed",
        description:
          error instanceof ApiError ? error.message : "Unexpected error.",
      });
    },
  });

  const removeSegment = useMutation({
    mutationFn: (id: string) => deleteSegment(id),
    onSuccess: () => {
      toast({ title: "Segment deleted" });
      setDeleteTarget(null);
      void queryClient.invalidateQueries({ queryKey: qk.segments });
    },
    onError: (error) => {
      toast({
        variant: "error",
        title: "Delete failed",
        description:
          error instanceof ApiError ? error.message : "Unexpected error.",
      });
      setDeleteTarget(null);
    },
  });

  const segments = segmentsQuery.data?.segments ?? [];

  const bucketsPending = metricsQuery.isPending || bucketsQuery.isPending;
  const bucketsError = metricsQuery.isError || bucketsQuery.isError;

  const metaMap = new Map<string, BucketListItem>(
    (bucketsQuery.data?.buckets ?? []).map((b) => [b.id, b]),
  );
  const rows: Row[] = (metricsQuery.data?.buckets ?? []).map((m) => {
    const meta = metaMap.get(m.bucketId);
    return {
      ...m,
      enabled: meta?.enabled ?? false,
      kind: meta?.kind ?? "dynamic",
      timeBased: meta?.timeBased ?? false,
    };
  });

  const selected = rows.find((r) => r.bucketId === selectedId) ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audiences & Buckets"
        description="Build dynamic segments visually in Studio with live match estimates, or inspect real-time code-defined buckets."
        action={
          <Button
            onClick={() => {
              setEditingSegment(null);
              setEditorOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            New segment
          </Button>
        }
      />

      {/* Section tabs: Dynamic Segments (Studio) vs Code Buckets */}
      <div className="inline-flex rounded-md border border-hairline-faint bg-white/[0.02] p-0.5">
        <button
          type="button"
          onClick={() => setActiveTab("segments")}
          className={cn(
            "inline-flex items-center gap-2 rounded px-3 py-1.5 text-sm font-medium transition-colors",
            activeTab === "segments"
              ? "bg-white/10 text-white"
              : "text-white/50 hover:text-white/80",
          )}
        >
          Dynamic Segments (Studio)
          <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[11px] text-white/70">
            {segments.length}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("buckets")}
          className={cn(
            "inline-flex items-center gap-2 rounded px-3 py-1.5 text-sm font-medium transition-colors",
            activeTab === "buckets"
              ? "bg-white/10 text-white"
              : "text-white/50 hover:text-white/80",
          )}
        >
          Code Buckets
          <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[11px] text-white/70">
            {rows.length}
          </span>
        </button>
      </div>

      {activeTab === "segments" ? (
        segmentsQuery.isPending ? (
          <TableSkeleton />
        ) : segmentsQuery.isError ? (
          <ErrorState
            error={segmentsQuery.error}
            onRetry={() => void segmentsQuery.refetch()}
          />
        ) : segments.length === 0 ? (
          <EmptyState
            title="No dynamic segments yet"
            description="Create a visual audience segment using contact properties, buckets, journeys, deals, or events — live without a redeploy."
            action={
              <Button
                onClick={() => {
                  setEditingSegment(null);
                  setEditorOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                New segment
              </Button>
            }
          />
        ) : (
          <div className="rounded-lg border bg-white/[0.015]">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Segment</TableHead>
                  <TableHead>Rules</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead>Updated</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {segments.map((seg) => (
                  <TableRow key={seg.id}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-white">
                          {seg.name}
                        </span>
                        <Badge
                          variant="outline"
                          className="border-accent/40 bg-accent/15 text-accent text-[10px]"
                        >
                          Studio
                        </Badge>
                      </div>
                      <span className="block font-mono text-xs text-white/60">
                        {seg.id}
                      </span>
                      {seg.description ? (
                        <span className="mt-0.5 block text-xs text-white/50">
                          {seg.description}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-sm text-white/70">
                      {summarizeTargeting(seg.targeting)}
                    </TableCell>
                    <TableCell>
                      <Badge variant={seg.enabled ? "default" : "secondary"}>
                        {seg.enabled ? "Enabled" : "Disabled"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-white/50">
                      {formatDate(seg.updatedAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setMembersSegment(seg)}
                        >
                          <Users className="h-3.5 w-3.5" />
                          Members
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setEditingSegment(seg);
                            setEditorOpen(true);
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={toggleSegment.isPending}
                          onClick={() =>
                            toggleSegment.mutate({
                              id: seg.id,
                              enabled: !seg.enabled,
                            })
                          }
                        >
                          {seg.enabled ? "Disable" : "Enable"}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Delete ${seg.name}`}
                          onClick={() => setDeleteTarget(seg)}
                        >
                          <Trash2 className="h-4 w-4 text-white/50 hover:text-red-300" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )
      ) : bucketsPending ? (
        <TableSkeleton />
      ) : bucketsError ? (
        <ErrorState
          error={metricsQuery.error ?? bucketsQuery.error}
          onRetry={() => {
            void metricsQuery.refetch();
            void bucketsQuery.refetch();
          }}
        />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No code buckets registered"
          description="Code buckets are real-time, code-defined audiences (defineBucket()). Add one to your app and members appear here as events arrive."
          action={
            <>
              <DocLink href={links.buckets}>How to create a bucket</DocLink>
              <DocLink href={links.recipes} variant="ghost">
                Recipes
              </DocLink>
            </>
          }
        />
      ) : (
        <>
          <div className="rounded-lg border bg-white/[0.015]">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Bucket</TableHead>
                  <TableHead className="text-right">Current size</TableHead>
                  <TableHead className="text-right">Entered</TableHead>
                  <TableHead className="text-right">Left</TableHead>
                  <TableHead className="text-right">Avg dwell</TableHead>
                  <TableHead>Freshness</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow
                    key={row.bucketId}
                    className="cursor-pointer"
                    data-state={
                      row.bucketId === selectedId ? "selected" : undefined
                    }
                    onClick={() =>
                      setSelectedId((cur) =>
                        cur === row.bucketId ? null : row.bucketId,
                      )
                    }
                  >
                    <TableCell>
                      <span className="font-medium text-white">{row.name}</span>
                      <span className="block font-mono text-xs text-white/70">
                        {row.bucketId}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      {formatNumber(row.size)}
                    </TableCell>
                    <TableCell className="text-right">
                      {formatNumber(row.entered)}
                    </TableCell>
                    <TableCell className="text-right">
                      {formatNumber(row.left)}
                    </TableCell>
                    <TableCell className="text-right text-white/60">
                      {formatDuration(row.avgDwellSecs)}
                    </TableCell>
                    <TableCell>
                      <FreshnessBadge timeBased={row.timeBased} />
                    </TableCell>
                    <TableCell>
                      <Badge variant={row.enabled ? "default" : "secondary"}>
                        {row.enabled ? "Enabled" : "Disabled"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setToggleTarget(row);
                        }}
                      >
                        {row.enabled ? "Disable" : "Enable"}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {selected ? (
            <div className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    {selected.name} — feeds journeys
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <BucketFeeds bucketId={selected.bucketId} />
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    {selected.name} — enter / leave over time
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <BucketTrend bucketId={selected.bucketId} />
                </CardContent>
              </Card>
            </div>
          ) : null}
        </>
      )}

      <SegmentEditorDrawer
        open={editorOpen}
        segment={editingSegment}
        onClose={() => {
          setEditorOpen(false);
          setEditingSegment(null);
        }}
      />

      <SegmentMembersDrawer
        segment={membersSegment}
        onClose={() => setMembersSegment(null)}
      />

      <ConfirmDialog
        open={toggleTarget !== null}
        onClose={() => setToggleTarget(null)}
        onConfirm={() =>
          toggleTarget &&
          toggleBucket.mutate({
            id: toggleTarget.bucketId,
            enabled: !toggleTarget.enabled,
          })
        }
        title={
          toggleTarget?.enabled ? "Disable this bucket?" : "Enable this bucket?"
        }
        description={
          toggleTarget?.enabled
            ? "Membership will stop being recomputed; in-flight members stay until they leave."
            : "Matching users will start being added to this bucket again."
        }
        confirmLabel={toggleTarget?.enabled ? "Disable" : "Enable"}
        destructive={toggleTarget?.enabled}
        loading={toggleBucket.isPending}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && removeSegment.mutate(deleteTarget.id)}
        title={`Delete segment "${deleteTarget?.name ?? ""}"?`}
        description="Archives this Studio segment. You can recreate a segment with the same slug later if needed."
        confirmLabel="Delete segment"
        destructive
        loading={removeSegment.isPending}
      />
    </div>
  );
}

/**
 * Honest "building / live" freshness badge (spec §11.3). Event-driven buckets
 * (pure property / event-existence) transition in real time on ingest → "Live".
 * Time-based buckets depend on the reconcile cron sweep for absence/decay leaves,
 * so their membership lags the cron cadence → "Building".
 */
function FreshnessBadge({ timeBased }: { timeBased: boolean }) {
  return timeBased ? (
    <Badge
      variant="outline"
      className="border-white/[0.08] bg-white/[0.04] text-white/50"
      title="Time-based — leaves lag the reconcile cron"
    >
      Building
    </Badge>
  ) : (
    <Badge
      variant="outline"
      className="border-white/15 bg-white/[0.06] text-white/80"
      title="Event-driven — transitions in real time"
    >
      Live
    </Badge>
  );
}

/** Which journeys this bucket feeds, from the detail endpoint's cross-reference. */
function BucketFeeds({ bucketId }: { bucketId: string }) {
  const query = useQuery({
    queryKey: qk.bucket(bucketId),
    queryFn: () => getBucket(bucketId),
  });

  if (query.isPending) return <Skeleton className="h-10 w-full" />;
  if (query.isError) {
    return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  }

  const feeds = query.data.bucket.feedsJourneys;
  const maxDwell = formatDurationObject(
    query.data.bucket.maxDwell as
      | { hours?: number; minutes?: number; seconds?: number }
      | null
      | undefined,
  );

  return (
    <div className="space-y-3">
      {maxDwell ? (
        <Badge
          variant="outline"
          title="Members are force-removed maxDwell after joining, regardless of criteria."
        >
          Time-boxed · {maxDwell}
        </Badge>
      ) : null}

      {feeds.length === 0 ? (
        <div className="space-y-1 text-sm text-white/60">
          <p>
            No journeys are bound to this bucket's transitions yet. Bind one to
            THIS bucket with the typed refs{" "}
            <code className="text-xs">bucket.entered</code> /{" "}
            <code className="text-xs">bucket.left</code> (e.g.{" "}
            <code className="text-xs">{`{ trigger: { event: bucket.entered } }`}</code>
            ), or colocate a reaction with{" "}
            <code className="text-xs">{`bucket.on("enter", ...)`}</code>.
          </p>
          <p>
            To react to ANY bucket, use the generic{" "}
            <code className="text-xs">Events.BUCKET_ENTERED</code> /{" "}
            <code className="text-xs">Events.BUCKET_LEFT</code> constants.
          </p>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {feeds.map((j) => (
            <Badge
              key={`${j.id}-${j.trigger}`}
              variant={j.owned ? "default" : "secondary"}
              title={j.trigger}
            >
              {j.name}
              {j.owned ? (
                <span className="ml-1.5 text-[10px] uppercase tracking-[0.04em] text-white/50">
                  owned
                </span>
              ) : null}
            </Badge>
          ))}
        </div>
      )}
    </div>
  );
}
