import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { CalendarClock, Eye, EyeOff, Send } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import {
  type CreateCampaignBody,
  createCampaign,
  getTemplatePreview,
  listBuckets,
  listDefinedLists,
  listTemplates,
  qk,
} from "@/lib/admin-api";
import { ApiError } from "@/lib/api";
import { formatNumber } from "@/lib/format";

function extractErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (
      error.body &&
      typeof error.body === "object" &&
      "error" in error.body &&
      typeof (error.body as { error: unknown }).error === "string"
    ) {
      return (error.body as { error: string }).error;
    }
    return error.message;
  }
  return error instanceof Error ? error.message : "Unexpected error.";
}

/** Default datetime-local string 1 hour from now in local timezone. */
function defaultScheduleInput(): string {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  d.setSeconds(0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function CampaignComposerDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [audienceKind, setAudienceKind] = useState<"list" | "bucket">("list");
  const [audienceId, setAudienceId] = useState("");
  const [templateKey, setTemplateKey] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [subject, setSubject] = useState("");
  const [fromEmail, setFromEmail] = useState("");
  const [scheduleMode, setScheduleMode] = useState<"now" | "later">("now");
  const [sendAtLocal, setSendAtLocal] = useState(defaultScheduleInput);
  const [formError, setFormError] = useState<string | null>(null);

  const listsQuery = useQuery({
    queryKey: qk.lists,
    queryFn: listDefinedLists,
    enabled: open,
  });

  const bucketsQuery = useQuery({
    queryKey: qk.buckets,
    queryFn: listBuckets,
    enabled: open,
  });

  const templatesQuery = useQuery({
    queryKey: qk.templates,
    queryFn: listTemplates,
    enabled: open,
  });

  // Channel preference lists cannot be used as email campaign audiences.
  const topicLists = useMemo(
    () => (listsQuery.data?.lists ?? []).filter((l) => l.kind !== "channel"),
    [listsQuery.data],
  );
  const buckets = useMemo(
    () => bucketsQuery.data?.buckets ?? [],
    [bucketsQuery.data],
  );
  const templates = useMemo(
    () => templatesQuery.data?.templates ?? [],
    [templatesQuery.data],
  );

  // Pick a sensible default audience when opening or switching audience kind.
  useEffect(() => {
    if (!open) return;
    if (audienceKind === "list") {
      if (
        topicLists.length > 0 &&
        !topicLists.some((l) => l.id === audienceId)
      ) {
        setAudienceId(topicLists[0]?.id ?? "");
      } else if (topicLists.length === 0) {
        setAudienceId("");
      }
    } else {
      if (buckets.length > 0 && !buckets.some((b) => b.id === audienceId)) {
        setAudienceId(buckets[0]?.id ?? "");
      } else if (buckets.length === 0) {
        setAudienceId("");
      }
    }
  }, [open, audienceKind, topicLists, buckets, audienceId]);

  useEffect(() => {
    if (!open) return;
    if (templates.length > 0 && !templateKey) {
      setTemplateKey(templates[0]?.key ?? "");
    }
  }, [open, templates, templateKey]);

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.key === templateKey) ?? null,
    [templates, templateKey],
  );

  const previewQuery = useQuery({
    queryKey: qk.templatePreview(templateKey),
    queryFn: () => getTemplatePreview(templateKey),
    enabled: open && showPreview && templateKey.length > 0,
  });

  const resetForm = () => {
    setName("");
    setSubject("");
    setFromEmail("");
    setScheduleMode("now");
    setSendAtLocal(defaultScheduleInput());
    setShowPreview(false);
    setFormError(null);
  };

  const handleClose = () => {
    setFormError(null);
    onClose();
  };

  const createMutation = useMutation({
    mutationFn: (body: CreateCampaignBody) => createCampaign(body),
    onSuccess: (res) => {
      toast({
        title:
          res.status === "scheduled"
            ? "Campaign scheduled"
            : "Campaign queued for delivery",
        description:
          res.status === "scheduled" && res.scheduledAt
            ? `Will send at ${new Date(res.scheduledAt).toLocaleString()}.`
            : "Recipients are being enqueued now.",
      });
      void queryClient.invalidateQueries({ queryKey: ["campaigns"] });
      resetForm();
      onClose();
      void navigate({
        to: "/campaigns/$campaignId",
        params: { campaignId: res.campaignId },
      });
    },
    onError: (error) => {
      const msg = extractErrorMessage(error);
      setFormError(msg);
      toast({
        variant: "error",
        title: "Could not create campaign",
        description: msg,
      });
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!audienceId) {
      setFormError(
        audienceKind === "list"
          ? "Select a list audience first."
          : "Select a bucket audience first.",
      );
      return;
    }
    if (!templateKey) {
      setFormError("Select an email template.");
      return;
    }

    let sendAtIso: string | undefined;
    if (scheduleMode === "later") {
      if (!sendAtLocal) {
        setFormError("Choose a date and time for the scheduled send.");
        return;
      }
      const parsed = new Date(sendAtLocal);
      if (Number.isNaN(parsed.getTime())) {
        setFormError("Invalid schedule date.");
        return;
      }
      if (parsed.getTime() <= Date.now()) {
        setFormError("Scheduled send time must be in the future.");
        return;
      }
      sendAtIso = parsed.toISOString();
    }

    const payload: CreateCampaignBody = {
      ...(name.trim() ? { name: name.trim() } : {}),
      ...(audienceKind === "list"
        ? { list: audienceId }
        : { bucket: audienceId }),
      template: templateKey,
      ...(subject.trim() ? { subject: subject.trim() } : {}),
      ...(fromEmail.trim() ? { from: fromEmail.trim() } : {}),
      ...(sendAtIso ? { sendAt: sendAtIso } : {}),
    };

    createMutation.mutate(payload);
  };

  return (
    <Drawer
      open={open}
      onClose={handleClose}
      title="New campaign"
      description="Send a one-off broadcast to a subscribed list or an active bucket."
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {formError ? (
          <div className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-200">
            {formError}
          </div>
        ) : null}

        <div className="space-y-1.5">
          <Label htmlFor="campaign-name">Campaign name</Label>
          <Input
            id="campaign-name"
            placeholder="e.g. Q2 Release Notes"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <p className="text-xs text-white/40">
            Optional — defaults to the audience name if left blank.
          </p>
        </div>

        <div className="space-y-2">
          <Label>Audience</Label>
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant={audienceKind === "list" ? "default" : "outline"}
              size="sm"
              onClick={() => setAudienceKind("list")}
            >
              List
            </Button>
            <Button
              type="button"
              variant={audienceKind === "bucket" ? "default" : "outline"}
              size="sm"
              onClick={() => setAudienceKind("bucket")}
            >
              Bucket
            </Button>
          </div>

          {audienceKind === "list" ? (
            listsQuery.isPending ? (
              <Skeleton className="h-9 w-full" />
            ) : topicLists.length === 0 ? (
              <p className="rounded-md border border-dashed border-white/15 px-3 py-2 text-xs text-white/50">
                No email topic lists registered. Switch to Bucket or define a
                list in code.
              </p>
            ) : (
              <Select
                aria-label="Select list audience"
                value={audienceId}
                onChange={(e) => setAudienceId(e.target.value)}
              >
                {topicLists.map((list) => (
                  <option key={list.id} value={list.id}>
                    {list.name} ({list.id})
                  </option>
                ))}
              </Select>
            )
          ) : bucketsQuery.isPending ? (
            <Skeleton className="h-9 w-full" />
          ) : buckets.length === 0 ? (
            <p className="rounded-md border border-dashed border-white/15 px-3 py-2 text-xs text-white/50">
              No buckets registered. Switch to List or define a bucket in code.
            </p>
          ) : (
            <Select
              aria-label="Select bucket audience"
              value={audienceId}
              onChange={(e) => setAudienceId(e.target.value)}
            >
              {buckets.map((bucket) => (
                <option key={bucket.id} value={bucket.id}>
                  {bucket.name} ({formatNumber(bucket.counts.active)} active)
                </option>
              ))}
            </Select>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="campaign-template">Template</Label>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={!templateKey}
              onClick={() => setShowPreview((v) => !v)}
            >
              {showPreview ? (
                <>
                  <EyeOff className="h-3.5 w-3.5" />
                  Hide preview
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" />
                  Live preview
                </>
              )}
            </Button>
          </div>
          {templatesQuery.isPending ? (
            <Skeleton className="h-9 w-full" />
          ) : (
            <Select
              id="campaign-template"
              value={templateKey}
              onChange={(e) => setTemplateKey(e.target.value)}
            >
              {templates.map((tpl) => (
                <option key={tpl.key} value={tpl.key}>
                  {tpl.key} — {tpl.defaultSubject}
                </option>
              ))}
            </Select>
          )}

          {showPreview && templateKey ? (
            <div className="space-y-2 rounded-md border border-hairline-faint bg-black/25 p-3">
              {previewQuery.isPending ? (
                <Skeleton className="h-64 w-full" />
              ) : previewQuery.isError ? (
                <p className="text-xs text-red-300">
                  Couldn't render template preview.
                </p>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2 text-xs text-white/60">
                    <span className="truncate">
                      Subject:{" "}
                      <strong className="font-medium text-white/90">
                        {subject.trim() || previewQuery.data.subject}
                      </strong>
                    </span>
                    <code className="shrink-0 font-mono text-[11px] text-white/40">
                      {previewQuery.data.key}
                    </code>
                  </div>
                  <div className="overflow-hidden rounded border border-white/10 bg-white">
                    <iframe
                      title={`${templateKey} live preview`}
                      srcDoc={previewQuery.data.html}
                      sandbox=""
                      className="h-72 w-full"
                    />
                  </div>
                </>
              )}
            </div>
          ) : null}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="campaign-subject">Subject override</Label>
            <Input
              id="campaign-subject"
              placeholder={
                selectedTemplate?.defaultSubject ?? "Use template default"
              }
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="campaign-from">From override</Label>
            <Input
              id="campaign-from"
              placeholder="Default workspace sender"
              value={fromEmail}
              onChange={(e) => setFromEmail(e.target.value)}
            />
          </div>
        </div>

        <div className="space-y-2">
          <Label>Delivery timing</Label>
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant={scheduleMode === "now" ? "default" : "outline"}
              size="sm"
              onClick={() => setScheduleMode("now")}
            >
              <Send className="h-3.5 w-3.5" />
              Send now
            </Button>
            <Button
              type="button"
              variant={scheduleMode === "later" ? "default" : "outline"}
              size="sm"
              onClick={() => setScheduleMode("later")}
            >
              <CalendarClock className="h-3.5 w-3.5" />
              Schedule for later
            </Button>
          </div>
          {scheduleMode === "later" ? (
            <div className="space-y-1 pt-1">
              <Label
                htmlFor="campaign-send-at"
                className="text-xs text-white/60"
              >
                Send at (local time)
              </Label>
              <Input
                id="campaign-send-at"
                type="datetime-local"
                value={sendAtLocal}
                onChange={(e) => setSendAtLocal(e.target.value)}
                required
              />
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-hairline-faint pt-4">
          <Button
            type="button"
            variant="outline"
            onClick={handleClose}
            disabled={createMutation.isPending}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={createMutation.isPending || !audienceId || !templateKey}
          >
            {createMutation.isPending
              ? scheduleMode === "later"
                ? "Scheduling…"
                : "Sending…"
              : scheduleMode === "later"
                ? "Schedule campaign"
                : "Send campaign"}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
