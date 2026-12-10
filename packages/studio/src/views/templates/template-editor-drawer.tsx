import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Code2, Eye, FileText, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/toast";
import {
  type CreateTemplateBody,
  createStudioTemplate,
  qk,
  type TemplateDetail,
  type UpdateTemplateBody,
  updateStudioTemplate,
} from "@/lib/admin-api";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

export type TemplateEditorMode =
  | { kind: "create" }
  | { kind: "edit"; template: TemplateDetail }
  | { kind: "override"; template: TemplateDetail };

const DEFAULT_STARTER_HTML = `<!doctype html>
<html>
  <body style="margin:0;padding:32px;background:#0a0a0c;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#111827;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px;border:1px solid #e5e7eb;">
      <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;color:#0a0a0c;">Hi {{name}},</h1>
      <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#374151;">
        Write your message here. Variables like <code>{{name}}</code> and <code>{{company}}</code> are HTML-escaped automatically.
      </p>
      <a href="https://example.com" style="display:inline-block;background:#0a0a0c;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:14px;font-weight:500;">
        Take action →
      </a>
      <p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #f3f4f6;font-size:12px;color:#6b7280;">
        <a href="{{unsubscribeUrl}}" style="color:#6b7280;">Unsubscribe</a>
      </p>
    </div>
  </body>
</html>`;

const HELPER_VARS = ["{{name}}", "{{company}}", "{{unsubscribeUrl}}"] as const;

function slugifyTemplateKey(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .replace(/-+/g, "-")
    .slice(0, 128);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function previewInterpolate(
  template: string,
  props: Record<string, unknown>,
  shouldEscape: boolean,
): string {
  return template.replace(
    /\{\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}\}|\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g,
    (_m, rawKey?: string, escKey?: string) => {
      const path = rawKey ?? escKey ?? "";
      let cur: unknown = props;
      for (const seg of path.split(".")) {
        if (cur && typeof cur === "object" && Object.hasOwn(cur, seg)) {
          cur = (cur as Record<string, unknown>)[seg];
        } else {
          cur = undefined;
          break;
        }
      }
      if (cur === null || cur === undefined) return "";
      const str = String(cur);
      return shouldEscape && !rawKey ? escapeHtml(str) : str;
    },
  );
}

function derivePlainText(html: string): string {
  return html
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|tr|blockquote|section|article)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function TemplateEditorDrawer({
  mode,
  open,
  onClose,
  onSaved,
}: {
  mode: TemplateEditorMode | null;
  open: boolean;
  onClose: () => void;
  onSaved: (key: string) => void;
}) {
  if (!open || !mode) return null;

  const editorKey =
    mode.kind === "create"
      ? "create"
      : `${mode.kind}:${mode.template.key}:${mode.template.updatedAt ?? "code"}`;

  return (
    <TemplateEditorDrawerInner
      key={editorKey}
      mode={mode}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}

function TemplateEditorDrawerInner({
  mode,
  onClose,
  onSaved,
}: {
  mode: TemplateEditorMode;
  onClose: () => void;
  onSaved: (key: string) => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const initial = mode.kind === "create" ? null : mode.template;
  const [name, setName] = useState(initial?.name ?? "");
  const [key, setKey] = useState(initial?.key ?? "");
  const [keyDirty, setKeyDirty] = useState(mode.kind !== "create");
  const [category, setCategory] = useState(initial?.category ?? "");
  const [subject, setSubject] = useState(initial?.subject ?? "");
  const [preheader, setPreheader] = useState(initial?.preheader ?? "");
  const [bodyHtml, setBodyHtml] = useState(
    initial?.bodyHtml ?? DEFAULT_STARTER_HTML,
  );
  const [bodyText, setBodyText] = useState(initial?.bodyText ?? "");
  const [examplePropsText, setExamplePropsText] = useState(() =>
    JSON.stringify(
      initial?.exampleProps && Object.keys(initial.exampleProps).length > 0
        ? initial.exampleProps
        : { name: "Maya", company: "Forgeline" },
      null,
      2,
    ),
  );
  const [editorTab, setEditorTab] = useState<"html" | "text" | "props">("html");
  const [previewTab, setPreviewTab] = useState<"html" | "text">("html");
  const [formError, setFormError] = useState<string | null>(null);

  const parsedExampleProps = useMemo<{
    value: Record<string, unknown>;
    error: string | null;
  }>(() => {
    const trimmed = examplePropsText.trim();
    if (!trimmed) return { value: {}, error: null };
    try {
      const parsed = JSON.parse(trimmed);
      if (
        parsed === null ||
        typeof parsed !== "object" ||
        Array.isArray(parsed)
      ) {
        return { value: {}, error: "Example props must be a JSON object." };
      }
      return { value: parsed as Record<string, unknown>, error: null };
    } catch (e) {
      return {
        value: {},
        error: e instanceof Error ? e.message : "Invalid JSON",
      };
    }
  }, [examplePropsText]);

  const previewProps = useMemo(
    () => ({
      name: "there",
      unsubscribeUrl: "https://example.com/unsubscribe?preview=1",
      ...parsedExampleProps.value,
    }),
    [parsedExampleProps.value],
  );

  const renderedSubject = useMemo(
    () => previewInterpolate(subject || "(no subject)", previewProps, false),
    [subject, previewProps],
  );
  const renderedPreheader = useMemo(
    () => (preheader ? previewInterpolate(preheader, previewProps, false) : ""),
    [preheader, previewProps],
  );
  const renderedHtml = useMemo(
    () => previewInterpolate(bodyHtml, previewProps, true),
    [bodyHtml, previewProps],
  );
  const renderedText = useMemo(
    () =>
      bodyText.trim().length > 0
        ? previewInterpolate(bodyText, previewProps, false)
        : derivePlainText(renderedHtml),
    [bodyText, previewProps, renderedHtml],
  );

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (parsedExampleProps.error) {
        throw new Error(parsedExampleProps.error);
      }
      const trimmedKey = key.trim();
      const trimmedName = name.trim();
      const trimmedSubject = subject.trim();
      const trimmedHtml = bodyHtml.trim();

      if (!trimmedName) throw new Error("Template name is required.");
      if (!trimmedKey) throw new Error("Template key is required.");
      if (!/^[a-z0-9][a-z0-9._-]{0,127}$/.test(trimmedKey)) {
        throw new Error(
          "Key must start with a lowercase letter or number and contain only lowercase letters, numbers, '.', '_', or '-'.",
        );
      }
      if (!trimmedSubject) throw new Error("Subject is required.");
      if (!trimmedHtml) throw new Error("HTML body is required.");

      if (mode.kind === "edit") {
        const body: UpdateTemplateBody = {
          name: trimmedName,
          subject: trimmedSubject,
          preheader: preheader.trim() || null,
          category: category.trim() || null,
          bodyHtml,
          bodyText: bodyText.trim() || null,
          exampleProps: parsedExampleProps.value,
        };
        return updateStudioTemplate(trimmedKey, body);
      }

      const body: CreateTemplateBody = {
        key: trimmedKey,
        name: trimmedName,
        subject: trimmedSubject,
        preheader: preheader.trim() || null,
        category: category.trim() || null,
        bodyHtml,
        bodyText: bodyText.trim() || null,
        exampleProps: parsedExampleProps.value,
      };
      return createStudioTemplate(body);
    },
    onSuccess: (res) => {
      const savedKey = res.template.key;
      toast({
        title:
          mode.kind === "create"
            ? "Studio template created"
            : mode.kind === "override"
              ? "Code template overridden in Studio"
              : "Template saved",
        description: `Live immediately for "${savedKey}" — no redeploy required.`,
      });
      void queryClient.invalidateQueries({ queryKey: qk.templates });
      void queryClient.invalidateQueries({
        queryKey: qk.templateDetail(savedKey),
      });
      void queryClient.invalidateQueries({
        queryKey: qk.templatePreview(savedKey),
      });
      onSaved(savedKey);
      onClose();
    },
    onError: (err) => {
      const message =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Could not save template.";
      setFormError(message);
    },
  });

  const title =
    mode.kind === "create"
      ? "New Studio template"
      : mode.kind === "override"
        ? `Override "${mode.template.key}" in Studio`
        : `Edit "${mode.template.key}"`;

  const description =
    mode.kind === "override"
      ? "Saves a live DB override that takes precedence over the code template at send time. You can revert to code at any time."
      : "No-deploy copy authoring with safe {{variable}} interpolation and live preview.";

  return (
    <Drawer
      open
      onClose={onClose}
      title={title}
      description={description}
      className="max-w-6xl"
    >
      <div className="space-y-5">
        {formError ? (
          <p className="rounded-md border border-accent/40 bg-accent/10 px-3 py-2 text-red-300 text-sm">
            {formError}
          </p>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-2">
          {/* Left pane: Editor */}
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="tpl-name">Name</Label>
                <Input
                  id="tpl-name"
                  placeholder="Welcome follow-up"
                  value={name}
                  onChange={(e) => {
                    const next = e.target.value;
                    setName(next);
                    if (!keyDirty) {
                      setKey(slugifyTemplateKey(next));
                    }
                  }}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="tpl-key">Template key</Label>
                <Input
                  id="tpl-key"
                  className="font-mono text-xs"
                  placeholder="welcome-followup"
                  value={key}
                  disabled={mode.kind !== "create"}
                  onChange={(e) => {
                    setKeyDirty(true);
                    setKey(e.target.value);
                  }}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="tpl-subject">Subject</Label>
                <Input
                  id="tpl-subject"
                  placeholder="Welcome to {{company}}, {{name}}"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tpl-category">Category</Label>
                <Input
                  id="tpl-category"
                  placeholder="transactional"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tpl-preheader">Preheader (optional)</Label>
              <Input
                id="tpl-preheader"
                placeholder="Short inbox preview line…"
                value={preheader}
                onChange={(e) => setPreheader(e.target.value)}
              />
            </div>

            {/* Body & props tabs */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-md border border-hairline-faint p-0.5">
                  {(
                    [
                      { id: "html", label: "HTML body", icon: Code2 },
                      { id: "text", label: "Plain text", icon: FileText },
                      { id: "props", label: "Example props", icon: Sparkles },
                    ] as const
                  ).map((t) => {
                    const Icon = t.icon;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setEditorTab(t.id)}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors",
                          editorTab === t.id
                            ? "bg-white/10 text-white"
                            : "text-white/50 hover:text-white/80",
                        )}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {t.label}
                      </button>
                    );
                  })}
                </div>

                {editorTab === "html" ? (
                  <div className="flex flex-wrap items-center gap-1">
                    {HELPER_VARS.map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setBodyHtml((cur) => `${cur}${v}`)}
                        className="rounded border border-hairline-faint bg-white/[0.03] px-1.5 py-0.5 font-mono text-[11px] text-white/60 hover:bg-white/[0.08] hover:text-white"
                        title={`Append ${v}`}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              {editorTab === "html" ? (
                <textarea
                  aria-label="HTML body"
                  value={bodyHtml}
                  onChange={(e) => setBodyHtml(e.target.value)}
                  rows={16}
                  spellCheck={false}
                  className="w-full rounded-md border border-hairline bg-ink/80 p-3 font-mono text-xs text-white/90 focus:border-accent focus:outline-none"
                />
              ) : editorTab === "text" ? (
                <div className="space-y-1.5">
                  <textarea
                    aria-label="Plain text body"
                    value={bodyText}
                    onChange={(e) => setBodyText(e.target.value)}
                    placeholder="Leave blank to auto-generate plain text from HTML."
                    rows={15}
                    className="w-full rounded-md border border-hairline bg-ink/80 p-3 font-mono text-xs text-white/90 focus:border-accent focus:outline-none"
                  />
                  <p className="text-white/40 text-xs">
                    Optional. When blank, Hogsend derives clean plain text from
                    your HTML body.
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <textarea
                    aria-label="Example props JSON"
                    value={examplePropsText}
                    onChange={(e) => setExamplePropsText(e.target.value)}
                    rows={15}
                    spellCheck={false}
                    className="w-full rounded-md border border-hairline bg-ink/80 p-3 font-mono text-xs text-white/90 focus:border-accent focus:outline-none"
                  />
                  {parsedExampleProps.error ? (
                    <p className="text-red-300 text-xs">
                      {parsedExampleProps.error}
                    </p>
                  ) : (
                    <p className="text-white/40 text-xs">
                      Used to populate {"{{variable}}"} placeholders in live
                      previews and test sends.
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right pane: Live Preview */}
          <div className="flex flex-col space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Eye className="h-4 w-4 text-white/50" />
                <span className="eyebrow text-white/60">Live preview</span>
                {mode.kind === "override" ? (
                  <Badge variant="outline" className="text-[10px]">
                    Studio Override
                  </Badge>
                ) : (
                  <Badge variant="outline" className="text-[10px]">
                    Studio
                  </Badge>
                )}
              </div>
              <div className="inline-flex rounded-md border border-hairline-faint p-0.5">
                {(["html", "text"] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setPreviewTab(tab)}
                    className={cn(
                      "rounded px-2.5 py-1 text-xs font-medium uppercase tracking-wide transition-colors",
                      previewTab === tab
                        ? "bg-white/10 text-white"
                        : "text-white/50 hover:text-white/80",
                    )}
                  >
                    {tab}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-md border border-hairline-faint bg-white/[0.02] px-3 py-2 text-xs">
              <div className="flex items-baseline gap-2">
                <span className="text-white/40">Subject:</span>
                <span className="truncate font-medium text-white">
                  {renderedSubject}
                </span>
              </div>
              {renderedPreheader ? (
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-white/40">Preview:</span>
                  <span className="truncate text-white/60">
                    {renderedPreheader}
                  </span>
                </div>
              ) : null}
            </div>

            {previewTab === "html" ? (
              <div className="flex-1 overflow-hidden rounded-lg border border-hairline bg-white">
                <iframe
                  title="Live HTML preview"
                  srcDoc={renderedHtml}
                  sandbox=""
                  className="h-[460px] w-full"
                />
              </div>
            ) : (
              <pre className="h-[460px] overflow-auto whitespace-pre-wrap rounded-lg border border-hairline bg-ink/80 p-4 font-mono text-xs text-white/80">
                {renderedText || "(empty plain text)"}
              </pre>
            )}
          </div>
        </div>

        {/* Footer actions */}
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
              : mode.kind === "create"
                ? "Create template"
                : mode.kind === "override"
                  ? "Save override"
                  : "Save changes"}
          </Button>
        </div>
      </div>
    </Drawer>
  );
}
