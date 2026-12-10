import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, RotateCcw, Send, Trash2 } from "lucide-react";
import { useState } from "react";
import { BarChart } from "@/components/bar-chart";
import { ErrorState } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import {
  deleteStudioTemplate,
  getTemplateDetail,
  getTemplatePreview,
  getTemplateReport,
  qk,
  sendTestEmail,
  type TemplateCatalogEntry,
  type TemplateDetail as TemplateDetailData,
  type TemplateSource,
} from "@/lib/admin-api";
import { ApiError } from "@/lib/api";
import { formatNumber, formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";

export function TemplateSourceBadge({ source }: { source?: TemplateSource }) {
  const effective = source ?? "code";
  if (effective === "override") {
    return (
      <Badge
        variant="outline"
        className="border-amber-400/30 bg-amber-400/10 text-amber-200"
      >
        Studio Override
      </Badge>
    );
  }
  if (effective === "studio") {
    return (
      <Badge
        variant="outline"
        className="border-accent/40 bg-accent/15 text-accent"
      >
        Studio
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="border-white/15 bg-white/[0.04] text-white/60"
    >
      Code
    </Badge>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-hairline-faint bg-white/[0.015] p-3">
      <p className="eyebrow text-white/50">{label}</p>
      <p className="mt-2 font-display text-lg text-white tracking-[-0.02em]">
        {value}
      </p>
    </div>
  );
}

export function TemplateDetail({
  template,
  onEdit,
  onDeleted,
}: {
  template: TemplateCatalogEntry;
  onEdit: (kind: "edit" | "override", detail: TemplateDetailData) => void;
  onDeleted: (revertedToCode: boolean) => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [testOpen, setTestOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [previewFormat, setPreviewFormat] = useState<"html" | "text">("html");
  const [to, setTo] = useState("");
  const [loadingEditor, setLoadingEditor] = useState(false);

  const source: TemplateSource = template.source ?? "code";

  const preview = useQuery({
    queryKey: qk.templatePreview(template.key),
    queryFn: () => getTemplatePreview(template.key),
  });

  const report = useQuery({
    queryKey: qk.templateReport(template.key),
    queryFn: () => getTemplateReport(template.key),
    // A template that's never been sent returns 404 — don't retry that.
    retry: (count, error) =>
      !(error instanceof ApiError && error.status === 404) && count < 2,
  });

  const sendTest = useMutation({
    mutationFn: () => sendTestEmail(template.key, to),
    onSuccess: (res) => {
      toast({
        title: "Test email sent",
        description: `Status: ${res.status}.`,
      });
      setTestOpen(false);
      setTo("");
    },
    onError: (error) => {
      toast({
        variant: "error",
        title: "Send-test failed",
        description:
          error instanceof ApiError ? error.message : "Unexpected error.",
      });
    },
  });

  const removeMutation = useMutation({
    mutationFn: () => deleteStudioTemplate(template.key),
    onSuccess: (res) => {
      toast({
        title: res.revertedToCode ? "Reverted to code" : "Template deleted",
        description: res.revertedToCode
          ? `"${template.key}" now renders from your code registry again.`
          : `"${template.key}" has been archived.`,
      });
      setConfirmDeleteOpen(false);
      void queryClient.invalidateQueries({ queryKey: qk.templates });
      void queryClient.invalidateQueries({
        queryKey: qk.templatePreview(template.key),
      });
      void queryClient.invalidateQueries({
        queryKey: qk.templateDetail(template.key),
      });
      onDeleted(res.revertedToCode);
    },
    onError: (error) => {
      toast({
        variant: "error",
        title: source === "override" ? "Revert failed" : "Delete failed",
        description:
          error instanceof ApiError ? error.message : "Unexpected error.",
      });
      setConfirmDeleteOpen(false);
    },
  });

  async function openEditor() {
    setLoadingEditor(true);
    try {
      const res = await getTemplateDetail(template.key);
      onEdit(source === "code" ? "override" : "edit", res.template);
    } catch (error) {
      toast({
        variant: "error",
        title: "Could not load template",
        description:
          error instanceof ApiError ? error.message : "Unexpected error.",
      });
    } finally {
      setLoadingEditor(false);
    }
  }

  const reportNotFound =
    report.isError &&
    report.error instanceof ApiError &&
    report.error.status === 404;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-xl text-white tracking-[-0.02em]">
              {template.key}
            </h2>
            <TemplateSourceBadge source={source} />
            {template.category ? (
              <Badge variant="secondary">{template.category}</Badge>
            ) : null}
          </div>
          <p className="text-sm text-white/60">{template.defaultSubject}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            onClick={() => void openEditor()}
            disabled={loadingEditor}
          >
            <Pencil className="h-4 w-4" />
            {loadingEditor
              ? "Loading…"
              : source === "code"
                ? "Override in Studio"
                : source === "override"
                  ? "Edit override"
                  : "Edit template"}
          </Button>

          {source === "override" ? (
            <Button
              variant="outline"
              onClick={() => setConfirmDeleteOpen(true)}
            >
              <RotateCcw className="h-4 w-4" />
              Revert to code
            </Button>
          ) : source === "studio" ? (
            <Button
              variant="outline"
              onClick={() => setConfirmDeleteOpen(true)}
            >
              <Trash2 className="h-4 w-4" />
              Delete
            </Button>
          ) : null}

          <Button onClick={() => setTestOpen(true)}>
            <Send className="h-4 w-4" />
            Send test
          </Button>
        </div>
      </div>

      {/* Report totals + series */}
      <section className="space-y-3">
        <h3 className="eyebrow text-white/50">Performance</h3>
        {report.isPending ? (
          <Skeleton className="h-28 w-full" />
        ) : reportNotFound ? (
          <p className="rounded-md border border-dashed border-white/15 p-6 text-center text-sm text-white/60">
            This template has never been sent.
          </p>
        ) : report.isError ? (
          <ErrorState error={report.error} onRetry={() => report.refetch()} />
        ) : report.data ? (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Metric
                label="Sent"
                value={formatNumber(report.data.totals.sent)}
              />
              <Metric
                label="Delivered"
                value={formatNumber(report.data.totals.delivered)}
              />
              <Metric
                label="Open rate"
                value={formatPercent(report.data.totals.openRate)}
              />
              <Metric
                label="Click rate"
                value={formatPercent(report.data.totals.clickRate)}
              />
            </div>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="eyebrow text-white/50">
                  Sends over time
                </CardTitle>
              </CardHeader>
              <CardContent>
                <BarChart
                  label="sent"
                  data={report.data.series.map((p) => ({
                    date: p.date,
                    value: p.sent,
                  }))}
                />
              </CardContent>
            </Card>
          </>
        ) : null}
      </section>

      {/* Rendered preview */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="eyebrow text-white/50">Preview</h3>
          <div className="inline-flex rounded-md border border-hairline-faint p-0.5">
            {(["html", "text"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setPreviewFormat(tab)}
                className={cn(
                  "rounded px-2.5 py-1 text-xs font-medium uppercase tracking-wide transition-colors",
                  previewFormat === tab
                    ? "bg-white/10 text-white"
                    : "text-white/50 hover:text-white/80",
                )}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>
        {preview.isPending ? (
          <Skeleton className="h-96 w-full" />
        ) : preview.isError ? (
          <ErrorState error={preview.error} onRetry={() => preview.refetch()} />
        ) : preview.data ? (
          previewFormat === "html" ? (
            <div className="overflow-hidden rounded-lg border bg-white">
              <iframe
                title={`${template.key} preview`}
                srcDoc={preview.data.html}
                sandbox=""
                className="h-[600px] w-full"
              />
            </div>
          ) : (
            <pre className="max-h-[600px] overflow-auto whitespace-pre-wrap rounded-lg border border-hairline bg-white/[0.02] p-4 font-mono text-xs text-white/80">
              {preview.data.text || "(empty plain text)"}
            </pre>
          )
        ) : null}
      </section>

      <Dialog
        open={testOpen}
        onClose={() => setTestOpen(false)}
        title="Send a test email"
        description={`Sends "${template.key}" with example props.`}
        footer={
          <>
            <Button variant="outline" onClick={() => setTestOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => sendTest.mutate()}
              disabled={!to || sendTest.isPending}
            >
              {sendTest.isPending ? "Sending…" : "Send test"}
            </Button>
          </>
        }
      >
        <div className="space-y-1.5">
          <Label htmlFor="test-to">Recipient email</Label>
          <Input
            id="test-to"
            type="email"
            placeholder="you@example.com"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
      </Dialog>

      <ConfirmDialog
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        onConfirm={() => removeMutation.mutate()}
        title={
          source === "override"
            ? `Revert "${template.key}" to code?`
            : `Delete "${template.key}"?`
        }
        description={
          source === "override"
            ? "Removes the Studio override so sends immediately fall back to your code-registered React Email template."
            : "Archives this Studio template. Existing send logs are preserved, and future sends referencing this key will stop resolving."
        }
        confirmLabel={source === "override" ? "Revert to code" : "Delete"}
        destructive
        loading={removeMutation.isPending}
      />
    </div>
  );
}
