import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Users } from "lucide-react";
import { useEffect, useState } from "react";
import {
  ConditionBuilder,
  emptyTargetingGroup,
  toTargetingGroup,
} from "@/components/condition-builder";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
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
  createSegment,
  type FlagTargeting,
  getTargetingCatalog,
  getTargetingCount,
  listSegmentMembers,
  qk,
  type StudioSegment,
  updateSegment,
} from "@/lib/admin-api";
import { ApiError } from "@/lib/api";
import { formatDate, formatNumber } from "@/lib/format";

function slugifySegmentId(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .replace(/-+/g, "-")
    .replace(/-$/, "")
    .slice(0, 64);
}

function firstInvalidLeaf(node: FlagTargeting): string | undefined {
  if (node.type === "composite") {
    for (const child of node.conditions) {
      const err = firstInvalidLeaf(child);
      if (err) return err;
    }
    return undefined;
  }
  if (node.type === "bucket" && node.bucketId.trim() === "") {
    return "Select a bucket for every bucket condition.";
  }
  if (node.type === "journey" && node.journeyId.trim() === "") {
    return "Select a journey for every journey condition.";
  }
  if (
    node.type === "deal" &&
    node.predicate === "stage" &&
    (node.stage ?? "").trim() === ""
  ) {
    return "Select a stage for every deal-at-stage condition.";
  }
  if (node.type === "property" && node.property.trim() === "") {
    return "Enter a property name for every property condition.";
  }
  return undefined;
}

function useDebouncedValue<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

function LiveAudienceEstimate({ targeting }: { targeting: FlagTargeting }) {
  const debounced = useDebouncedValue(targeting, 350);
  const query = useQuery({
    queryKey: qk.targetingCount(debounced),
    queryFn: () => getTargetingCount(debounced),
    staleTime: 30_000,
  });

  if (query.isError) {
    return (
      <span className="text-white/40 text-xs">
        Audience estimate unavailable
      </span>
    );
  }
  if (query.isPending || query.isFetching) {
    return <span className="text-white/50 text-xs">Estimating audience…</span>;
  }
  const { estimatedTotal, matched, sampled } = query.data;
  return (
    <div className="inline-flex items-center gap-1.5 rounded-md border border-hairline-faint bg-white/[0.03] px-2.5 py-1 text-xs">
      <Users className="h-3.5 w-3.5 text-accent" />
      <span className="font-medium text-white">
        ~{formatNumber(estimatedTotal)} contacts match
      </span>
      <span className="text-white/40">
        ({formatNumber(matched)}/{formatNumber(sampled)} sampled)
      </span>
    </div>
  );
}

export function SegmentEditorDrawer({
  open,
  segment,
  onClose,
}: {
  open: boolean;
  segment: StudioSegment | null;
  onClose: () => void;
}) {
  if (!open) return null;
  return (
    <SegmentEditorDrawerInner
      key={segment ? `edit:${segment.id}:${segment.updatedAt}` : "create"}
      segment={segment}
      onClose={onClose}
    />
  );
}

function SegmentEditorDrawerInner({
  segment,
  onClose,
}: {
  segment: StudioSegment | null;
  onClose: () => void;
}) {
  const isEdit = segment !== null;
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [name, setName] = useState(segment?.name ?? "");
  const [id, setId] = useState(segment?.id ?? "");
  const [idDirty, setIdDirty] = useState(isEdit);
  const [description, setDescription] = useState(segment?.description ?? "");
  const [enabled, setEnabled] = useState(segment?.enabled ?? true);
  const [targeting, setTargeting] = useState<FlagTargeting>(() =>
    segment ? toTargetingGroup(segment.targeting) : emptyTargetingGroup(),
  );
  const [formError, setFormError] = useState<string | null>(null);

  const catalogQuery = useQuery({
    queryKey: qk.targetingCatalog,
    queryFn: getTargetingCatalog,
    staleTime: 60_000,
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const trimmedName = name.trim();
      const trimmedId = id.trim();
      if (!trimmedName) throw new Error("Segment name is required.");
      if (!trimmedId) throw new Error("Segment ID is required.");
      if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(trimmedId)) {
        throw new Error(
          "Segment ID must be a lowercase slug (letters, digits, hyphens).",
        );
      }
      const leafErr = firstInvalidLeaf(targeting);
      if (leafErr) throw new Error(leafErr);

      if (isEdit) {
        return updateSegment(trimmedId, {
          name: trimmedName,
          description: description.trim() || null,
          enabled,
          targeting,
        });
      }
      return createSegment({
        id: trimmedId,
        name: trimmedName,
        description: description.trim() || null,
        enabled,
        targeting,
      });
    },
    onSuccess: (res) => {
      toast({
        title: isEdit ? "Segment updated" : "Segment created",
        description: `"${res.segment.name}" is live.`,
      });
      void queryClient.invalidateQueries({ queryKey: qk.segments });
      void queryClient.invalidateQueries({
        queryKey: ["segment-members", res.segment.id],
      });
      onClose();
    },
    onError: (err) => {
      setFormError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Could not save segment.",
      );
    },
  });

  return (
    <Drawer
      open
      onClose={onClose}
      title={isEdit ? `Edit segment "${segment.name}"` : "New dynamic segment"}
      description="Build live audience criteria using contact properties, buckets, journeys, deals, and events — no deploy required."
      className="max-w-4xl"
    >
      <div className="space-y-6">
        {formError ? (
          <p className="rounded-md border border-accent/40 bg-accent/10 px-3 py-2 text-red-300 text-sm">
            {formError}
          </p>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="seg-name">Name</Label>
            <Input
              id="seg-name"
              placeholder="Pro power builders"
              value={name}
              onChange={(e) => {
                const next = e.target.value;
                setName(next);
                if (!idDirty) {
                  setId(slugifySegmentId(next));
                }
              }}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="seg-id">Segment slug</Label>
            <Input
              id="seg-id"
              className="font-mono text-xs"
              placeholder="pro-power-builders"
              value={id}
              disabled={isEdit}
              onChange={(e) => {
                setIdDirty(true);
                setId(e.target.value);
              }}
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
          <div className="space-y-1.5">
            <Label htmlFor="seg-description">Description (optional)</Label>
            <Input
              id="seg-description"
              placeholder="Contacts matching our target upgrade criteria"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="flex items-center gap-2.5 pb-2">
            <Switch
              aria-label="Segment enabled"
              checked={enabled}
              onCheckedChange={setEnabled}
            />
            <span className="text-sm text-white/70">
              {enabled ? "Enabled" : "Disabled"}
            </span>
          </div>
        </div>

        <div className="space-y-3 rounded-lg border border-hairline-faint bg-white/[0.015] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-medium text-sm text-white">
                Targeting rules
              </h3>
              <p className="text-white/50 text-xs">
                Contacts matching these conditions belong to this segment.
              </p>
            </div>
            <LiveAudienceEstimate targeting={targeting} />
          </div>

          <ConditionBuilder
            value={targeting}
            onChange={setTargeting}
            catalog={catalogQuery.data}
          />
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-hairline-faint pt-4">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              setFormError(null);
              saveMutation.mutate();
            }}
            disabled={saveMutation.isPending}
          >
            {saveMutation.isPending
              ? "Saving…"
              : isEdit
                ? "Save changes"
                : "Create segment"}
          </Button>
        </div>
      </div>
    </Drawer>
  );
}

export function SegmentMembersDrawer({
  segment,
  onClose,
}: {
  segment: StudioSegment | null;
  onClose: () => void;
}) {
  const [offset, setOffset] = useState(0);
  const limit = 25;

  const query = useQuery({
    queryKey: qk.segmentMembers(segment?.id ?? "", limit, offset),
    queryFn: () => listSegmentMembers(segment?.id ?? "", { limit, offset }),
    enabled: segment !== null,
  });

  if (!segment) return null;

  return (
    <Drawer
      open
      onClose={onClose}
      title={`${segment.name} — matching contacts`}
      description={`Live evaluation of "${segment.id}" against your contact base.`}
      className="max-w-3xl"
    >
      <div className="space-y-4">
        {query.isPending ? (
          <TableSkeleton />
        ) : query.isError ? (
          <ErrorState error={query.error} onRetry={() => query.refetch()} />
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-hairline-faint bg-white/[0.02] px-3 py-2 text-xs text-white/70">
              <span>
                Estimated audience:{" "}
                <strong className="text-white">
                  ~{formatNumber(query.data.estimatedTotal)}
                </strong>{" "}
                contacts
              </span>
              <span className="text-white/40">
                Matched {formatNumber(query.data.total)} of{" "}
                {formatNumber(query.data.sampled)} sampled
              </span>
            </div>

            {query.data.members.length === 0 ? (
              <EmptyState
                title="No matching contacts"
                description="Adjust this segment's conditions or wait for matching contact activity."
              />
            ) : (
              <div className="rounded-lg border bg-white/[0.015]">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Contact</TableHead>
                      <TableHead>Key properties</TableHead>
                      <TableHead className="text-right">Updated</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {query.data.members.map((m) => {
                      const propEntries = Object.entries(m.properties).slice(
                        0,
                        4,
                      );
                      return (
                        <TableRow key={m.contactId}>
                          <TableCell>
                            <span className="block font-medium text-white">
                              {m.email ?? m.externalId ?? m.contactId}
                            </span>
                            {m.externalId && m.email ? (
                              <span className="block font-mono text-xs text-white/50">
                                {m.externalId}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1">
                              {propEntries.length === 0 ? (
                                <span className="text-white/40 text-xs">—</span>
                              ) : (
                                propEntries.map(([k, v]) => (
                                  <Badge
                                    key={k}
                                    variant="secondary"
                                    className="font-mono text-[11px]"
                                  >
                                    {k}={String(v)}
                                  </Badge>
                                ))
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-right text-white/50 text-xs">
                            {formatDate(m.updatedAt)}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}

            {query.data.total > limit ? (
              <div className="flex items-center justify-between pt-2 text-xs text-white/60">
                <span>
                  Showing {offset + 1}–
                  {Math.min(offset + limit, query.data.total)} of{" "}
                  {query.data.total}
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={offset === 0}
                    onClick={() => setOffset((o) => Math.max(0, o - limit))}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={offset + limit >= query.data.total}
                    onClick={() => setOffset((o) => o + limit)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>
    </Drawer>
  );
}
