import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/toast";
import {
  type ContactImportJob,
  getContactImportJob,
  importContacts,
} from "@/lib/admin-api";
import { ApiError } from "@/lib/api";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

type ImportFormat = "csv" | "json";

type ParsedPreview = {
  valid: boolean;
  rowCount: number;
  columns: string[];
  error?: string;
};

/** Split a single CSV line honoring simple double-quoted fields. */
function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function previewPayload(raw: string, format: ImportFormat): ParsedPreview {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, rowCount: 0, columns: [] };
  }

  if (format === "json") {
    try {
      const parsed = JSON.parse(trimmed);
      if (!Array.isArray(parsed)) {
        return {
          valid: false,
          rowCount: 0,
          columns: [],
          error: "JSON must be an array of contact objects.",
        };
      }
      if (parsed.length === 0) {
        return {
          valid: false,
          rowCount: 0,
          columns: [],
          error: "JSON array is empty.",
        };
      }
      const cols = new Set<string>();
      for (const item of parsed.slice(0, 50)) {
        if (item && typeof item === "object" && !Array.isArray(item)) {
          for (const key of Object.keys(item as Record<string, unknown>)) {
            cols.add(key);
          }
        }
      }
      const columns = Array.from(cols);
      const hasIdentity =
        columns.includes("email") || columns.includes("externalId");
      if (!hasIdentity) {
        return {
          valid: false,
          rowCount: parsed.length,
          columns,
          error: 'Rows must include an "email" or "externalId" field.',
        };
      }
      return { valid: true, rowCount: parsed.length, columns };
    } catch (err) {
      return {
        valid: false,
        rowCount: 0,
        columns: [],
        error: err instanceof Error ? err.message : "Invalid JSON",
      };
    }
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    return {
      valid: false,
      rowCount: 0,
      columns: lines.length === 1 ? splitCsvLine(lines[0] ?? "") : [],
      error:
        "Include a header row (e.g. email,externalId,plan) and at least one contact row.",
    };
  }
  const columns = splitCsvLine(lines[0] ?? "").filter(Boolean);
  const hasIdentity =
    columns.includes("email") || columns.includes("externalId");
  if (!hasIdentity) {
    return {
      valid: false,
      rowCount: lines.length - 1,
      columns,
      error: 'CSV header must include "email" or "externalId".',
    };
  }
  return {
    valid: true,
    rowCount: lines.length - 1,
    columns,
  };
}

const CSV_PLACEHOLDER = `email,externalId,plan,company
ada@example.com,usr_ada,pro,Analytical Engines
grace@example.com,usr_grace,enterprise,Compiler Labs`;

const JSON_PLACEHOLDER = `[
  { "email": "ada@example.com", "externalId": "usr_ada", "properties": { "plan": "pro" } },
  { "email": "grace@example.com", "externalId": "usr_grace", "properties": { "plan": "enterprise" } }
]`;

export function ContactImportDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const [format, setFormat] = useState<ImportFormat>("csv");
  const [data, setData] = useState("");
  const [fileName, setFileName] = useState<string | undefined>(undefined);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [job, setJob] = useState<ContactImportJob | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!open) {
      stopPolling();
    }
    return () => stopPolling();
  }, [open, stopPolling]);

  function resetState() {
    stopPolling();
    setData("");
    setFileName(undefined);
    setActiveJobId(null);
    setJob(null);
    setPollError(null);
  }

  function handleClose() {
    resetState();
    onClose();
  }

  useEffect(() => {
    if (!activeJobId) return;
    let cancelled = false;

    async function poll() {
      if (!activeJobId || cancelled) return;
      try {
        const next = await getContactImportJob(activeJobId);
        if (cancelled) return;
        setJob(next);
        setPollError(null);

        if (next.status === "completed" || next.status === "failed") {
          stopPolling();
          void queryClient.invalidateQueries({ queryKey: ["contacts"] });
          if (next.status === "completed") {
            toast({
              title: `Imported ${formatNumber(next.processedRows)} contacts`,
              description:
                next.failedRows > 0
                  ? `${formatNumber(next.failedRows)} row(s) failed.`
                  : "Contacts list refreshed.",
            });
          } else {
            toast({
              variant: "error",
              title: "Contact import failed",
              description:
                next.errors?.[0]?.error ??
                `${formatNumber(next.failedRows)} row(s) failed.`,
            });
          }
          return;
        }

        pollTimerRef.current = window.setTimeout(() => {
          void poll();
        }, 750);
      } catch (err) {
        if (cancelled) return;
        setPollError(
          err instanceof ApiError
            ? err.message
            : "Could not check import status.",
        );
        stopPolling();
      }
    }

    void poll();
    return () => {
      cancelled = true;
      stopPolling();
    };
  }, [activeJobId, queryClient, stopPolling, toast]);

  const preview = useMemo(() => previewPayload(data, format), [data, format]);

  const submitMutation = useMutation({
    mutationFn: () =>
      importContacts({
        format,
        data: data.trim(),
        fileName,
      }),
    onSuccess: (res) => {
      setJob(null);
      setPollError(null);
      setActiveJobId(res.jobId);
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Import could not start",
        description:
          err instanceof ApiError ? err.message : "Unexpected error.",
      });
    },
  });

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setData(content);
      setFileName(file.name);
      if (file.name.toLowerCase().endsWith(".json")) {
        setFormat("json");
      } else if (file.name.toLowerCase().endsWith(".csv")) {
        setFormat("csv");
      }
      setActiveJobId(null);
      setJob(null);
      setPollError(null);
    } catch {
      toast({ variant: "error", title: "Could not read file" });
    } finally {
      e.target.value = "";
    }
  }

  const isRunning =
    submitMutation.isPending ||
    (activeJobId !== null &&
      job?.status !== "completed" &&
      job?.status !== "failed" &&
      pollError === null);
  const isTerminal = job?.status === "completed" || job?.status === "failed";

  return (
    <Drawer
      open={open}
      onClose={handleClose}
      title="Import contacts"
      description="Upload a CSV file or paste CSV / JSON rows to bulk upsert contacts and custom properties."
    >
      <div className="space-y-5">
        {/* Format toggle + file upload */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="Import format"
            className="inline-flex rounded-md border border-hairline-faint bg-white/[0.02] p-0.5"
          >
            {(["csv", "json"] as const).map((option) => (
              <button
                key={option}
                type="button"
                role="tab"
                aria-selected={format === option}
                disabled={isRunning}
                onClick={() => {
                  setFormat(option);
                  setActiveJobId(null);
                  setJob(null);
                }}
                className={cn(
                  "rounded px-3 py-1 text-xs font-medium uppercase transition-colors",
                  format === option
                    ? "bg-white/[0.12] text-white"
                    : "text-white/55 hover:text-white",
                )}
              >
                {option}
              </button>
            ))}
          </div>

          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.json,text/csv,application/json"
              className="hidden"
              onChange={handleFileChange}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isRunning}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-3.5 w-3.5" />
              {fileName ? `Loaded: ${fileName}` : "Upload .csv / .json"}
            </Button>
          </div>
        </div>

        {/* Textarea */}
        <div className="space-y-1.5">
          <Label htmlFor="contact-import-data">
            {format === "csv" ? "CSV rows (with header)" : "JSON contact array"}
          </Label>
          <textarea
            id="contact-import-data"
            rows={9}
            disabled={isRunning}
            placeholder={format === "csv" ? CSV_PLACEHOLDER : JSON_PLACEHOLDER}
            value={data}
            onChange={(e) => {
              setData(e.target.value);
              setFileName(undefined);
              if (isTerminal) {
                setActiveJobId(null);
                setJob(null);
              }
            }}
            className="w-full rounded-md border border-hairline-faint bg-white/[0.02] px-3 py-2 font-mono text-xs text-white placeholder:text-white/30 focus:border-white/30 focus:outline-none disabled:opacity-50"
          />
          <p className="text-[11px] text-white/45">
            Requires an <code className="text-white/70">email</code> or{" "}
            <code className="text-white/70">externalId</code> column. Extra
            columns are saved as contact properties.
          </p>
        </div>

        {/* Parsed preview */}
        {data.trim() ? (
          <div className="space-y-2 rounded-md border border-hairline-faint bg-white/[0.02] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-white">
                <FileSpreadsheet className="h-3.5 w-3.5 text-white/60" />
                Preview
              </span>
              <Badge variant={preview.valid ? "secondary" : "destructive"}>
                {preview.valid
                  ? `${formatNumber(preview.rowCount)} ${preview.rowCount === 1 ? "row" : "rows"} ready`
                  : "Check format"}
              </Badge>
            </div>
            {preview.columns.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {preview.columns.map((col) => (
                  <span
                    key={col}
                    className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[11px] text-white/75"
                  >
                    {col}
                  </span>
                ))}
              </div>
            ) : null}
            {preview.error ? (
              <p className="text-xs text-accent">{preview.error}</p>
            ) : null}
          </div>
        ) : null}

        {/* Job polling status */}
        {activeJobId ? (
          <div className="space-y-2.5 rounded-md border border-hairline-faint bg-white/[0.02] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-medium text-white">
                {isRunning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-white/70" />
                ) : job?.status === "completed" ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <AlertCircle className="h-3.5 w-3.5 text-accent" />
                )}
                Import job{" "}
                <span className="font-mono text-white/60">
                  {activeJobId.slice(0, 8)}
                </span>
              </span>
              <Badge
                variant={
                  job?.status === "failed"
                    ? "destructive"
                    : job?.status === "completed"
                      ? "secondary"
                      : "outline"
                }
              >
                {job?.status ?? "pending"}
              </Badge>
            </div>

            {job ? (
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div>
                  <div className="text-[11px] text-white/45">Total</div>
                  <div className="font-mono text-white">
                    {job.totalRows !== null ? formatNumber(job.totalRows) : "—"}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-white/45">Processed</div>
                  <div className="font-mono text-emerald-300">
                    {formatNumber(job.processedRows)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-white/45">Failed</div>
                  <div
                    className={cn(
                      "font-mono",
                      job.failedRows > 0 ? "text-accent" : "text-white/70",
                    )}
                  >
                    {formatNumber(job.failedRows)}
                  </div>
                </div>
              </div>
            ) : null}

            {job?.errors && job.errors.length > 0 ? (
              <div className="max-h-32 space-y-1 overflow-y-auto rounded border border-accent/25 bg-accent-tint p-2 font-mono text-[11px] text-accent">
                {job.errors.slice(0, 10).map((e) => (
                  <div key={`${e.row}-${e.error}`}>
                    Row {e.row}: {e.error}
                  </div>
                ))}
              </div>
            ) : null}

            {pollError ? (
              <p className="text-xs text-accent">{pollError}</p>
            ) : null}
          </div>
        ) : null}

        {/* Footer actions */}
        <div className="flex justify-end gap-2 border-t border-hairline-faint pt-4">
          <Button type="button" variant="outline" onClick={handleClose}>
            {isTerminal ? "Done" : "Cancel"}
          </Button>
          {isTerminal ? (
            <Button type="button" onClick={resetState}>
              Import another
            </Button>
          ) : (
            <Button
              type="button"
              disabled={!preview.valid || isRunning}
              onClick={() => submitMutation.mutate()}
            >
              {isRunning
                ? "Importing…"
                : preview.valid
                  ? `Import ${formatNumber(preview.rowCount)} contacts`
                  : "Start import"}
            </Button>
          )}
        </div>
      </div>
    </Drawer>
  );
}
