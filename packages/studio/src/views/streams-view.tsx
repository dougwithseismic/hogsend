import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  Activity,
  Check,
  Code2,
  Copy,
  Globe,
  KeyRound,
  Layers,
  Pencil,
  Plus,
  Radio,
  Search,
  Server,
  Smartphone,
  Trash2,
  Users,
  Webhook,
} from "lucide-react";
import { useMemo, useState } from "react";
import { StatCard } from "@/components/stat-card";
import {
  CardsSkeleton,
  EmptyState,
  ErrorState,
  PageHeader,
} from "@/components/states";
import { useStreamScope } from "@/components/streams/stream-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import {
  archiveStream,
  createStream,
  getStreamsOverview,
  type MintedStreamKey,
  mintStreamKey,
  qk,
  type StreamHealth,
  type StreamKind,
  type StreamOverviewItem,
  updateStream,
} from "@/lib/admin-api";
import { ApiError } from "@/lib/api";
import { config } from "@/lib/config";
import { formatNumber, formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";

const STREAM_COLORS = [
  "#f64838",
  "#3b82f6",
  "#10b981",
  "#f59e0b",
  "#8b5cf6",
  "#ec4899",
  "#06b6d4",
  "#84cc16",
] as const;

const KIND_META: Record<StreamKind, { label: string; icon: typeof Globe }> = {
  web: { label: "Web app", icon: Globe },
  mobile: { label: "Mobile", icon: Smartphone },
  backend: { label: "Backend", icon: Server },
  webhook: { label: "Webhook", icon: Webhook },
};

const HEALTH_META: Record<
  StreamHealth,
  { label: string; dotClass: string; textClass: string }
> = {
  live: {
    label: "Live",
    dotClass: "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]",
    textClass: "text-emerald-300",
  },
  quiet: {
    label: "Quiet",
    dotClass: "bg-amber-400",
    textClass: "text-amber-300",
  },
  idle: {
    label: "Idle",
    dotClass: "bg-white/30",
    textClass: "text-white/50",
  },
  waiting: {
    label: "Waiting for events",
    dotClass: "bg-white/20",
    textClass: "text-white/45",
  },
};

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

function resolveApiPublicUrl(): string {
  if (config.baseUrl?.startsWith("http")) {
    return config.baseUrl.replace(/\/+$/, "");
  }
  if (typeof window !== "undefined") {
    return window.location.origin;
  }
  return "https://api.yourdomain.com";
}

function CopyButton({
  text,
  label = "Copy",
}: {
  text: string;
  label?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1800);
        });
      }}
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 text-emerald-400" />
      ) : (
        <Copy className="h-3.5 w-3.5" />
      )}
      {copied ? "Copied" : label}
    </Button>
  );
}

function StreamFormDrawer({
  open,
  stream,
  onClose,
}: {
  open: boolean;
  stream: StreamOverviewItem | null;
  onClose: () => void;
}) {
  const isEdit = stream !== null;
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [name, setName] = useState(stream?.name ?? "");
  const [slug, setSlug] = useState(stream?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(isEdit);
  const [kind, setKind] = useState<StreamKind>(stream?.kind ?? "web");
  const [color, setColor] = useState<string>(stream?.color ?? STREAM_COLORS[0]);
  const [description, setDescription] = useState(stream?.description ?? "");
  const [originsText, setOriginsText] = useState(
    (stream?.origins ?? []).join("\n"),
  );
  const [confirmArchive, setConfirmArchive] = useState(false);

  const saveMutation = useMutation({
    mutationFn: () => {
      const origins = originsText
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const payload = {
        name: name.trim(),
        slug: slug.trim().toLowerCase(),
        description: description.trim() || null,
        kind,
        origins,
        color,
      };
      return isEdit ? updateStream(stream.id, payload) : createStream(payload);
    },
    onSuccess: (res) => {
      toast({
        title: isEdit ? "Stream updated" : "Stream created",
        description: `${res.stream.name} is ready.`,
      });
      void queryClient.invalidateQueries({ queryKey: qk.streams });
      void queryClient.invalidateQueries({ queryKey: qk.streamsOverview });
      onClose();
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: isEdit ? "Could not update stream" : "Could not create stream",
        description:
          err instanceof ApiError ? err.message : "Check the fields and retry.",
      });
    },
  });

  const archiveMutation = useMutation({
    mutationFn: () => archiveStream(stream?.id as string),
    onSuccess: () => {
      toast({
        title: "Stream archived",
        description: "Historical events remain intact; the slug is now free.",
      });
      void queryClient.invalidateQueries({ queryKey: qk.streams });
      void queryClient.invalidateQueries({ queryKey: qk.streamsOverview });
      setConfirmArchive(false);
      onClose();
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Archive failed",
        description:
          err instanceof ApiError ? err.message : "Unexpected error.",
      });
      setConfirmArchive(false);
    },
  });

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        title={isEdit ? `Edit ${stream.name}` : "Connect a new stream"}
        description="Connect a web app, site, mobile app, or backend service into your unified People & Groups graph."
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="stream-name">Stream name</Label>
            <Input
              id="stream-name"
              placeholder="e.g. Marketing Site, Forgeline Web App"
              value={name}
              onChange={(e) => {
                const next = e.target.value;
                setName(next);
                if (!slugTouched) setSlug(slugify(next));
              }}
              required
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="stream-slug">Slug</Label>
              <Input
                id="stream-slug"
                placeholder="marketing-site"
                className="font-mono"
                value={slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(e.target.value.toLowerCase());
                }}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="stream-kind">Kind</Label>
              <Select
                id="stream-kind"
                value={kind}
                onChange={(e) => setKind(e.target.value as StreamKind)}
              >
                <option value="web">Web app / site</option>
                <option value="mobile">Mobile app</option>
                <option value="backend">Backend service</option>
                <option value="webhook">Webhook source</option>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Accent colour</Label>
            <div className="flex flex-wrap gap-2">
              {STREAM_COLORS.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  aria-label={`Select colour ${swatch}`}
                  onClick={() => setColor(swatch)}
                  className={cn(
                    "h-7 w-7 rounded-full border-2 transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                    color === swatch
                      ? "border-white scale-105"
                      : "border-transparent",
                  )}
                  style={{ backgroundColor: swatch }}
                />
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="stream-origins">
              Allowed browser origins (one per line)
            </Label>
            <textarea
              id="stream-origins"
              rows={3}
              placeholder={
                "https://app.yourdomain.com\nhttps://www.yourdomain.com"
              }
              value={originsText}
              onChange={(e) => setOriginsText(e.target.value)}
              className="w-full rounded-md border border-hairline bg-ink px-3 py-2 font-mono text-sm text-white placeholder:text-white/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
            <p className="text-xs text-white/45">
              Used to auto-configure publishable browser keys and to auto-route
              a shared universal script across your sites.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="stream-desc">Description (optional)</Label>
            <Input
              id="stream-desc"
              placeholder="What product or surface does this stream track?"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-hairline-faint pt-4">
            {isEdit ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-red-400 hover:bg-red-500/10 hover:text-red-300"
                onClick={() => setConfirmArchive(true)}
              >
                <Trash2 className="h-4 w-4" />
                Archive
              </Button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  saveMutation.isPending || !name.trim() || !slug.trim()
                }
              >
                {saveMutation.isPending
                  ? "Saving…"
                  : isEdit
                    ? "Save stream"
                    : "Create stream"}
              </Button>
            </div>
          </div>
        </form>
      </Drawer>

      <ConfirmDialog
        open={confirmArchive}
        onClose={() => setConfirmArchive(false)}
        onConfirm={() => archiveMutation.mutate()}
        title={`Archive "${stream?.name ?? ""}"?`}
        description="Existing events and contacts stay intact. You can reuse this slug later for a new stream."
        confirmLabel="Archive stream"
        destructive
        loading={archiveMutation.isPending}
      />
    </>
  );
}

function SnippetDialog({
  stream,
  onClose,
}: {
  stream: StreamOverviewItem | null;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [minted, setMinted] = useState<MintedStreamKey | null>(null);
  const [mode, setMode] = useState<"script" | "npm">("script");

  const mintMutation = useMutation({
    mutationFn: (publishable: boolean) =>
      mintStreamKey(stream?.id as string, { publishable }),
    onSuccess: (res) => {
      setMinted(res);
      toast({
        title: "Stream key minted",
        description: "Copy it now — the raw key is only shown once.",
      });
      void queryClient.invalidateQueries({ queryKey: qk.streamsOverview });
      void queryClient.invalidateQueries({ queryKey: qk.apiKeys });
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not mint key",
        description:
          err instanceof ApiError ? err.message : "Unexpected error.",
      });
    },
  });

  if (!stream) return null;

  const apiUrl = resolveApiPublicUrl();
  const keyPlaceholder = minted?.key ?? "pk_live_YOUR_STREAM_KEY";
  const scriptSnippet = `<script
  src="${apiUrl}/hogsend.js"
  data-api-url="${apiUrl}"
  data-key="${keyPlaceholder}"
  data-stream="${stream.slug}"
  defer
></script>`;

  const npmSnippet = `import { createHogsend } from "@hogsend/js";

export const hogsend = createHogsend({
  apiUrl: "${apiUrl}",
  publishableKey: "${keyPlaceholder}",
});

hogsend.capture("page.viewed", { stream: "${stream.slug}" });`;

  const activeSnippet = mode === "script" ? scriptSnippet : npmSnippet;

  return (
    <Dialog
      open={stream !== null}
      onClose={() => {
        setMinted(null);
        onClose();
      }}
      title={`Install ${stream.name}`}
      description={`Drop this into ${stream.origins[0] ?? stream.name} to stream events into your unified People & Groups graph.`}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-hairline-faint bg-white/[0.02] p-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-white">
              Stream-bound publishable key
            </p>
            <p className="text-xs text-white/50">
              {stream.origins.length > 0
                ? `Origin-locked to ${stream.origins.join(", ")}`
                : "Add an origin in Edit stream to mint a browser key, or mint a server key."}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {stream.origins.length > 0 ? (
              <Button
                size="sm"
                onClick={() => mintMutation.mutate(true)}
                disabled={mintMutation.isPending}
              >
                <KeyRound className="h-3.5 w-3.5" />
                {mintMutation.isPending ? "Minting…" : "Mint browser key"}
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                onClick={() => mintMutation.mutate(false)}
                disabled={mintMutation.isPending}
              >
                <KeyRound className="h-3.5 w-3.5" />
                Mint server key
              </Button>
            )}
          </div>
        </div>

        {minted ? (
          <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">New key created (shown once)</span>
              <CopyButton text={minted.key} label="Copy key" />
            </div>
            <p className="mt-1.5 break-all font-mono text-white">
              {minted.key}
            </p>
          </div>
        ) : null}

        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex rounded-md border border-hairline-faint bg-white/[0.02] p-0.5">
            <button
              type="button"
              onClick={() => setMode("script")}
              className={cn(
                "rounded px-2.5 py-1 text-xs font-medium transition-colors",
                mode === "script"
                  ? "bg-white/10 text-white"
                  : "text-white/55 hover:text-white",
              )}
            >
              HTML snippet
            </button>
            <button
              type="button"
              onClick={() => setMode("npm")}
              className={cn(
                "rounded px-2.5 py-1 text-xs font-medium transition-colors",
                mode === "npm"
                  ? "bg-white/10 text-white"
                  : "text-white/55 hover:text-white",
              )}
            >
              @hogsend/js
            </button>
          </div>
          <CopyButton text={activeSnippet} label="Copy snippet" />
        </div>

        <pre className="overflow-x-auto rounded-md border border-hairline-faint bg-ink p-3 font-mono text-xs leading-relaxed text-white/85">
          {activeSnippet}
        </pre>
      </div>
    </Dialog>
  );
}

export function StreamsView() {
  const navigate = useNavigate();
  const { selectedStreamId, setSelectedStreamId } = useStreamScope();
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState<string>("all");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<StreamOverviewItem | null>(null);
  const [snippetStream, setSnippetStream] = useState<StreamOverviewItem | null>(
    null,
  );

  const overviewQuery = useQuery({
    queryKey: qk.streamsOverview,
    queryFn: getStreamsOverview,
    refetchInterval: 30_000,
  });

  const filtered = useMemo(() => {
    const items = overviewQuery.data?.streams ?? [];
    const q = search.trim().toLowerCase();
    return items.filter((s) => {
      if (kindFilter !== "all" && s.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.slug.toLowerCase().includes(q) ||
        s.origins.some((o) => o.toLowerCase().includes(q))
      );
    });
  }, [overviewQuery.data?.streams, search, kindFilter]);

  const totals = overviewQuery.data?.totals;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Streams"
        description="Monitor every connected web app, site, and service streaming into one unified People & Groups graph."
        action={
          <Button
            size="sm"
            onClick={() => {
              setEditing(null);
              setDrawerOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            New stream
          </Button>
        }
      />

      {overviewQuery.isPending ? (
        <CardsSkeleton count={4} />
      ) : overviewQuery.isError ? (
        <ErrorState
          error={overviewQuery.error}
          onRetry={() => overviewQuery.refetch()}
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Connected streams"
              value={formatNumber(totals?.streams ?? 0)}
              hint={`${totals?.liveStreams ?? 0} live in the last hour`}
              icon={Layers}
            />
            <StatCard
              label="Portfolio events (24h)"
              value={formatNumber(totals?.events24h ?? 0)}
              hint="Across all connected apps"
              icon={Activity}
            />
            <StatCard
              label="Portfolio events (7d)"
              value={formatNumber(totals?.events7d ?? 0)}
              icon={Radio}
            />
            <StatCard
              label="Active people (7d)"
              value={formatNumber(totals?.activeContacts7d ?? 0)}
              hint={`${formatNumber(totals?.activeContacts24h ?? 0)} active in 24h`}
              icon={Users}
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-full max-w-sm">
              <Search
                className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40"
                strokeWidth={1.5}
              />
              <Input
                placeholder="Filter by app name, slug, or domain…"
                className="pl-9"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Select
              aria-label="Filter by stream kind"
              className="w-40"
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value)}
            >
              <option value="all">All kinds</option>
              <option value="web">Web apps</option>
              <option value="mobile">Mobile</option>
              <option value="backend">Backend</option>
              <option value="webhook">Webhooks</option>
            </Select>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              title={
                (overviewQuery.data?.streams.length ?? 0) === 0
                  ? "No streams connected yet"
                  : "No streams match your filter"
              }
              description={
                (overviewQuery.data?.streams.length ?? 0) === 0
                  ? "Create a stream for each website or app you run to see all of your platforms side by side."
                  : "Try clearing the search or kind filter."
              }
              action={
                (overviewQuery.data?.streams.length ?? 0) === 0 ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      setEditing(null);
                      setDrawerOpen(true);
                    }}
                  >
                    <Plus className="h-4 w-4" />
                    Connect your first stream
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {filtered.map((stream) => {
                const kindInfo = KIND_META[stream.kind];
                const KindIcon = kindInfo.icon;
                const health = HEALTH_META[stream.health];
                const isFocused = selectedStreamId === stream.id;

                return (
                  <Card
                    key={stream.id}
                    className={cn(
                      "flex flex-col justify-between transition-colors",
                      isFocused ? "border-accent/60 bg-accent-tint/40" : "",
                    )}
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className="h-3 w-3 shrink-0 rounded-full"
                            style={{ backgroundColor: stream.color }}
                          />
                          <div className="min-w-0">
                            <CardTitle className="truncate text-base">
                              {stream.name}
                            </CardTitle>
                            <CardDescription className="truncate font-mono text-xs">
                              {stream.slug}
                            </CardDescription>
                          </div>
                        </div>
                        <Badge variant="outline" className="shrink-0 gap-1">
                          <KindIcon className="h-3 w-3" />
                          {kindInfo.label}
                        </Badge>
                      </div>

                      <div className="mt-2 flex items-center gap-2 text-xs">
                        <span
                          className={cn(
                            "h-2 w-2 rounded-full",
                            health.dotClass,
                          )}
                        />
                        <span className={health.textClass}>{health.label}</span>
                        {stream.lastEventAt ? (
                          <span className="text-white/40">
                            · last event {formatRelative(stream.lastEventAt)}
                          </span>
                        ) : null}
                      </div>

                      {stream.description ? (
                        <p className="mt-1.5 line-clamp-2 text-xs text-white/55">
                          {stream.description}
                        </p>
                      ) : null}
                    </CardHeader>

                    <CardContent className="space-y-4">
                      {stream.origins.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {stream.origins.slice(0, 3).map((origin) => (
                            <span
                              key={origin}
                              className="max-w-full truncate rounded border border-hairline-faint bg-white/[0.03] px-2 py-0.5 font-mono text-[11px] text-white/70"
                            >
                              {origin.replace(/^https?:\/\//, "")}
                            </span>
                          ))}
                          {stream.origins.length > 3 ? (
                            <span className="text-[11px] text-white/45">
                              +{stream.origins.length - 3} more
                            </span>
                          ) : null}
                        </div>
                      ) : null}

                      <div className="grid grid-cols-3 gap-2 rounded-md border border-hairline-faint bg-white/[0.02] p-2.5 text-center">
                        <div>
                          <p className="text-sm font-semibold text-white">
                            {formatNumber(stream.events24h)}
                          </p>
                          <p className="text-[11px] text-white/45">
                            Events 24h
                          </p>
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-white">
                            {formatNumber(stream.activeContacts7d)}
                          </p>
                          <p className="text-[11px] text-white/45">People 7d</p>
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-white">
                            {formatNumber(stream.keyCount)}
                          </p>
                          <p className="text-[11px] text-white/45">Keys</p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <Button
                          size="sm"
                          variant={isFocused ? "default" : "outline"}
                          onClick={() => {
                            if (isFocused) {
                              setSelectedStreamId(null);
                            } else {
                              setSelectedStreamId(stream.id);
                              void navigate({ to: "/events" });
                            }
                          }}
                        >
                          {isFocused ? "Focused (clear)" : "Focus stream"}
                        </Button>
                        <div className="flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setSnippetStream(stream)}
                            title="Install snippet & mint key"
                          >
                            <Code2 className="h-3.5 w-3.5" />
                            Snippet
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setEditing(stream);
                              setDrawerOpen(true);
                            }}
                            title="Edit stream"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}

      {drawerOpen ? (
        <StreamFormDrawer
          key={editing?.id ?? "new"}
          open={drawerOpen}
          stream={editing}
          onClose={() => {
            setDrawerOpen(false);
            setEditing(null);
          }}
        />
      ) : null}

      <SnippetDialog
        stream={snippetStream}
        onClose={() => setSnippetStream(null)}
      />
    </div>
  );
}
