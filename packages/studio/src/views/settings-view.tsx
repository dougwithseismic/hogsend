import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, KeyRound, Plus, RefreshCw } from "lucide-react";
import { useState } from "react";
import {
  EmptyState,
  ErrorState,
  PageHeader,
  TableSkeleton,
} from "@/components/states";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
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
  type ApiKey,
  type CreatedApiKey,
  createApiKey,
  deleteFxSetting,
  type FxSettingState,
  getFxSetting,
  listApiKeys,
  putFxSetting,
  qk,
  type RotatedApiKey,
  revokeApiKey,
  rotateApiKey,
} from "@/lib/admin-api";
import { ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";

type Scope = "read" | "journey-admin" | "full-admin";
const SCOPES: Scope[] = ["read", "journey-admin", "full-admin"];

const GRACE_PERIOD_OPTIONS: Array<{ seconds: number; label: string }> = [
  { seconds: 0, label: "Immediate (expire old key now)" },
  { seconds: 3600, label: "1 hour" },
  { seconds: 86400, label: "24 hours (default)" },
  { seconds: 604800, label: "7 days" },
];

type RevealedKey = {
  key: string;
  title: string;
  description: string;
  rotatedFromExpiresAt?: string;
  rotatedImmediately?: boolean;
};

// ~20 majors — the reporting currencies the dropdown offers. Anything more
// exotic stays configurable via env/API; the card is the common path.
const MAJOR_CURRENCIES = [
  "USD",
  "EUR",
  "GBP",
  "JPY",
  "CNY",
  "AUD",
  "CAD",
  "CHF",
  "INR",
  "SEK",
  "NOK",
  "DKK",
  "NZD",
  "SGD",
  "HKD",
  "KRW",
  "BRL",
  "MXN",
  "ZAR",
  "PLN",
];

// Browser-locale region → that region's major currency, for the dropdown's
// initial SUGGESTION only — a suggestion is never saved until the operator
// clicks Save.
const REGION_CURRENCY: Record<string, string> = {
  US: "USD",
  GB: "GBP",
  JP: "JPY",
  CN: "CNY",
  AU: "AUD",
  CA: "CAD",
  CH: "CHF",
  IN: "INR",
  SE: "SEK",
  NO: "NOK",
  DK: "DKK",
  NZ: "NZD",
  SG: "SGD",
  HK: "HKD",
  KR: "KRW",
  BR: "BRL",
  MX: "MXN",
  ZA: "ZAR",
  PL: "PLN",
  // Eurozone regions that resolve to the same major.
  AT: "EUR",
  BE: "EUR",
  DE: "EUR",
  ES: "EUR",
  FI: "EUR",
  FR: "EUR",
  GR: "EUR",
  IE: "EUR",
  IT: "EUR",
  NL: "EUR",
  PT: "EUR",
};

function suggestedCurrency(): string {
  try {
    const region = new Intl.Locale(navigator.language).region;
    return (region && REGION_CURRENCY[region]) || "USD";
  } catch {
    return "USD";
  }
}

/** Where the effective base comes from, in the operator's terms. */
function fxSourceLabel(state: FxSettingState): string {
  if (state.setting) {
    return state.setting.baseCurrency === null
      ? "turned off here — overrides the env default"
      : "set here";
  }
  return state.env.baseCurrency !== null
    ? "from the BASE_CURRENCY environment variable"
    : "not configured";
}

function CurrencyCard() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: qk.fxSetting, queryFn: getFxSetting });

  // null = untouched: the dropdown shows the effective base when one is set,
  // else the locale-derived suggestion. Nothing persists until Save.
  const [selected, setSelected] = useState<string | null>(null);

  function applyResult(res: FxSettingState, title: string) {
    queryClient.setQueryData(qk.fxSetting, res);
    setSelected(null);
    // Group revenue views render through the lens — refresh them.
    void queryClient.invalidateQueries({ queryKey: ["groups"] });
    void queryClient.invalidateQueries({ queryKey: ["group"] });
    toast({ title });
  }

  function onError(error: unknown) {
    toast({
      variant: "error",
      title: "Could not update currency",
      description:
        error instanceof ApiError ? error.message : "Unexpected error.",
    });
  }

  const save = useMutation({
    mutationFn: (code: string) => putFxSetting(code),
    onSuccess: (res) => applyResult(res, "Base currency saved"),
    onError,
  });
  const turnOff = useMutation({
    mutationFn: () => putFxSetting(null),
    onSuccess: (res) => applyResult(res, "Currency conversion turned off"),
    onError,
  });
  const clear = useMutation({
    mutationFn: () => deleteFxSetting(),
    onSuccess: (res) =>
      applyResult(res, "Override cleared — using the env default"),
    onError,
  });

  const state = query.data;
  const effective = state?.effective.baseCurrency ?? null;
  const dropdownValue = selected ?? effective ?? suggestedCurrency();
  const busy = save.isPending || turnOff.isPending || clear.isPending;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Currency</CardTitle>
        <CardDescription>
          The reporting currency group revenue is converted into. Off = revenue
          shows per-currency only, never converted.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {query.isPending ? (
          <div className="space-y-2">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : query.isError ? (
          <ErrorState error={query.error} onRetry={() => query.refetch()} />
        ) : state ? (
          <>
            <div className="flex items-center gap-2 text-sm">
              {effective ? (
                <Badge
                  variant="outline"
                  className="border-white/15 bg-white/[0.06] text-white/80"
                >
                  {effective}
                </Badge>
              ) : (
                <Badge variant="secondary">Off</Badge>
              )}
              <span className="text-white/60">{fxSourceLabel(state)}</span>
            </div>

            {/* Rate-source status. `servesEffectiveBase: false` with a base
                set = the honesty rule refusing to mis-convert. */}
            {effective && state.provider === null ? (
              <p className="text-sm text-amber-400/90">
                No exchange-rate source is configured, so converted figures
                won't appear. Set FX_RATES (a rate sheet quoted in {effective})
                or FX_PROVIDER=frankfurter on the API.
              </p>
            ) : null}
            {effective &&
            state.provider &&
            !state.provider.servesEffectiveBase ? (
              <p className="text-sm text-amber-400/90">
                {state.provider.id === "static" ? (
                  <>
                    Your FX_RATES sheet is quoted in{" "}
                    {state.env.baseCurrency ?? "no base currency"} and can't
                    honestly convert into {effective}, so converted figures
                    won't appear. Re-quote the sheet in {effective} (and set
                    BASE_CURRENCY to match), or switch to
                    FX_PROVIDER=frankfurter, which re-bases automatically.
                  </>
                ) : (
                  <>
                    The {state.provider.id} rate source has no rates for{" "}
                    {effective}, so converted figures won't appear.
                  </>
                )}
              </p>
            ) : null}
            {effective && state.provider?.servesEffectiveBase ? (
              <p className="text-sm text-white/60">
                Rates from {state.provider.id}
                {state.provider.asOf ? `, as of ${state.provider.asOf}` : ""}.
              </p>
            ) : null}

            <div className="flex flex-wrap items-end gap-2">
              <div className="w-44 space-y-1.5">
                <Label htmlFor="fx-base-currency">Base currency</Label>
                <Select
                  id="fx-base-currency"
                  value={dropdownValue}
                  onChange={(e) => setSelected(e.target.value)}
                  disabled={busy}
                >
                  {MAJOR_CURRENCIES.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </Select>
              </div>
              <Button
                onClick={() => save.mutate(dropdownValue)}
                disabled={busy || dropdownValue === effective}
              >
                {save.isPending ? "Saving…" : "Save"}
              </Button>
              <Button
                variant="outline"
                onClick={() => turnOff.mutate()}
                disabled={
                  busy || (effective === null && state.setting !== null)
                }
              >
                {turnOff.isPending ? "Turning off…" : "Turn off"}
              </Button>
              {state.setting !== null ? (
                <Button
                  variant="outline"
                  onClick={() => clear.mutate()}
                  disabled={busy}
                >
                  {clear.isPending ? "Clearing…" : "Clear override"}
                </Button>
              ) : null}
            </div>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function SettingsView() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<Scope[]>(["read"]);
  const [revealedKey, setRevealedKey] = useState<RevealedKey | null>(null);
  const [rotateTarget, setRotateTarget] = useState<ApiKey | null>(null);
  const [gracePeriodSeconds, setGracePeriodSeconds] = useState<number>(86400);
  const [revokeTarget, setRevokeTarget] = useState<ApiKey | null>(null);

  const query = useQuery({ queryKey: qk.apiKeys, queryFn: listApiKeys });

  const create = useMutation({
    mutationFn: () => createApiKey({ name: name.trim(), scopes }),
    onSuccess: (res: CreatedApiKey) => {
      setCreateOpen(false);
      setName("");
      setScopes(["read"]);
      setRevealedKey({
        key: res.key,
        title: "API key created",
        description: "Copy this key now — it will not be shown again.",
      });
      void queryClient.invalidateQueries({ queryKey: qk.apiKeys });
    },
    onError: (error) => {
      toast({
        variant: "error",
        title: "Could not create key",
        description:
          error instanceof ApiError ? error.message : "Unexpected error.",
      });
    },
  });

  const rotate = useMutation({
    mutationFn: ({ id, grace }: { id: string; grace: number }) =>
      rotateApiKey(id, { gracePeriodSeconds: grace }),
    onSuccess: (res: RotatedApiKey, vars) => {
      setRotateTarget(null);
      setRevealedKey({
        key: res.key,
        title: "API key rotated",
        description:
          "Copy your replacement key now — it will not be shown again.",
        rotatedFromExpiresAt: res.rotatedFrom.expiresAt,
        rotatedImmediately: vars.grace === 0,
      });
      void queryClient.invalidateQueries({ queryKey: qk.apiKeys });
    },
    onError: (error) => {
      toast({
        variant: "error",
        title: "Rotation failed",
        description:
          error instanceof ApiError ? error.message : "Unexpected error.",
      });
    },
  });

  const revoke = useMutation({
    mutationFn: (id: string) => revokeApiKey(id),
    onSuccess: () => {
      toast({ title: "API key revoked" });
      setRevokeTarget(null);
      void queryClient.invalidateQueries({ queryKey: qk.apiKeys });
    },
    onError: (error) => {
      toast({
        variant: "error",
        title: "Revoke failed",
        description:
          error instanceof ApiError ? error.message : "Unexpected error.",
      });
      setRevokeTarget(null);
    },
  });

  function toggleScope(scope: Scope) {
    setScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  }

  async function copyKey(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast({ title: "Copied to clipboard" });
    } catch {
      toast({ variant: "error", title: "Copy failed" });
    }
  }

  const keys = query.data?.keys ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="API keys for programmatic access, and operator settings."
        action={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            New API key
          </Button>
        }
      />

      {query.isPending ? (
        <TableSkeleton />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : keys.length === 0 ? (
        <EmptyState
          icon={KeyRound}
          title="No API keys"
          description="Create a key to authenticate API and webhook requests."
        />
      ) : (
        <div className="rounded-lg border bg-white/[0.015]">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Prefix</TableHead>
                <TableHead>Scopes</TableHead>
                <TableHead>Last used</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {keys.map((key) => {
                const revoked = key.revokedAt !== null;
                return (
                  <TableRow key={key.id}>
                    <TableCell className="font-medium text-white">
                      {key.name}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-white/70">
                      {key.keyPrefix}…
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {key.scopes.map((s) => (
                          <Badge key={s} variant="secondary">
                            {s}
                          </Badge>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell className="text-white/60">
                      {formatDateTime(key.lastUsedAt)}
                    </TableCell>
                    <TableCell>
                      {revoked ? (
                        <Badge variant="destructive">Revoked</Badge>
                      ) : (
                        <div className="flex flex-col items-start gap-0.5">
                          <Badge
                            variant="outline"
                            className="border-white/15 bg-white/[0.06] text-white/80"
                          >
                            Active
                          </Badge>
                          {key.expiresAt ? (
                            <span className="text-[11px] text-amber-400/90">
                              Expires {formatDateTime(key.expiresAt)}
                            </span>
                          ) : null}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {!revoked ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setGracePeriodSeconds(86400);
                              setRotateTarget(key);
                            }}
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            Rotate
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setRevokeTarget(key)}
                          >
                            Revoke
                          </Button>
                        </div>
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <CurrencyCard />

      {/* Create dialog */}
      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create API key"
        description="Choose a descriptive name and the scopes this key needs."
        footer={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => create.mutate()}
              disabled={!name.trim() || scopes.length === 0 || create.isPending}
            >
              {create.isPending ? "Creating…" : "Create key"}
            </Button>
          </>
        }
      >
        <div className="space-y-1.5">
          <Label htmlFor="key-name">Name</Label>
          <Input
            id="key-name"
            placeholder="CI ingest key"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label>Scopes</Label>
          <div className="flex flex-col gap-2">
            {SCOPES.map((scope) => (
              <label
                key={scope}
                className="flex items-center gap-2 text-sm text-white/80"
                htmlFor={`scope-${scope}`}
              >
                <input
                  id={`scope-${scope}`}
                  type="checkbox"
                  className="h-4 w-4 rounded border-hairline-faint accent-accent"
                  checked={scopes.includes(scope)}
                  onChange={() => toggleScope(scope)}
                />
                {scope}
              </label>
            ))}
          </div>
        </div>
      </Dialog>

      {/* Rotate key dialog */}
      <Dialog
        open={rotateTarget !== null}
        onClose={() => setRotateTarget(null)}
        title="Rotate API key"
        description={
          rotateTarget
            ? `Mint a replacement for "${rotateTarget.name}" (${rotateTarget.keyPrefix}…) with the same scopes.`
            : undefined
        }
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setRotateTarget(null)}
              disabled={rotate.isPending}
            >
              Cancel
            </Button>
            <Button
              onClick={() =>
                rotateTarget &&
                rotate.mutate({
                  id: rotateTarget.id,
                  grace: gracePeriodSeconds,
                })
              }
              disabled={rotate.isPending}
            >
              {rotate.isPending ? "Rotating…" : "Rotate key"}
            </Button>
          </>
        }
      >
        <div className="space-y-1.5">
          <Label htmlFor="rotate-grace-period">
            Grace period for existing key
          </Label>
          <Select
            id="rotate-grace-period"
            value={String(gracePeriodSeconds)}
            onChange={(e) => setGracePeriodSeconds(Number(e.target.value))}
            disabled={rotate.isPending}
          >
            {GRACE_PERIOD_OPTIONS.map((opt) => (
              <option key={opt.seconds} value={String(opt.seconds)}>
                {opt.label}
              </option>
            ))}
          </Select>
          <p className="text-xs text-white/55">
            Running deployments keep working with the old key until the grace
            window ends.
          </p>
        </div>
      </Dialog>

      {/* One-time secret reveal (used for both Create and Rotate) */}
      <Dialog
        open={revealedKey !== null}
        onClose={() => setRevealedKey(null)}
        title={revealedKey?.title ?? "API key created"}
        description={revealedKey?.description}
        footer={<Button onClick={() => setRevealedKey(null)}>Done</Button>}
      >
        {revealedKey ? (
          <div className="space-y-3">
            <div className="space-y-2">
              <Label>Secret key</Label>
              <div className="flex items-center gap-2">
                <code className="flex-1 break-all rounded-md border border-hairline-faint bg-white/[0.04] px-3 py-2 font-mono text-xs text-white/90">
                  {revealedKey.key}
                </code>
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => copyKey(revealedKey.key)}
                  aria-label="Copy key"
                >
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
            </div>
            {revealedKey.rotatedFromExpiresAt ? (
              <div className="rounded-md border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
                {revealedKey.rotatedImmediately
                  ? "The previous key was expired immediately."
                  : `The previous key will stay active until ${formatDateTime(revealedKey.rotatedFromExpiresAt)}.`}
              </div>
            ) : null}
          </div>
        ) : null}
      </Dialog>

      <ConfirmDialog
        open={revokeTarget !== null}
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => revokeTarget && revoke.mutate(revokeTarget.id)}
        title="Revoke this API key?"
        description={
          revokeTarget
            ? `"${revokeTarget.name}" will stop working immediately. This cannot be undone.`
            : undefined
        }
        confirmLabel="Revoke"
        destructive
        loading={revoke.isPending}
      />
    </div>
  );
}
