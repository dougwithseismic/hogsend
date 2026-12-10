import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, History, Pencil, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import {
  EmptyState,
  ErrorState,
  PageHeader,
  TableSkeleton,
} from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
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
  type AlertChannel,
  type AlertHistoryEntry,
  type AlertRule,
  type AlertRuleType,
  createAlertRule,
  deleteAlertRule,
  listAlertHistory,
  listAlertRules,
  qk,
  updateAlertRule,
} from "@/lib/admin-api";
import { ApiError } from "@/lib/api";
import {
  formatDateTime,
  formatDuration,
  formatNumber,
  formatPercent,
  formatRelative,
  truncate,
} from "@/lib/format";
import { cn } from "@/lib/utils";

type TabId = "rules" | "history";

const RULE_TYPE_OPTIONS: Array<{
  value: AlertRuleType;
  label: string;
  description: string;
}> = [
  {
    value: "bounce_rate_exceeded",
    label: "Bounce rate exceeded",
    description: "Fires when email bounce rate rises above the threshold.",
  },
  {
    value: "journey_failure_spike",
    label: "Journey failure spike",
    description: "Fires when failed journey enrollments reach the count.",
  },
  {
    value: "delivery_issue",
    label: "Delivery rate drop",
    description: "Fires when email delivery rate falls below the minimum.",
  },
  {
    value: "high_complaint_rate",
    label: "High complaint rate",
    description: "Fires when spam complaint rate rises above the threshold.",
  },
];

const CHANNEL_OPTIONS: Array<{ value: AlertChannel; label: string }> = [
  { value: "webhook", label: "Webhook" },
  { value: "slack", label: "Slack" },
  { value: "email", label: "Email" },
];

const RULE_TYPE_LABEL: Record<string, string> = {
  bounce_rate_exceeded: "Bounce rate",
  journey_failure_spike: "Journey failures",
  delivery_issue: "Delivery issue",
  high_complaint_rate: "Complaint rate",
};

function defaultThresholdStrings(type: AlertRuleType): {
  primary: string;
  windowMinutes: string;
} {
  switch (type) {
    case "bounce_rate_exceeded":
      return { primary: "5", windowMinutes: "60" };
    case "journey_failure_spike":
      return { primary: "5", windowMinutes: "60" };
    case "delivery_issue":
      return { primary: "90", windowMinutes: "60" };
    case "high_complaint_rate":
      return { primary: "1", windowMinutes: "60" };
  }
}

function thresholdToFormStrings(
  type: string,
  threshold: Record<string, number>,
): { primary: string; windowMinutes: string } {
  const windowMinutes = String(threshold.windowMinutes ?? 60);
  switch (type) {
    case "bounce_rate_exceeded": {
      const pct = Number(((threshold.rate ?? 0.05) * 100).toFixed(2));
      return { primary: String(pct), windowMinutes };
    }
    case "journey_failure_spike":
      return { primary: String(threshold.count ?? 5), windowMinutes };
    case "delivery_issue": {
      const pct = Number(((threshold.minDeliveryRate ?? 0.9) * 100).toFixed(2));
      return { primary: String(pct), windowMinutes };
    }
    case "high_complaint_rate": {
      const pct = Number(((threshold.rate ?? 0.01) * 100).toFixed(2));
      return { primary: String(pct), windowMinutes };
    }
    default:
      return { primary: "5", windowMinutes };
  }
}

function formStringsToThreshold(
  type: AlertRuleType,
  primaryRaw: string,
  windowRaw: string,
): Record<string, number> | null {
  const primary = Number(primaryRaw);
  const windowMinutes = Math.round(Number(windowRaw));
  if (
    !Number.isFinite(primary) ||
    !Number.isFinite(windowMinutes) ||
    windowMinutes < 1
  ) {
    return null;
  }
  switch (type) {
    case "bounce_rate_exceeded":
    case "high_complaint_rate": {
      if (primary <= 0 || primary > 100) return null;
      return {
        rate: Number((primary / 100).toFixed(4)),
        windowMinutes,
      };
    }
    case "delivery_issue": {
      if (primary <= 0 || primary > 100) return null;
      return {
        minDeliveryRate: Number((primary / 100).toFixed(4)),
        windowMinutes,
      };
    }
    case "journey_failure_spike": {
      const count = Math.round(primary);
      if (count < 1) return null;
      return { count, windowMinutes };
    }
  }
}

function formatThresholdSummary(rule: AlertRule): string {
  const win = rule.threshold.windowMinutes ?? 60;
  const winLabel = formatDuration(win * 60);
  switch (rule.type) {
    case "bounce_rate_exceeded":
      return `> ${formatPercent(rule.threshold.rate ?? 0.05)} in ${winLabel}`;
    case "journey_failure_spike":
      return `≥ ${formatNumber(rule.threshold.count ?? 5)} failures in ${winLabel}`;
    case "delivery_issue":
      return `< ${formatPercent(rule.threshold.minDeliveryRate ?? 0.9)} delivered in ${winLabel}`;
    case "high_complaint_rate":
      return `> ${formatPercent(rule.threshold.rate ?? 0.01)} in ${winLabel}`;
    default:
      return JSON.stringify(rule.threshold);
  }
}

function channelTargetValue(rule: AlertRule): string {
  if (rule.channel === "email") return rule.channelConfig.to ?? "";
  if (rule.channel === "slack") {
    return rule.channelConfig.webhookUrl ?? rule.channelConfig.url ?? "";
  }
  return rule.channelConfig.url ?? "";
}

function buildChannelConfig(
  channel: AlertChannel,
  target: string,
): Record<string, string> {
  const trimmed = target.trim();
  if (channel === "email") return { to: trimmed };
  if (channel === "slack") return { webhookUrl: trimmed };
  return { url: trimmed };
}

function isChannelTargetValid(channel: AlertChannel, target: string): boolean {
  const trimmed = target.trim();
  if (!trimmed) return false;
  if (channel === "email") {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function formatHistoryPayload(entry: AlertHistoryEntry): string {
  const p = entry.payload;
  if (!p) return "—";
  if (typeof p.bounced === "number" && typeof p.total === "number") {
    const rate = typeof p.rate === "number" ? formatPercent(p.rate) : "";
    return `${formatNumber(p.bounced)} / ${formatNumber(p.total)} bounced (${rate})`;
  }
  if (typeof p.complained === "number" && typeof p.total === "number") {
    const rate = typeof p.rate === "number" ? formatPercent(p.rate) : "";
    return `${formatNumber(p.complained)} / ${formatNumber(p.total)} complained (${rate})`;
  }
  if (typeof p.delivered === "number" && typeof p.total === "number") {
    const rate =
      typeof p.deliveryRate === "number" ? formatPercent(p.deliveryRate) : "";
    return `${formatNumber(p.delivered)} / ${formatNumber(p.total)} delivered (${rate})`;
  }
  if (typeof p.failures === "number") {
    const win =
      typeof p.windowMinutes === "number"
        ? ` in ${formatDuration(p.windowMinutes * 60)}`
        : "";
    return `${formatNumber(p.failures)} failed journeys${win}`;
  }
  return truncate(JSON.stringify(p), 96);
}

export function AlertsView() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<TabId>("rules");
  const [historyRuleFilter, setHistoryRuleFilter] = useState("");

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<AlertRule | null>(null);
  const [name, setName] = useState("");
  const [ruleType, setRuleType] = useState<AlertRuleType>(
    "bounce_rate_exceeded",
  );
  const [primaryThreshold, setPrimaryThreshold] = useState("5");
  const [windowMinutes, setWindowMinutes] = useState("60");
  const [channel, setChannel] = useState<AlertChannel>("slack");
  const [channelTarget, setChannelTarget] = useState("");
  const [cooldownMinutes, setCooldownMinutes] = useState("60");
  const [enabled, setEnabled] = useState(true);

  const [deleteTarget, setDeleteTarget] = useState<AlertRule | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const rulesQuery = useQuery({
    queryKey: qk.alertRules,
    queryFn: listAlertRules,
  });

  const historyQuery = useQuery({
    queryKey: qk.alertHistory(historyRuleFilter || undefined),
    queryFn: () =>
      listAlertHistory({ ruleId: historyRuleFilter || undefined, limit: 100 }),
  });

  const rules = rulesQuery.data?.rules ?? [];
  const history = historyQuery.data?.history ?? [];

  const ruleNameById = useMemo(() => {
    const map = new Map<string, AlertRule>();
    for (const r of rules) map.set(r.id, r);
    return map;
  }, [rules]);

  function openCreateDrawer() {
    setEditing(null);
    setName("");
    setRuleType("bounce_rate_exceeded");
    const defaults = defaultThresholdStrings("bounce_rate_exceeded");
    setPrimaryThreshold(defaults.primary);
    setWindowMinutes(defaults.windowMinutes);
    setChannel("slack");
    setChannelTarget("");
    setCooldownMinutes("60");
    setEnabled(true);
    setDrawerOpen(true);
  }

  function openEditDrawer(rule: AlertRule) {
    setEditing(rule);
    setName(rule.name);
    const knownType = RULE_TYPE_OPTIONS.some((o) => o.value === rule.type)
      ? (rule.type as AlertRuleType)
      : "bounce_rate_exceeded";
    setRuleType(knownType);
    const thr = thresholdToFormStrings(knownType, rule.threshold);
    setPrimaryThreshold(thr.primary);
    setWindowMinutes(thr.windowMinutes);
    const knownChannel = CHANNEL_OPTIONS.some((o) => o.value === rule.channel)
      ? (rule.channel as AlertChannel)
      : "webhook";
    setChannel(knownChannel);
    setChannelTarget(channelTargetValue(rule));
    setCooldownMinutes(String(rule.cooldownMinutes));
    setEnabled(rule.enabled);
    setDrawerOpen(true);
  }

  function closeDrawer() {
    setDrawerOpen(false);
    setEditing(null);
  }

  function handleRuleTypeChange(nextType: AlertRuleType) {
    setRuleType(nextType);
    const defaults = defaultThresholdStrings(nextType);
    setPrimaryThreshold(defaults.primary);
    setWindowMinutes(defaults.windowMinutes);
  }

  const parsedThreshold = formStringsToThreshold(
    ruleType,
    primaryThreshold,
    windowMinutes,
  );
  const parsedCooldown = Math.round(Number(cooldownMinutes));
  const cooldownValid = Number.isFinite(parsedCooldown) && parsedCooldown >= 1;
  const targetValid = isChannelTargetValid(channel, channelTarget);
  const canSave =
    name.trim().length > 0 &&
    parsedThreshold !== null &&
    cooldownValid &&
    targetValid;

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!parsedThreshold) {
        throw new Error("Invalid threshold values.");
      }
      const channelConfig = buildChannelConfig(channel, channelTarget);
      if (editing) {
        return updateAlertRule(editing.id, {
          name: name.trim(),
          threshold: parsedThreshold,
          channelConfig,
          enabled,
          cooldownMinutes: parsedCooldown,
        });
      }
      return createAlertRule({
        name: name.trim(),
        type: ruleType,
        threshold: parsedThreshold,
        channel,
        channelConfig,
        cooldownMinutes: parsedCooldown,
      });
    },
    onSuccess: () => {
      const wasEditing = editing !== null;
      closeDrawer();
      toast({
        title: wasEditing ? "Alert rule updated" : "Alert rule created",
      });
      void queryClient.invalidateQueries({ queryKey: qk.alertRules });
    },
    onError: (error) => {
      toast({
        variant: "error",
        title: editing
          ? "Could not update alert rule"
          : "Could not create alert rule",
        description:
          error instanceof ApiError ? error.message : "Unexpected error.",
      });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, nextEnabled }: { id: string; nextEnabled: boolean }) => {
      setTogglingId(id);
      return updateAlertRule(id, { enabled: nextEnabled });
    },
    onSuccess: (res) => {
      toast({
        title: res.rule.enabled ? "Alert rule enabled" : "Alert rule paused",
      });
      void queryClient.invalidateQueries({ queryKey: qk.alertRules });
    },
    onError: (error) => {
      toast({
        variant: "error",
        title: "Could not update rule",
        description:
          error instanceof ApiError ? error.message : "Unexpected error.",
      });
    },
    onSettled: () => setTogglingId(null),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteAlertRule(id),
    onSuccess: () => {
      toast({ title: "Alert rule deleted" });
      setDeleteTarget(null);
      void queryClient.invalidateQueries({ queryKey: qk.alertRules });
      void queryClient.invalidateQueries({ queryKey: ["alert-history"] });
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

  const activeTypeMeta = RULE_TYPE_OPTIONS.find((o) => o.value === ruleType);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Alerts"
        description="Automated operational rules for bounce spikes, complaints, delivery drops, and journey failures."
        action={
          <Button onClick={openCreateDrawer}>
            <Plus className="h-4 w-4" />
            New alert rule
          </Button>
        }
      />

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Alerts sections"
        className="flex flex-wrap items-center gap-1 border-b border-hairline-faint"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "rules"}
          onClick={() => setTab("rules")}
          className={cn(
            "inline-flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium transition-colors",
            tab === "rules"
              ? "border-accent text-white"
              : "border-transparent text-white/55 hover:text-white/85",
          )}
        >
          <BellRing className="h-4 w-4" />
          Rules
          <Badge variant="secondary" className="px-1.5 py-0 text-[11px]">
            {rules.length}
          </Badge>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "history"}
          onClick={() => setTab("history")}
          className={cn(
            "inline-flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium transition-colors",
            tab === "history"
              ? "border-accent text-white"
              : "border-transparent text-white/55 hover:text-white/85",
          )}
        >
          <History className="h-4 w-4" />
          Alert history
          <Badge variant="secondary" className="px-1.5 py-0 text-[11px]">
            {historyQuery.data?.total ?? history.length}
          </Badge>
        </button>
      </div>

      {tab === "rules" ? (
        rulesQuery.isPending ? (
          <TableSkeleton />
        ) : rulesQuery.isError ? (
          <ErrorState
            error={rulesQuery.error}
            onRetry={() => rulesQuery.refetch()}
          />
        ) : rules.length === 0 ? (
          <EmptyState
            icon={BellRing}
            title="No alert rules"
            description="Create a rule to notify Slack, email, or a webhook when delivery health degrades."
            action={
              <Button onClick={openCreateDrawer}>
                <Plus className="h-4 w-4" />
                New alert rule
              </Button>
            }
          />
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden rounded-lg border bg-white/[0.015] md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Rule</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Threshold</TableHead>
                    <TableHead>Channel</TableHead>
                    <TableHead>Cooldown</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Last fired</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rules.map((rule) => {
                    const target = channelTargetValue(rule);
                    return (
                      <TableRow key={rule.id}>
                        <TableCell className="font-medium text-white">
                          {rule.name}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="secondary"
                            className="whitespace-nowrap"
                          >
                            {RULE_TYPE_LABEL[rule.type] ?? rule.type}
                          </Badge>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-white/80">
                          {formatThresholdSummary(rule)}
                        </TableCell>
                        <TableCell className="max-w-[200px]">
                          <div className="flex flex-col gap-0.5">
                            <span className="text-xs font-medium capitalize text-white/80">
                              {rule.channel}
                            </span>
                            {target ? (
                              <span
                                className="truncate font-mono text-[11px] text-white/50"
                                title={target}
                              >
                                {target}
                              </span>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-white/60">
                          {formatDuration(rule.cooldownMinutes * 60)}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <Switch
                              checked={rule.enabled}
                              disabled={togglingId === rule.id}
                              aria-label={`Toggle alert rule ${rule.name}`}
                              onCheckedChange={(next) =>
                                toggleMutation.mutate({
                                  id: rule.id,
                                  nextEnabled: next,
                                })
                              }
                            />
                            <span className="text-xs text-white/60">
                              {rule.enabled ? "Active" : "Paused"}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell
                          className="whitespace-nowrap text-xs text-white/60"
                          title={formatDateTime(rule.lastFiredAt)}
                        >
                          {formatRelative(rule.lastFiredAt)}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => openEditDrawer(rule)}
                              aria-label={`Edit ${rule.name}`}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Edit
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setDeleteTarget(rule)}
                              aria-label={`Delete ${rule.name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-accent" />
                              Delete
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {/* Mobile stacked cards */}
            <div className="space-y-3 md:hidden">
              {rules.map((rule) => {
                const target = channelTargetValue(rule);
                return (
                  <div
                    key={rule.id}
                    className="space-y-3 rounded-lg border border-hairline-faint bg-white/[0.02] p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="text-sm font-medium text-white">
                          {rule.name}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="secondary">
                            {RULE_TYPE_LABEL[rule.type] ?? rule.type}
                          </Badge>
                          <span className="text-xs text-white/75">
                            {formatThresholdSummary(rule)}
                          </span>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Switch
                          checked={rule.enabled}
                          disabled={togglingId === rule.id}
                          aria-label={`Toggle alert rule ${rule.name}`}
                          onCheckedChange={(next) =>
                            toggleMutation.mutate({
                              id: rule.id,
                              nextEnabled: next,
                            })
                          }
                        />
                      </div>
                    </div>

                    <div className="space-y-1 text-xs text-white/60">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-medium capitalize text-white/80">
                          {rule.channel}
                        </span>
                        <span className="text-white/35">·</span>
                        <span>
                          Cooldown {formatDuration(rule.cooldownMinutes * 60)}
                        </span>
                        <span className="text-white/35">·</span>
                        <span title={formatDateTime(rule.lastFiredAt)}>
                          Last fired: {formatRelative(rule.lastFiredAt)}
                        </span>
                      </div>
                      {target ? (
                        <div className="break-all font-mono text-[11px] text-white/45">
                          {target}
                        </div>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
                      <span className="text-xs text-white/55">
                        {rule.enabled ? "Active" : "Paused"}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openEditDrawer(rule)}
                          aria-label={`Edit ${rule.name}`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setDeleteTarget(rule)}
                          aria-label={`Delete ${rule.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-accent" />
                          Delete
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )
      ) : (
        <div className="space-y-4">
          <div className="flex max-w-xs flex-col gap-1.5">
            <Label htmlFor="alert-history-rule">Filter by rule</Label>
            <Select
              id="alert-history-rule"
              value={historyRuleFilter}
              onChange={(e) => setHistoryRuleFilter(e.target.value)}
            >
              <option value="">All rules</option>
              {rules.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          </div>

          {historyQuery.isPending ? (
            <TableSkeleton />
          ) : historyQuery.isError ? (
            <ErrorState
              error={historyQuery.error}
              onRetry={() => historyQuery.refetch()}
            />
          ) : history.length === 0 ? (
            <EmptyState
              icon={History}
              title="No alert history yet"
              description="Triggered alerts and their delivery status appear here."
            />
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden rounded-lg border bg-white/[0.015] md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Rule</TableHead>
                      <TableHead>Delivery</TableHead>
                      <TableHead>Details</TableHead>
                      <TableHead className="text-right">Fired</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {history.map((entry) => {
                      const rule = ruleNameById.get(entry.alertRuleId);
                      const failed = entry.deliveryStatus !== "sent";
                      return (
                        <TableRow key={entry.id}>
                          <TableCell className="font-medium text-white">
                            <div className="space-y-0.5">
                              <div>{rule?.name ?? entry.alertRuleId}</div>
                              {rule ? (
                                <div className="text-xs text-white/45">
                                  {RULE_TYPE_LABEL[rule.type] ?? rule.type} ·{" "}
                                  {rule.channel}
                                </div>
                              ) : null}
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={failed ? "destructive" : "outline"}
                              className={
                                failed
                                  ? undefined
                                  : "border-white/15 bg-white/[0.06] text-white/80"
                              }
                            >
                              {entry.deliveryStatus}
                            </Badge>
                          </TableCell>
                          <TableCell className="max-w-md text-xs text-white/75">
                            <div className="space-y-1">
                              <div>{formatHistoryPayload(entry)}</div>
                              {entry.error ? (
                                <div className="font-mono text-[11px] text-accent">
                                  {entry.error}
                                </div>
                              ) : null}
                            </div>
                          </TableCell>
                          <TableCell
                            className="whitespace-nowrap text-right text-xs text-white/60"
                            title={formatDateTime(entry.createdAt)}
                          >
                            {formatDateTime(entry.createdAt)}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              {/* Mobile stacked history cards */}
              <div className="space-y-3 md:hidden">
                {history.map((entry) => {
                  const rule = ruleNameById.get(entry.alertRuleId);
                  const failed = entry.deliveryStatus !== "sent";
                  return (
                    <div
                      key={entry.id}
                      className="space-y-2 rounded-lg border border-hairline-faint bg-white/[0.02] p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-sm font-medium text-white">
                            {rule?.name ?? entry.alertRuleId}
                          </div>
                          {rule ? (
                            <div className="text-xs text-white/45">
                              {RULE_TYPE_LABEL[rule.type] ?? rule.type} ·{" "}
                              {rule.channel}
                            </div>
                          ) : null}
                        </div>
                        <Badge
                          variant={failed ? "destructive" : "outline"}
                          className={
                            failed
                              ? undefined
                              : "border-white/15 bg-white/[0.06] text-white/80"
                          }
                        >
                          {entry.deliveryStatus}
                        </Badge>
                      </div>
                      <div className="text-xs text-white/75">
                        {formatHistoryPayload(entry)}
                      </div>
                      {entry.error ? (
                        <div className="break-all font-mono text-[11px] text-accent">
                          {entry.error}
                        </div>
                      ) : null}
                      <div className="text-[11px] text-white/45">
                        {formatDateTime(entry.createdAt)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* Create / Edit drawer */}
      <Drawer
        open={drawerOpen}
        onClose={closeDrawer}
        title={editing ? "Edit alert rule" : "New alert rule"}
        description={
          editing
            ? "Adjust the rule name, threshold, destination config, or cooldown."
            : "Monitor deliverability and journey health automatically."
        }
      >
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSave && !saveMutation.isPending) saveMutation.mutate();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="alert-name">Rule name</Label>
            <Input
              id="alert-name"
              required
              placeholder="Bounce rate spike"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="alert-type">Rule type</Label>
            <Select
              id="alert-type"
              value={ruleType}
              disabled={editing !== null}
              onChange={(e) =>
                handleRuleTypeChange(e.target.value as AlertRuleType)
              }
            >
              {RULE_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
            {activeTypeMeta ? (
              <p className="text-xs text-white/55">
                {activeTypeMeta.description}
              </p>
            ) : null}
          </div>

          {/* Threshold inputs tailored to rule type */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="alert-primary-threshold">
                {ruleType === "bounce_rate_exceeded"
                  ? "Max bounce rate (%)"
                  : ruleType === "high_complaint_rate"
                    ? "Max complaint rate (%)"
                    : ruleType === "delivery_issue"
                      ? "Min delivery rate (%)"
                      : "Failure count"}
              </Label>
              <Input
                id="alert-primary-threshold"
                type="number"
                step={ruleType === "journey_failure_spike" ? "1" : "0.1"}
                min={ruleType === "journey_failure_spike" ? "1" : "0.1"}
                max={ruleType === "journey_failure_spike" ? undefined : "100"}
                required
                value={primaryThreshold}
                onChange={(e) => setPrimaryThreshold(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="alert-window">Window (minutes)</Label>
              <Input
                id="alert-window"
                type="number"
                step="1"
                min="1"
                required
                value={windowMinutes}
                onChange={(e) => setWindowMinutes(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="alert-channel">Notification channel</Label>
            <Select
              id="alert-channel"
              value={channel}
              disabled={editing !== null}
              onChange={(e) => {
                setChannel(e.target.value as AlertChannel);
                setChannelTarget("");
              }}
            >
              {CHANNEL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="alert-channel-target">
              {channel === "email"
                ? "Recipient email"
                : channel === "slack"
                  ? "Slack incoming webhook URL"
                  : "Webhook URL"}
            </Label>
            <Input
              id="alert-channel-target"
              type={channel === "email" ? "email" : "url"}
              required
              placeholder={
                channel === "email"
                  ? "ops@example.com"
                  : channel === "slack"
                    ? "https://hooks.slack.com/services/…"
                    : "https://api.example.com/alerts"
              }
              value={channelTarget}
              onChange={(e) => setChannelTarget(e.target.value)}
            />
            {channelTarget.trim() && !targetValid ? (
              <p className="text-xs text-accent">
                {channel === "email"
                  ? "Enter a valid email address."
                  : "Enter a valid http:// or https:// URL."}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="alert-cooldown">Cooldown (minutes)</Label>
            <Input
              id="alert-cooldown"
              type="number"
              step="1"
              min="1"
              required
              value={cooldownMinutes}
              onChange={(e) => setCooldownMinutes(e.target.value)}
            />
            <p className="text-xs text-white/55">
              Minimum time between consecutive alerts for this rule.
            </p>
          </div>

          {editing ? (
            <div className="flex items-center justify-between rounded-md border border-hairline-faint bg-white/[0.02] px-4 py-3">
              <div className="space-y-0.5">
                <span className="text-sm font-medium text-white">Enabled</span>
                <p className="text-xs text-white/55">
                  Evaluate this rule on every scheduled check.
                </p>
              </div>
              <Switch
                checked={enabled}
                onCheckedChange={setEnabled}
                aria-label="Enable alert rule"
              />
            </div>
          ) : null}

          <div className="flex justify-end gap-2 border-t border-hairline-faint pt-4">
            <Button type="button" variant="outline" onClick={closeDrawer}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSave || saveMutation.isPending}>
              {saveMutation.isPending
                ? "Saving…"
                : editing
                  ? "Save changes"
                  : "Create rule"}
            </Button>
          </div>
        </form>
      </Drawer>

      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
        title="Delete this alert rule?"
        description={
          deleteTarget
            ? `"${deleteTarget.name}" will stop evaluating and will be removed permanently.`
            : undefined
        }
        confirmLabel="Delete"
        destructive
        loading={deleteMutation.isPending}
      />
    </div>
  );
}
