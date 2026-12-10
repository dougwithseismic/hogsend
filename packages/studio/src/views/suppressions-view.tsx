import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Plus, Upload } from "lucide-react";
import { useMemo, useRef, useState } from "react";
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
  importSuppressions,
  listSuppressions,
  qk,
  type Suppression,
  type SuppressionReason,
  updateContactPreferences,
} from "@/lib/admin-api";
import { ApiError } from "@/lib/api";
import { formatDateTime, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

const TYPES = [
  { value: "", label: "All" },
  { value: "bounced", label: "Bounced" },
  { value: "unsubscribed", label: "Unsubscribed" },
  { value: "complained", label: "Complained" },
];

const REASONS: Array<{ value: SuppressionReason; label: string }> = [
  { value: "unsubscribed", label: "Unsubscribed" },
  { value: "bounced", label: "Bounced" },
  { value: "complained", label: "Complained" },
];

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type ImportTab = "single" | "bulk";

/**
 * Normalize either a headered CSV (`email,reason\n...`) or a plain
 * one-email-per-line paste into valid CSV with an `email` header column as
 * required by `POST /v1/admin/suppressions/import`.
 */
function prepareCsvImport(
  raw: string,
  defaultReason: SuppressionReason,
): { csv: string; rowCount: number } {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return { csv: "", rowCount: 0 };

  const firstCols = (lines[0] ?? "")
    .split(",")
    .map((c) => c.trim().toLowerCase());
  const hasHeader = firstCols.includes("email");

  if (hasHeader) {
    return {
      csv: lines.join("\n"),
      rowCount: Math.max(0, lines.length - 1),
    };
  }

  const normalizedRows = lines.map((line) => {
    const parts = line.split(",").map((p) => p.trim());
    const email = parts[0] ?? "";
    const reason = parts[1] || defaultReason;
    return `${email},${reason}`;
  });
  return {
    csv: `email,reason\n${normalizedRows.join("\n")}`,
    rowCount: normalizedRows.length,
  };
}

function SuppressionTags({ row }: { row: Suppression }) {
  return (
    <div className="flex flex-wrap gap-1">
      {row.unsubscribedAll ? (
        <Badge variant="destructive">Unsubscribed</Badge>
      ) : null}
      {row.bounceCount > 0 ? (
        <Badge variant="secondary">
          {formatNumber(row.bounceCount)} bounce
        </Badge>
      ) : null}
      {row.suppressed && row.bounceCount === 0 && !row.unsubscribedAll ? (
        <Badge variant="destructive">Complained</Badge>
      ) : null}
      {row.suppressed && !row.unsubscribedAll && row.bounceCount > 0 ? (
        <Badge variant="destructive">Suppressed</Badge>
      ) : null}
    </div>
  );
}

export function SuppressionsView() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [type, setType] = useState("");
  const [target, setTarget] = useState<Suppression | null>(null);

  // Add / Import drawer state
  const [importOpen, setImportOpen] = useState(false);
  const [importTab, setImportTab] = useState<ImportTab>("single");
  const [singleEmail, setSingleEmail] = useState("");
  const [singleReason, setSingleReason] =
    useState<SuppressionReason>("unsubscribed");
  const [singleExternalId, setSingleExternalId] = useState("");
  const [bulkText, setBulkText] = useState("");
  const [bulkDefaultReason, setBulkDefaultReason] =
    useState<SuppressionReason>("unsubscribed");
  const [bulkFileName, setBulkFileName] = useState<string | undefined>(
    undefined,
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const query = useQuery({
    queryKey: qk.suppressions(type),
    queryFn: () => listSuppressions(type || undefined),
    placeholderData: keepPreviousData,
  });

  const unsuppress = useMutation({
    // The preferences route resolves a contact by id OR externalId; the
    // suppression's userId is the contact externalId.
    mutationFn: (row: Suppression) =>
      updateContactPreferences(row.userId, {
        suppressed: false,
        unsubscribedAll: false,
      }),
    onSuccess: () => {
      toast({
        title: "Recipient restored",
        description: "They can receive emails again.",
      });
      setTarget(null);
      void queryClient.invalidateQueries({ queryKey: ["suppressions"] });
    },
    onError: (error) => {
      toast({
        variant: "error",
        title: "Un-suppress failed",
        description:
          error instanceof ApiError ? error.message : "Unexpected error.",
      });
      setTarget(null);
    },
  });

  const bulkPrepared = useMemo(
    () => prepareCsvImport(bulkText, bulkDefaultReason),
    [bulkText, bulkDefaultReason],
  );

  const singleValid = EMAIL_REGEX.test(singleEmail.trim());
  const canSubmitImport =
    importTab === "single" ? singleValid : bulkPrepared.rowCount > 0;

  function openImportDrawer() {
    setSingleEmail("");
    setSingleReason("unsubscribed");
    setSingleExternalId("");
    setBulkText("");
    setBulkDefaultReason("unsubscribed");
    setBulkFileName(undefined);
    setImportOpen(true);
  }

  function closeImportDrawer() {
    setImportOpen(false);
  }

  const importMutation = useMutation({
    mutationFn: async () => {
      if (importTab === "single") {
        const email = singleEmail.trim().toLowerCase();
        const ext = singleExternalId.trim();
        const payload = [
          {
            email,
            reason: singleReason,
            ...(ext ? { externalId: ext } : {}),
          },
        ];
        const res = await importSuppressions({
          format: "json",
          data: JSON.stringify(payload),
        });
        return { res, count: 1 };
      }

      const res = await importSuppressions({
        format: "csv",
        data: bulkPrepared.csv,
        fileName: bulkFileName,
      });
      return { res, count: bulkPrepared.rowCount };
    },
    onSuccess: ({ res, count }) => {
      closeImportDrawer();
      toast({
        title:
          count === 1
            ? "Suppression added"
            : `Imported ${formatNumber(count)} suppressions`,
        description: `Job ${res.jobId} (${res.status}).`,
      });
      void queryClient.invalidateQueries({ queryKey: ["suppressions"] });
    },
    onError: (error) => {
      toast({
        variant: "error",
        title: "Import failed",
        description:
          error instanceof ApiError ? error.message : "Unexpected error.",
      });
    },
  });

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setBulkText(content);
      setBulkFileName(file.name);
    } catch {
      toast({ variant: "error", title: "Could not read file" });
    } finally {
      e.target.value = "";
    }
  }

  const rows = query.data?.suppressions ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Suppressions"
        description="Bounced, unsubscribed, and complained recipients."
        action={
          <Button onClick={openImportDrawer}>
            <Plus className="h-4 w-4" />
            Add / Import
          </Button>
        }
      />

      <div className="flex max-w-xs flex-col gap-1.5">
        <Label htmlFor="supp-type">Type</Label>
        <Select
          id="supp-type"
          value={type}
          onChange={(e) => setType(e.target.value)}
        >
          {TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </Select>
      </div>

      {query.isPending ? (
        <TableSkeleton />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No suppressions"
          description="Recipients who bounce, unsubscribe, or complain appear here."
          action={
            <Button onClick={openImportDrawer}>
              <Plus className="h-4 w-4" />
              Add / Import
            </Button>
          }
        />
      ) : (
        <div className="rounded-lg border bg-white/[0.015]">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Email</TableHead>
                <TableHead>User ID</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead className="text-right">Suppressed</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="font-medium text-white">
                    {row.email}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-white/70">
                    {row.userId}
                  </TableCell>
                  <TableCell>
                    <SuppressionTags row={row} />
                  </TableCell>
                  <TableCell className="text-right text-white/60">
                    {formatDateTime(row.suppressedAt)}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setTarget(row)}
                    >
                      Un-suppress
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Add / Import drawer */}
      <Drawer
        open={importOpen}
        onClose={closeImportDrawer}
        title="Add or import suppressions"
        description="Suppress an individual address or bulk-import a list of bounces, unsubscribes, or complaints."
      >
        <div className="space-y-5">
          <div
            role="tablist"
            aria-label="Suppression import mode"
            className="flex items-center gap-1 border-b border-hairline-faint"
          >
            <button
              type="button"
              role="tab"
              aria-selected={importTab === "single"}
              onClick={() => setImportTab("single")}
              className={cn(
                "border-b-2 px-3 py-2 text-sm font-medium transition-colors",
                importTab === "single"
                  ? "border-accent text-white"
                  : "border-transparent text-white/55 hover:text-white/85",
              )}
            >
              Single address
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={importTab === "bulk"}
              onClick={() => setImportTab("bulk")}
              className={cn(
                "border-b-2 px-3 py-2 text-sm font-medium transition-colors",
                importTab === "bulk"
                  ? "border-accent text-white"
                  : "border-transparent text-white/55 hover:text-white/85",
              )}
            >
              Bulk CSV
            </button>
          </div>

          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (canSubmitImport && !importMutation.isPending) {
                importMutation.mutate();
              }
            }}
          >
            {importTab === "single" ? (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="supp-single-email">Email address</Label>
                  <Input
                    id="supp-single-email"
                    type="email"
                    required
                    placeholder="user@example.com"
                    value={singleEmail}
                    onChange={(e) => setSingleEmail(e.target.value)}
                  />
                  {singleEmail.trim() && !singleValid ? (
                    <p className="text-xs text-accent">
                      Enter a valid email address.
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="supp-single-reason">Reason</Label>
                  <Select
                    id="supp-single-reason"
                    value={singleReason}
                    onChange={(e) =>
                      setSingleReason(e.target.value as SuppressionReason)
                    }
                  >
                    {REASONS.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="supp-single-ext">
                    External ID (optional)
                  </Label>
                  <Input
                    id="supp-single-ext"
                    placeholder="usr_12345"
                    value={singleExternalId}
                    onChange={(e) => setSingleExternalId(e.target.value)}
                  />
                </div>
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <Label htmlFor="supp-bulk-text">Emails or CSV rows</Label>
                    <p className="text-xs text-white/55">
                      Paste one email per line, or CSV with{" "}
                      <code className="font-mono text-white/75">
                        email,reason
                      </code>{" "}
                      headers.
                    </p>
                  </div>
                  <div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".csv,.txt,text/csv,text/plain"
                      className="hidden"
                      onChange={handleFileChange}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Upload .csv
                    </Button>
                  </div>
                </div>

                {bulkFileName ? (
                  <div className="flex items-center justify-between rounded-md border border-hairline-faint bg-white/[0.02] px-3 py-1.5 text-xs text-white/70">
                    <span className="truncate font-mono">{bulkFileName}</span>
                    <button
                      type="button"
                      className="text-white/50 hover:text-white"
                      onClick={() => {
                        setBulkFileName(undefined);
                        setBulkText("");
                      }}
                    >
                      Clear
                    </button>
                  </div>
                ) : null}

                <textarea
                  id="supp-bulk-text"
                  rows={8}
                  placeholder={
                    "email,reason\nalice@example.com,unsubscribed\nbob@example.com,bounced"
                  }
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  className="w-full rounded-md border border-hairline-faint bg-white/[0.03] px-3 py-2 font-mono text-xs text-white placeholder:text-white/35 focus:border-accent focus:outline-none"
                />

                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="w-48 space-y-1.5">
                    <Label htmlFor="supp-bulk-reason">
                      Default reason (if omitted)
                    </Label>
                    <Select
                      id="supp-bulk-reason"
                      value={bulkDefaultReason}
                      onChange={(e) =>
                        setBulkDefaultReason(
                          e.target.value as SuppressionReason,
                        )
                      }
                    >
                      {REASONS.map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <Badge variant="secondary">
                    {formatNumber(bulkPrepared.rowCount)}{" "}
                    {bulkPrepared.rowCount === 1 ? "row" : "rows"} detected
                  </Badge>
                </div>
              </>
            )}

            <div className="flex justify-end gap-2 border-t border-hairline-faint pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={closeImportDrawer}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={!canSubmitImport || importMutation.isPending}
              >
                {importMutation.isPending
                  ? "Importing…"
                  : importTab === "single"
                    ? "Add suppression"
                    : "Import suppressions"}
              </Button>
            </div>
          </form>
        </div>
      </Drawer>

      <ConfirmDialog
        open={target !== null}
        onClose={() => setTarget(null)}
        onConfirm={() => target && unsuppress.mutate(target)}
        title="Un-suppress this recipient?"
        description={
          target
            ? `${target.email} will be eligible to receive emails again.`
            : undefined
        }
        confirmLabel="Un-suppress"
        loading={unsuppress.isPending}
      />
    </div>
  );
}
