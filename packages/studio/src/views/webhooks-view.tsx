import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Copy,
  KeyRound,
  Pencil,
  Plus,
  Send,
  Trash2,
  Webhook,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  EmptyState,
  ErrorState,
  PageHeader,
  TableSkeleton,
} from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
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
  createWebhook,
  deleteWebhook,
  listWebhooks,
  qk,
  rotateWebhookSecret,
  testWebhook,
  updateWebhook,
  WEBHOOK_EVENT_TYPES,
  type WebhookEndpoint,
  type WebhookEventType,
} from "@/lib/admin-api";
import { ApiError } from "@/lib/api";
import { formatDateTime, formatRelative } from "@/lib/format";

const DEFAULT_SELECTED_EVENTS: WebhookEventType[] = [
  "email.delivered",
  "email.bounced",
  "email.complained",
  "contact.unsubscribed",
];

type EventGroup = {
  prefix: string;
  label: string;
  events: WebhookEventType[];
};

const GROUP_LABELS: Record<string, string> = {
  contact: "Contacts",
  email: "Email",
  sms: "SMS",
  journey: "Journeys",
  bucket: "Buckets",
  link: "Links",
  funnel: "Funnels",
  deal: "Deals",
  group: "Groups",
  account: "Account links",
  referral: "Referrals",
  impact: "Impact",
};

const EVENT_GROUPS: EventGroup[] = (() => {
  const byPrefix = new Map<string, WebhookEventType[]>();
  for (const event of WEBHOOK_EVENT_TYPES) {
    const prefix = event.split(".")[0] ?? "other";
    const list = byPrefix.get(prefix) ?? [];
    list.push(event);
    byPrefix.set(prefix, list);
  }
  return Array.from(byPrefix.entries()).map(([prefix, events]) => ({
    prefix,
    label: GROUP_LABELS[prefix] ?? prefix,
    events,
  }));
})();

type RevealedSecret = {
  title: string;
  description: string;
  url: string;
  secret: string;
};

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function WebhooksView() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<WebhookEndpoint | null>(null);
  const [url, setUrl] = useState("");
  const [description, setDescription] = useState("");
  const [selectedEvents, setSelectedEvents] = useState<WebhookEventType[]>(
    DEFAULT_SELECTED_EVENTS,
  );
  const [enabled, setEnabled] = useState(true);
  const [eventSearch, setEventSearch] = useState("");

  const [revealedSecret, setRevealedSecret] = useState<RevealedSecret | null>(
    null,
  );
  const [rotateTarget, setRotateTarget] = useState<WebhookEndpoint | null>(
    null,
  );
  const [deleteTarget, setDeleteTarget] = useState<WebhookEndpoint | null>(
    null,
  );
  const [testingId, setTestingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: qk.webhooks,
    queryFn: listWebhooks,
  });

  function openCreateDrawer() {
    setEditing(null);
    setUrl("");
    setDescription("");
    setSelectedEvents(DEFAULT_SELECTED_EVENTS);
    setEnabled(true);
    setEventSearch("");
    setDrawerOpen(true);
  }

  function openEditDrawer(endpoint: WebhookEndpoint) {
    setEditing(endpoint);
    setUrl(endpoint.url);
    setDescription(endpoint.description ?? "");
    const known = endpoint.eventTypes.filter((e): e is WebhookEventType =>
      (WEBHOOK_EVENT_TYPES as readonly string[]).includes(e),
    );
    setSelectedEvents(known.length > 0 ? known : DEFAULT_SELECTED_EVENTS);
    setEnabled(endpoint.status === "enabled");
    setEventSearch("");
    setDrawerOpen(true);
  }

  function closeDrawer() {
    setDrawerOpen(false);
    setEditing(null);
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      const trimmedUrl = url.trim();
      const trimmedDesc = description.trim();
      if (editing) {
        return updateWebhook(editing.id, {
          url: trimmedUrl,
          description: trimmedDesc || null,
          eventTypes: selectedEvents,
          disabled: !enabled,
        });
      }
      return createWebhook({
        url: trimmedUrl,
        description: trimmedDesc || undefined,
        eventTypes: selectedEvents,
        disabled: !enabled,
      });
    },
    onSuccess: (res) => {
      const wasEditing = editing !== null;
      closeDrawer();
      void queryClient.invalidateQueries({ queryKey: qk.webhooks });
      if (!wasEditing && "secret" in res && typeof res.secret === "string") {
        setRevealedSecret({
          title: "Webhook endpoint created",
          description:
            "Copy this signing secret now — it will not be shown again.",
          url: res.url,
          secret: res.secret,
        });
      } else {
        toast({
          title: wasEditing ? "Webhook updated" : "Webhook created",
        });
      }
    },
    onError: (error) => {
      toast({
        variant: "error",
        title: editing
          ? "Could not update webhook"
          : "Could not create webhook",
        description:
          error instanceof ApiError ? error.message : "Unexpected error.",
      });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, disabled }: { id: string; disabled: boolean }) => {
      setTogglingId(id);
      return updateWebhook(id, { disabled });
    },
    onSuccess: (res) => {
      toast({
        title:
          res.status === "enabled" ? "Webhook enabled" : "Webhook disabled",
      });
      void queryClient.invalidateQueries({ queryKey: qk.webhooks });
    },
    onError: (error) => {
      toast({
        variant: "error",
        title: "Could not update status",
        description:
          error instanceof ApiError ? error.message : "Unexpected error.",
      });
    },
    onSettled: () => setTogglingId(null),
  });

  const testMutation = useMutation({
    mutationFn: (endpoint: WebhookEndpoint) => {
      setTestingId(endpoint.id);
      return testWebhook(endpoint.id);
    },
    onSuccess: (_res, endpoint) => {
      toast({
        title: "Test event enqueued",
        description: `Sent webhook.test to ${endpoint.url}.`,
      });
      void queryClient.invalidateQueries({ queryKey: qk.webhooks });
    },
    onError: (error) => {
      toast({
        variant: "error",
        title: "Test fire failed",
        description:
          error instanceof ApiError ? error.message : "Unexpected error.",
      });
    },
    onSettled: () => setTestingId(null),
  });

  const rotateMutation = useMutation({
    mutationFn: (endpoint: WebhookEndpoint) => rotateWebhookSecret(endpoint.id),
    onSuccess: (res, endpoint) => {
      setRotateTarget(null);
      setRevealedSecret({
        title: "Signing secret rotated",
        description:
          "The previous secret stopped working immediately. Copy this new signing secret now — it will not be shown again.",
        url: endpoint.url,
        secret: res.secret,
      });
      void queryClient.invalidateQueries({ queryKey: qk.webhooks });
    },
    onError: (error) => {
      toast({
        variant: "error",
        title: "Could not rotate secret",
        description:
          error instanceof ApiError ? error.message : "Unexpected error.",
      });
      setRotateTarget(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteWebhook(id),
    onSuccess: () => {
      toast({ title: "Webhook deleted" });
      setDeleteTarget(null);
      void queryClient.invalidateQueries({ queryKey: qk.webhooks });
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

  const filteredGroups = useMemo(() => {
    const q = eventSearch.trim().toLowerCase();
    if (!q) return EVENT_GROUPS;
    return EVENT_GROUPS.map((group) => ({
      ...group,
      events: group.events.filter(
        (ev) =>
          ev.toLowerCase().includes(q) || group.label.toLowerCase().includes(q),
      ),
    })).filter((g) => g.events.length > 0);
  }, [eventSearch]);

  function toggleEvent(event: WebhookEventType) {
    setSelectedEvents((prev) =>
      prev.includes(event) ? prev.filter((e) => e !== event) : [...prev, event],
    );
  }

  function toggleGroup(events: WebhookEventType[]) {
    const allSelected = events.every((e) => selectedEvents.includes(e));
    setSelectedEvents((prev) => {
      if (allSelected) {
        return prev.filter((e) => !events.includes(e));
      }
      const next = new Set(prev);
      for (const e of events) next.add(e);
      return Array.from(next);
    });
  }

  async function copySecret(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast({ title: "Copied to clipboard" });
    } catch {
      toast({ variant: "error", title: "Copy failed" });
    }
  }

  const endpoints = query.data?.endpoints ?? [];
  const urlValid = isValidHttpUrl(url);
  const canSave =
    urlValid && selectedEvents.length > 0 && !saveMutation.isPending;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Webhooks"
        description="Outbound HMAC-signed webhook endpoints for contact, email, SMS, journey, and referral events."
        action={
          <Button onClick={openCreateDrawer}>
            <Plus className="h-4 w-4" />
            New webhook
          </Button>
        }
      />

      {query.isPending ? (
        <TableSkeleton />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : endpoints.length === 0 ? (
        <EmptyState
          icon={Webhook}
          title="No outbound webhooks"
          description="Register an HTTPS endpoint to receive signed Hogsend event deliveries in real time."
          action={
            <Button onClick={openCreateDrawer}>
              <Plus className="h-4 w-4" />
              New webhook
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
                  <TableHead>Endpoint</TableHead>
                  <TableHead>Kind</TableHead>
                  <TableHead>Events</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last delivery</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {endpoints.map((ep) => {
                  const isEnabled = ep.status === "enabled";
                  const isSigned = ep.kind === "webhook";
                  return (
                    <TableRow key={ep.id}>
                      <TableCell className="max-w-xs sm:max-w-md">
                        <div className="space-y-0.5">
                          <div className="truncate font-mono text-xs font-medium text-white">
                            {ep.url}
                          </div>
                          {ep.description ? (
                            <div className="truncate text-xs text-white/55">
                              {ep.description}
                            </div>
                          ) : null}
                          {ep.secretPrefix ? (
                            <div className="font-mono text-[11px] text-white/40">
                              {ep.secretPrefix}…
                            </div>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary">{ep.kind}</Badge>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          title={ep.eventTypes.join(", ")}
                          className="whitespace-nowrap"
                        >
                          {ep.eventTypes.length}{" "}
                          {ep.eventTypes.length === 1 ? "event" : "events"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={isEnabled}
                            disabled={togglingId === ep.id}
                            aria-label={`Toggle ${ep.url}`}
                            onCheckedChange={(next) =>
                              toggleMutation.mutate({
                                id: ep.id,
                                disabled: !next,
                              })
                            }
                          />
                          <span className="text-xs text-white/60">
                            {isEnabled ? "Enabled" : "Disabled"}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell
                        className="whitespace-nowrap text-xs text-white/60"
                        title={formatDateTime(ep.lastDeliveryAt)}
                      >
                        {formatRelative(ep.lastDeliveryAt)}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={testingId === ep.id}
                            onClick={() => testMutation.mutate(ep)}
                            aria-label={`Send test event to ${ep.url}`}
                          >
                            <Send className="h-3.5 w-3.5" />
                            {testingId === ep.id ? "Sending…" : "Test"}
                          </Button>
                          {isSigned ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setRotateTarget(ep)}
                              aria-label={`Rotate signing secret for ${ep.url}`}
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                              Rotate secret
                            </Button>
                          ) : null}
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openEditDrawer(ep)}
                            aria-label={`Edit ${ep.url}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setDeleteTarget(ep)}
                            aria-label={`Delete ${ep.url}`}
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
            {endpoints.map((ep) => {
              const isEnabled = ep.status === "enabled";
              const isSigned = ep.kind === "webhook";
              return (
                <div
                  key={ep.id}
                  className="space-y-3 rounded-lg border border-hairline-faint bg-white/[0.02] p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="break-all font-mono text-xs font-medium text-white">
                        {ep.url}
                      </div>
                      {ep.description ? (
                        <div className="text-xs text-white/55">
                          {ep.description}
                        </div>
                      ) : null}
                      {ep.secretPrefix ? (
                        <div className="font-mono text-[11px] text-white/40">
                          {ep.secretPrefix}…
                        </div>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Switch
                        checked={isEnabled}
                        disabled={togglingId === ep.id}
                        aria-label={`Toggle ${ep.url}`}
                        onCheckedChange={(next) =>
                          toggleMutation.mutate({
                            id: ep.id,
                            disabled: !next,
                          })
                        }
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-white/60">
                    <Badge variant="secondary">{ep.kind}</Badge>
                    <Badge variant="outline" title={ep.eventTypes.join(", ")}>
                      {ep.eventTypes.length}{" "}
                      {ep.eventTypes.length === 1 ? "event" : "events"}
                    </Badge>
                    <span>{isEnabled ? "Enabled" : "Disabled"}</span>
                    <span className="text-white/40">·</span>
                    <span title={formatDateTime(ep.lastDeliveryAt)}>
                      Last: {formatRelative(ep.lastDeliveryAt)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 border-t border-white/[0.06] pt-3">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={testingId === ep.id}
                      onClick={() => testMutation.mutate(ep)}
                      aria-label={`Send test event to ${ep.url}`}
                    >
                      <Send className="h-3.5 w-3.5" />
                      {testingId === ep.id ? "Sending…" : "Test"}
                    </Button>
                    {isSigned ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setRotateTarget(ep)}
                        aria-label={`Rotate signing secret for ${ep.url}`}
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        Rotate secret
                      </Button>
                    ) : null}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openEditDrawer(ep)}
                      aria-label={`Edit ${ep.url}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setDeleteTarget(ep)}
                      aria-label={`Delete ${ep.url}`}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-accent" />
                      Delete
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Create / Edit drawer */}
      <Drawer
        open={drawerOpen}
        onClose={closeDrawer}
        title={editing ? "Edit webhook endpoint" : "New webhook endpoint"}
        description={
          editing
            ? "Update the target URL, description, status, or subscribed events."
            : "Deliver signed Standard Webhooks payloads to your HTTPS endpoint."
        }
      >
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSave) saveMutation.mutate();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="wh-url">Endpoint URL</Label>
            <Input
              id="wh-url"
              type="url"
              required
              placeholder="https://api.example.com/webhooks/hogsend"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            {url.trim() && !urlValid ? (
              <p className="text-xs text-accent">
                Enter a valid http:// or https:// URL.
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="wh-desc">Description</Label>
            <Input
              id="wh-desc"
              placeholder="CRM sync, billing ledger, or internal worker"
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="flex items-center justify-between rounded-md border border-hairline-faint bg-white/[0.02] px-4 py-3">
            <div className="space-y-0.5">
              <span className="text-sm font-medium text-white">Enabled</span>
              <p className="text-xs text-white/55">
                Deliver subscribed events to this endpoint immediately.
              </p>
            </div>
            <Switch
              checked={enabled}
              onCheckedChange={setEnabled}
              aria-label="Enable webhook endpoint"
            />
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Label>Subscribed events</Label>
                <Badge variant="secondary">
                  {selectedEvents.length} / {WEBHOOK_EVENT_TYPES.length}
                </Badge>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSelectedEvents([...WEBHOOK_EVENT_TYPES])}
                >
                  Select all
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSelectedEvents([])}
                >
                  Clear
                </Button>
              </div>
            </div>

            <Input
              placeholder="Filter event types (e.g. email, referral, contact)…"
              aria-label="Filter webhook event types"
              value={eventSearch}
              onChange={(e) => setEventSearch(e.target.value)}
            />

            {selectedEvents.length === 0 ? (
              <p className="text-xs text-accent">
                Select at least one event type.
              </p>
            ) : null}

            <div className="max-h-80 space-y-3 overflow-y-auto rounded-md border border-hairline-faint bg-white/[0.015] p-3">
              {filteredGroups.length === 0 ? (
                <p className="py-4 text-center text-xs text-white/50">
                  No event types match “{eventSearch}”.
                </p>
              ) : (
                filteredGroups.map((group) => {
                  const allInGroup = group.events.every((e) =>
                    selectedEvents.includes(e),
                  );
                  return (
                    <div key={group.prefix} className="space-y-1.5">
                      <div className="flex items-center justify-between border-b border-white/[0.06] pb-1">
                        <span className="text-xs font-medium text-white/75">
                          {group.label}
                        </span>
                        <button
                          type="button"
                          className="text-[11px] text-white/50 transition-colors hover:text-white"
                          onClick={() => toggleGroup(group.events)}
                        >
                          {allInGroup ? "Clear group" : "Select group"}
                        </button>
                      </div>
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {group.events.map((event) => {
                          const checked = selectedEvents.includes(event);
                          return (
                            <label
                              key={event}
                              htmlFor={`wh-ev-${event}`}
                              className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs text-white/80 hover:bg-white/[0.04]"
                            >
                              <input
                                id={`wh-ev-${event}`}
                                type="checkbox"
                                className="h-3.5 w-3.5 rounded border-hairline-faint accent-accent"
                                checked={checked}
                                onChange={() => toggleEvent(event)}
                              />
                              <span className="truncate font-mono">
                                {event}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-hairline-faint pt-4">
            <Button type="button" variant="outline" onClick={closeDrawer}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSave}>
              {saveMutation.isPending
                ? "Saving…"
                : editing
                  ? "Save changes"
                  : "Create webhook"}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* One-time signing secret reveal dialog */}
      <Dialog
        open={revealedSecret !== null}
        onClose={() => setRevealedSecret(null)}
        title={revealedSecret?.title ?? "Signing secret"}
        description={revealedSecret?.description}
        footer={<Button onClick={() => setRevealedSecret(null)}>Done</Button>}
      >
        {revealedSecret ? (
          <div className="space-y-3">
            <div className="text-xs text-white/55">
              Endpoint:{" "}
              <span className="break-all font-mono text-white/80">
                {revealedSecret.url}
              </span>
            </div>
            <div className="space-y-1.5">
              <Label>Signing secret (Standard Webhooks HMAC-SHA256)</Label>
              <div className="flex items-center gap-2">
                <code className="flex-1 break-all rounded-md border border-hairline-faint bg-white/[0.04] px-3 py-2 font-mono text-xs text-white/90">
                  {revealedSecret.secret}
                </code>
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => copySecret(revealedSecret.secret)}
                  aria-label="Copy signing secret"
                >
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </Dialog>

      {/* Rotate signing secret confirm */}
      <ConfirmDialog
        open={rotateTarget !== null}
        onClose={() => setRotateTarget(null)}
        onConfirm={() => rotateTarget && rotateMutation.mutate(rotateTarget)}
        title="Rotate signing secret?"
        description={
          rotateTarget
            ? `A new whsec_ signing secret will be generated for ${rotateTarget.url}. The previous secret stops working immediately (hard cutover).`
            : undefined
        }
        confirmLabel="Rotate secret"
        destructive
        loading={rotateMutation.isPending}
      />

      {/* Delete webhook confirm */}
      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
        title="Delete this webhook endpoint?"
        description={
          deleteTarget
            ? `Events will no longer be delivered to ${deleteTarget.url}, and its delivery log will be removed.`
            : undefined
        }
        confirmLabel="Delete"
        destructive
        loading={deleteMutation.isPending}
      />
    </div>
  );
}
