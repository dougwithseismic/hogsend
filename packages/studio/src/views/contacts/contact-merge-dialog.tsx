import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { ContactPicker } from "@/components/contact-picker";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/toast";
import { type Contact, mergeContacts, qk } from "@/lib/admin-api";
import { ApiError } from "@/lib/api";

function contactLabel(c: Contact): string {
  return c.email ?? c.externalId ?? c.id;
}

export function ContactMergeDialog({
  open,
  onClose,
  primaryContact,
  onMerged,
}: {
  open: boolean;
  onClose: () => void;
  primaryContact: Contact;
  onMerged?: (survivor: Contact) => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [pickerValue, setPickerValue] = useState("");
  const [duplicate, setDuplicate] = useState<Contact | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setPickerValue("");
    setDuplicate(null);
    setError(null);
  }, [open]);

  const isSelf = duplicate !== null && duplicate.id === primaryContact.id;

  const mutation = useMutation({
    mutationFn: () => {
      if (!duplicate) {
        throw new Error("Select a duplicate contact to merge.");
      }
      if (duplicate.id === primaryContact.id) {
        throw new Error("Cannot merge a contact into itself.");
      }
      return mergeContacts({
        primaryContactId: primaryContact.id,
        duplicateContactId: duplicate.id,
        primary: primaryContact,
        duplicate,
      });
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["contacts"] });
      void queryClient.invalidateQueries({
        queryKey: qk.contact(primaryContact.id),
      });
      void queryClient.invalidateQueries({ queryKey: ["groups"] });
      toast({
        title: "Contacts merged",
        description: `${duplicate ? contactLabel(duplicate) : "Duplicate"} merged into ${contactLabel(res.contact)}.`,
      });
      onMerged?.(res.contact);
      onClose();
    },
    onError: (err) => {
      const message =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Could not merge contacts.";
      setError(message);
    },
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Merge duplicate contact"
      description="Fold a duplicate contact's properties, group memberships, and history into this primary contact."
      footer={
        <>
          <Button
            variant="outline"
            onClick={onClose}
            disabled={mutation.isPending}
          >
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={!duplicate || isSelf || mutation.isPending}
            onClick={() => {
              setError(null);
              mutation.mutate();
            }}
          >
            {mutation.isPending ? "Merging…" : "Merge contacts"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label>Duplicate contact to fold in</Label>
          <ContactPicker
            ariaLabel="Duplicate contact"
            value={pickerValue}
            placeholder="Search by email or external ID…"
            allowClear
            onChange={(next) => {
              setPickerValue(next);
              if (!next) setDuplicate(null);
              setError(null);
            }}
            onPick={(c) => {
              setDuplicate(c);
              setError(null);
            }}
          />
        </div>

        {isSelf ? (
          <p className="rounded-md border border-accent/40 bg-accent/10 px-3 py-2 text-xs text-accent">
            Pick a different contact — you cannot merge a contact into itself.
          </p>
        ) : null}

        {duplicate && !isSelf ? (
          <div className="rounded-md border border-hairline-faint bg-white/[0.02] p-3 text-xs">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <p className="eyebrow text-[10px] text-white/40">
                  Retire (duplicate)
                </p>
                <p className="truncate font-medium text-white/80">
                  {contactLabel(duplicate)}
                </p>
              </div>
              <ArrowRight className="h-4 w-4 shrink-0 text-white/40" />
              <div className="min-w-0 flex-1">
                <p className="eyebrow text-[10px] text-white/40">
                  Keep (primary)
                </p>
                <p className="truncate font-medium text-white">
                  {contactLabel(primaryContact)}
                </p>
              </div>
            </div>
            <p className="mt-2 text-white/50">
              Existing fields on the primary contact take precedence; missing
              fields and group memberships are copied over and the duplicate is
              soft-deleted.
            </p>
          </div>
        ) : null}

        {error ? (
          <p className="rounded-md border border-accent/40 bg-accent/10 px-3 py-2 text-xs text-accent">
            {error}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
