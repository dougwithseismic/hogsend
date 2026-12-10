import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { EmptyState, ErrorState, PageHeader } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { listTemplates, qk } from "@/lib/admin-api";
import { cn } from "@/lib/utils";
import {
  TemplateDetail,
  TemplateSourceBadge,
} from "./templates/template-detail";
import {
  TemplateEditorDrawer,
  type TemplateEditorMode,
} from "./templates/template-editor-drawer";

export function TemplatesView() {
  const query = useQuery({ queryKey: qk.templates, queryFn: listTemplates });
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [editorMode, setEditorMode] = useState<TemplateEditorMode | null>(null);

  const templates = query.data?.templates ?? [];

  // Auto-select the first template once the catalog loads (or if the selected
  // Studio template was just deleted).
  useEffect(() => {
    const first = templates[0];
    if (
      first &&
      (selectedKey === null || !templates.some((t) => t.key === selectedKey))
    ) {
      setSelectedKey(first.key);
    }
  }, [selectedKey, templates]);

  const selected = templates.find((t) => t.key === selectedKey) ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Templates"
        description="Hybrid code + Studio templates. Author or override copy live without a deploy, preview HTML/text, and send tests."
        action={
          <Button onClick={() => setEditorMode({ kind: "create" })}>
            <Plus className="h-4 w-4" />
            New template
          </Button>
        }
      />

      {query.isPending ? (
        <Skeleton className="h-96 w-full" />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : templates.length === 0 ? (
        <EmptyState
          title="No templates yet"
          description="Register React Email templates in code or create your first no-deploy template right in Studio."
          action={
            <Button onClick={() => setEditorMode({ kind: "create" })}>
              <Plus className="h-4 w-4" />
              New template
            </Button>
          }
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
          <nav className="space-y-1">
            {templates.map((t) => (
              <button
                type="button"
                key={t.key}
                onClick={() => setSelectedKey(t.key)}
                className={cn(
                  "w-full rounded-md px-3 py-2 text-left text-sm transition-colors duration-200",
                  t.key === selectedKey
                    ? "bg-accent-tint text-accent"
                    : "text-white/60 hover:bg-white/5 hover:text-white",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium">{t.key}</span>
                  <TemplateSourceBadge source={t.source} />
                </div>
                {t.category ? (
                  <span className="mt-0.5 block text-xs opacity-70">
                    {t.category}
                  </span>
                ) : null}
              </button>
            ))}
          </nav>
          {selected ? (
            <TemplateDetail
              key={selected.key}
              template={selected}
              onEdit={(kind, detail) =>
                setEditorMode({ kind, template: detail })
              }
              onDeleted={(revertedToCode) => {
                if (!revertedToCode) {
                  setSelectedKey(null);
                }
              }}
            />
          ) : null}
        </div>
      )}

      <TemplateEditorDrawer
        open={editorMode !== null}
        mode={editorMode}
        onClose={() => setEditorMode(null)}
        onSaved={(savedKey) => setSelectedKey(savedKey)}
      />
    </div>
  );
}
