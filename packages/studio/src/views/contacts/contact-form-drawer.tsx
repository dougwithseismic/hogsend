import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import {
  type Contact,
  createContact,
  qk,
  updateContact,
} from "@/lib/admin-api";
import { ApiError } from "@/lib/api";

type PropType = "string" | "number" | "boolean";

type PropRow = {
  id: string;
  key: string;
  type: PropType;
  value: string;
};

function propertiesToRows(
  properties: Record<string, unknown> | undefined,
  nextId: () => string,
): { rows: PropRow[]; initialKeys: string[] } {
  const rows: PropRow[] = [];
  const initialKeys: string[] = [];
  for (const [key, raw] of Object.entries(properties ?? {})) {
    if (key === "phone") continue;
    if (typeof raw === "string") {
      rows.push({ id: nextId(), key, type: "string", value: raw });
      initialKeys.push(key);
    } else if (typeof raw === "number") {
      rows.push({ id: nextId(), key, type: "number", value: String(raw) });
      initialKeys.push(key);
    } else if (typeof raw === "boolean") {
      rows.push({
        id: nextId(),
        key,
        type: "boolean",
        value: raw ? "true" : "false",
      });
      initialKeys.push(key);
    }
  }
  return { rows, initialKeys };
}

export function ContactFormDrawer({
  open,
  onClose,
  contact = null,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  contact?: Contact | null;
  onSaved?: (contact: Contact) => void;
}) {
  const isEdit = contact !== null;
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const rowSeq = useRef(0);
  const nextRowId = useCallback(() => `prop_${++rowSeq.current}`, []);

  const [email, setEmail] = useState("");
  const [externalId, setExternalId] = useState("");
  const [phone, setPhone] = useState("");
  const [rows, setRows] = useState<PropRow[]>([]);
  const [initialKeys, setInitialKeys] = useState<string[]>([]);
  const [hadInitialPhone, setHadInitialPhone] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    if (contact) {
      setEmail(contact.email ?? "");
      setExternalId(contact.externalId ?? "");
      const initialPhone =
        typeof contact.properties?.phone === "string"
          ? contact.properties.phone
          : "";
      setPhone(initialPhone);
      setHadInitialPhone(initialPhone.length > 0);
      const parsed = propertiesToRows(contact.properties, nextRowId);
      setRows(parsed.rows);
      setInitialKeys(parsed.initialKeys);
    } else {
      setEmail("");
      setExternalId("");
      setPhone("");
      setHadInitialPhone(false);
      setRows([]);
      setInitialKeys([]);
    }
  }, [open, contact, nextRowId]);

  const mutation = useMutation({
    mutationFn: async () => {
      const trimmedEmail = email.trim();
      const trimmedExternalId = externalId.trim();
      const trimmedPhone = phone.trim();

      if (!isEdit && !trimmedEmail && !trimmedExternalId) {
        throw new Error("Provide at least an email or an external ID.");
      }

      const propsPatch: Record<string, unknown> = {};
      const seenKeys = new Set<string>();

      for (const row of rows) {
        const key = row.key.trim();
        if (!key) continue;
        if (key === "phone") {
          throw new Error(
            'Use the dedicated Phone field instead of a "phone" property row.',
          );
        }
        if (seenKeys.has(key)) {
          throw new Error(`Duplicate property key "${key}".`);
        }
        seenKeys.add(key);

        if (row.type === "number") {
          const parsed = Number(row.value);
          if (row.value.trim() === "" || !Number.isFinite(parsed)) {
            throw new Error(`Property "${key}" must be a valid number.`);
          }
          propsPatch[key] = parsed;
        } else if (row.type === "boolean") {
          propsPatch[key] = row.value === "true";
        } else {
          propsPatch[key] = row.value;
        }
      }

      if (trimmedPhone) {
        propsPatch.phone = trimmedPhone;
      } else if (isEdit && hadInitialPhone) {
        propsPatch.phone = null;
      }

      if (isEdit && contact) {
        for (const oldKey of initialKeys) {
          if (!seenKeys.has(oldKey)) {
            propsPatch[oldKey] = null;
          }
        }
        const res = await updateContact(contact.id, {
          ...(trimmedEmail && trimmedEmail !== (contact.email ?? "")
            ? { email: trimmedEmail }
            : {}),
          ...(Object.keys(propsPatch).length > 0
            ? { properties: propsPatch }
            : {}),
        });
        return res.contact;
      }

      const res = await createContact({
        ...(trimmedEmail ? { email: trimmedEmail } : {}),
        ...(trimmedExternalId ? { externalId: trimmedExternalId } : {}),
        ...(Object.keys(propsPatch).length > 0
          ? { properties: propsPatch }
          : {}),
      });
      return res.contact;
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ["contacts"] });
      void queryClient.invalidateQueries({ queryKey: qk.contact(saved.id) });
      toast({
        title: isEdit ? "Contact updated" : "Contact created",
        description: saved.email ?? saved.externalId ?? saved.id,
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
            : "Could not save contact.";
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
      title={isEdit ? "Edit contact" : "New contact"}
      description={
        isEdit
          ? "Update email address and custom contact properties."
          : "Create a contact record with identity keys and custom properties."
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
            <Label htmlFor="contact-email">Email</Label>
            <Input
              id="contact-email"
              type="email"
              placeholder="maya@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="contact-external-id">External ID</Label>
            <Input
              id="contact-external-id"
              placeholder="usr_12345"
              value={externalId}
              disabled={isEdit}
              onChange={(e) => setExternalId(e.target.value)}
            />
            {isEdit ? (
              <p className="text-xs text-white/40">
                External ID cannot be changed after creation.
              </p>
            ) : (
              <p className="text-xs text-white/40">
                Provide at least an email or external ID.
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="contact-phone">Phone (optional)</Label>
            <Input
              id="contact-phone"
              type="tel"
              placeholder="+14155550199"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
        </div>

        <section className="space-y-3 border-t border-hairline-faint pt-5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="eyebrow text-white/50">Custom properties</h3>
              <p className="mt-0.5 text-xs text-white/40">
                Attach typed traits (string, number, or boolean) for targeting
                and personalization.
              </p>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={addRow}>
              <Plus className="h-3.5 w-3.5" />
              Add property
            </Button>
          </div>

          {rows.length === 0 ? (
            <p className="rounded-md border border-dashed border-white/10 px-3 py-4 text-center text-xs text-white/40">
              No custom properties yet.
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
                    placeholder="key (e.g. plan)"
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
                      placeholder={row.type === "number" ? "42" : "value"}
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
                : "Create contact"}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
