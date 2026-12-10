import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { type AdminGroup, createGroup, qk, updateGroup } from "@/lib/admin-api";
import { ApiError } from "@/lib/api";

type PropType = "string" | "number" | "boolean";

type PropRow = {
  id: string;
  key: string;
  type: PropType;
  value: string;
};

const DEFAULT_TYPES = ["company", "team", "workspace", "organization"];

function propertiesToRows(
  properties: Record<string, unknown> | undefined,
  nextId: () => string,
): { rows: PropRow[]; nonScalar: Record<string, unknown> } {
  const rows: PropRow[] = [];
  const nonScalar: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(properties ?? {})) {
    if (typeof raw === "string") {
      rows.push({ id: nextId(), key, type: "string", value: raw });
    } else if (typeof raw === "number") {
      rows.push({ id: nextId(), key, type: "number", value: String(raw) });
    } else if (typeof raw === "boolean") {
      rows.push({
        id: nextId(),
        key,
        type: "boolean",
        value: raw ? "true" : "false",
      });
    } else if (raw !== null && raw !== undefined) {
      nonScalar[key] = raw;
    }
  }
  return { rows, nonScalar };
}

export function GroupFormDrawer({
  open,
  onClose,
  group = null,
  suggestedTypes = [],
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  group?: AdminGroup | null;
  suggestedTypes?: string[];
  onSaved?: (group: AdminGroup) => void;
}) {
  const isEdit = group !== null;
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const rowSeq = useRef(0);
  const nextRowId = useCallback(() => `gprop_${++rowSeq.current}`, []);

  const [groupType, setGroupType] = useState("company");
  const [groupKey, setGroupKey] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [rows, setRows] = useState<PropRow[]>([]);
  const [nonScalarProps, setNonScalarProps] = useState<Record<string, unknown>>(
    {},
  );
  const [formError, setFormError] = useState<string | null>(null);

  const typeOptions = useMemo(
    () => [...new Set([...suggestedTypes, ...DEFAULT_TYPES])],
    [suggestedTypes],
  );

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    if (group) {
      setGroupType(group.groupType);
      setGroupKey(group.groupKey);
      setDisplayName(group.displayName ?? "");
      const parsed = propertiesToRows(group.properties, nextRowId);
      setRows(parsed.rows);
      setNonScalarProps(parsed.nonScalar);
    } else {
      setGroupType(suggestedTypes[0] ?? "company");
      setGroupKey("");
      setDisplayName("");
      setRows([]);
      setNonScalarProps({});
    }
  }, [open, group, suggestedTypes, nextRowId]);

  const mutation = useMutation({
    mutationFn: async () => {
      const trimmedType = groupType.trim();
      const trimmedKey = groupKey.trim();
      const trimmedName = displayName.trim();

      if (!isEdit) {
        if (!trimmedType) throw new Error("Group type is required.");
        if (!trimmedKey) throw new Error("Group key is required.");
      }

      const props: Record<string, unknown> = { ...nonScalarProps };
      const seenKeys = new Set<string>();

      for (const row of rows) {
        const key = row.key.trim();
        if (!key) continue;
        if (seenKeys.has(key)) {
          throw new Error(`Duplicate property key "${key}".`);
        }
        seenKeys.add(key);

        if (row.type === "number") {
          const parsed = Number(row.value);
          if (row.value.trim() === "" || !Number.isFinite(parsed)) {
            throw new Error(`Property "${key}" must be a valid number.`);
          }
          props[key] = parsed;
        } else if (row.type === "boolean") {
          props[key] = row.value === "true";
        } else {
          props[key] = row.value;
        }
      }

      if (isEdit && group) {
        const res = await updateGroup(group.groupType, group.groupKey, {
          displayName: trimmedName || null,
          properties: props,
          replaceProperties: true,
        });
        return res.group;
      }

      const res = await createGroup({
        groupType: trimmedType,
        groupKey: trimmedKey,
        ...(trimmedName ? { displayName: trimmedName } : {}),
        ...(Object.keys(props).length > 0 ? { properties: props } : {}),
      });
      return res.group;
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ["groups"] });
      void queryClient.invalidateQueries({ queryKey: qk.groupTypes });
      void queryClient.invalidateQueries({
        queryKey: qk.group(saved.groupType, saved.groupKey),
      });
      toast({
        title: isEdit ? "Group updated" : "Group created",
        description: saved.displayName || saved.groupKey,
      });
      onSaved?.(saved);
      onClose();
    },
    onError: (err) => {
      const message =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Could not save group.";
      setFormError(message);
    },
  });

  function updateRow(id: string, patch: Partial<PropRow>) {
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        const next = { ...r, ...patch };
        if (patch.type === "boolean" && next.value !== "true") {
          next.value = "false";
        }
        return next;
      }),
    );
  }

  function addRow() {
    setRows((prev) => [
      ...prev,
      { id: nextRowId(), key: "", type: "string", value: "" },
    ]);
  }

  function removeRow(id: string) {
    setRows((prev) => prev.filter((r) => r.id !== id));
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={isEdit ? "Edit group" : "New group"}
      description={
        isEdit
          ? "Update display name and custom traits on this group."
          : "Create an account, company, team, or workspace record."
      }
    >
      <form
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          setFormError(null);
          mutation.mutate();
        }}
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="group-type">Group type</Label>
            <Input
              id="group-type"
              list="group-type-suggestions"
              placeholder="company"
              value={groupType}
              disabled={isEdit}
              onChange={(e) => setGroupType(e.target.value)}
            />
            <datalist id="group-type-suggestions">
              {typeOptions.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
            <p className="text-xs text-white/40">
              {isEdit
                ? "Group type is part of the natural key and cannot be changed."
                : "Category such as company, team, or workspace."}
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="group-key">Group key</Label>
            <Input
              id="group-key"
              placeholder="acme.com"
              className="font-mono"
              value={groupKey}
              disabled={isEdit}
              onChange={(e) => setGroupKey(e.target.value)}
            />
            <p className="text-xs text-white/40">
              {isEdit
                ? "Group key is immutable."
                : "Stable identifier (domain, org slug, or tenant ID)."}
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="group-display-name">Display name (optional)</Label>
            <Input
              id="group-display-name"
              placeholder="Acme Inc"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </div>
        </div>

        <section className="space-y-3 border-t border-hairline-faint pt-5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="eyebrow text-white/50">Custom traits</h3>
              <p className="mt-0.5 text-xs text-white/40">
                Store plan, seat count, industry, or any typed group attributes.
              </p>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={addRow}>
              <Plus className="h-3.5 w-3.5" />
              Add property
            </Button>
          </div>

          {rows.length === 0 ? (
            <p className="rounded-md border border-dashed border-white/10 px-3 py-4 text-center text-xs text-white/40">
              No custom traits yet.
            </p>
          ) : (
            <div className="space-y-2">
              {rows.map((row) => (
                <div
                  key={row.id}
                  className="grid grid-cols-[1fr_7.5rem_1fr_auto] items-center gap-2"
                >
                  <Input
                    aria-label="Property key"
                    placeholder="key (e.g. seats)"
                    className="font-mono text-xs"
                    value={row.key}
                    onChange={(e) => updateRow(row.id, { key: e.target.value })}
                  />
                  <Select
                    aria-label="Property type"
                    value={row.type}
                    onChange={(e) =>
                      updateRow(row.id, { type: e.target.value as PropType })
                    }
                  >
                    <option value="string">string</option>
                    <option value="number">number</option>
                    <option value="boolean">boolean</option>
                  </Select>
                  {row.type === "boolean" ? (
                    <Select
                      aria-label="Property value"
                      value={row.value}
                      onChange={(e) =>
                        updateRow(row.id, { value: e.target.value })
                      }
                    >
                      <option value="true">true</option>
                      <option value="false">false</option>
                    </Select>
                  ) : (
                    <Input
                      aria-label="Property value"
                      type={row.type === "number" ? "number" : "text"}
                      step={row.type === "number" ? "any" : undefined}
                      placeholder={row.type === "number" ? "10" : "value"}
                      value={row.value}
                      onChange={(e) =>
                        updateRow(row.id, { value: e.target.value })
                      }
                    />
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 text-white/50 hover:text-white"
                    aria-label={`Remove property ${row.key || "row"}`}
                    onClick={() => removeRow(row.id)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </section>

        {formError ? (
          <p className="rounded-md border border-accent/40 bg-accent/10 px-3 py-2 text-xs text-accent">
            {formError}
          </p>
        ) : null}

        <div className="flex justify-end gap-2 border-t border-hairline-faint pt-4">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={mutation.isPending}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending
              ? "Saving…"
              : isEdit
                ? "Save changes"
                : "Create group"}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
