import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Pencil, Trash2, UserPlus, Users, X } from "lucide-react";
import { useState } from "react";
import { ContactPicker } from "@/components/contact-picker";
import { PropertyTable } from "@/components/property-table";
import { StatCard } from "@/components/stat-card";
import {
  EmptyState,
  ErrorState,
  PageHeader,
  TableSkeleton,
} from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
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
  addGroupMember,
  type Contact,
  deleteGroup,
  getGroup,
  qk,
  removeGroupMember,
} from "@/lib/admin-api";
import { ApiError } from "@/lib/api";
import { formatDateTime, formatNumber } from "@/lib/format";
import { ContactDetailDrawer } from "./contacts/contact-detail-drawer";
import { GroupFormDrawer } from "./groups/group-form-drawer";

/**
 * Interactive Group detail — edit traits, delete the group, and add/remove
 * members alongside the group's stats, properties, and recent tagged events.
 */
export function GroupDetailView({
  groupType,
  groupKey,
}: {
  groupType: string;
  groupKey: string;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [selectedContactId, setSelectedContactId] = useState<string | null>(
    null,
  );
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [memberPickerValue, setMemberPickerValue] = useState("");
  const [pickedContact, setPickedContact] = useState<Contact | null>(null);
  const [memberRole, setMemberRole] = useState("");
  const [removingContactId, setRemovingContactId] = useState<string | null>(
    null,
  );

  const query = useQuery({
    queryKey: qk.group(groupType, groupKey),
    queryFn: () => getGroup(groupType, groupKey),
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteGroup(groupType, groupKey),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["groups"] });
      void queryClient.invalidateQueries({ queryKey: qk.groupTypes });
      toast({
        title: "Group deleted",
        description: `${group?.displayName || groupKey} has been removed.`,
      });
      setConfirmDelete(false);
      void navigate({ to: "/groups" });
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Delete failed",
        description:
          err instanceof ApiError ? err.message : "Could not delete group.",
      });
      setConfirmDelete(false);
    },
  });

  const addMemberMutation = useMutation({
    mutationFn: () => {
      if (!pickedContact) {
        throw new Error("Select a contact to add.");
      }
      return addGroupMember(groupType, groupKey, {
        contactId: pickedContact.id,
        ...(memberRole.trim() ? { role: memberRole.trim() } : {}),
      });
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({
        queryKey: qk.group(groupType, groupKey),
      });
      void queryClient.invalidateQueries({ queryKey: ["groups"] });
      if (pickedContact) {
        void queryClient.invalidateQueries({
          queryKey: qk.contact(pickedContact.id),
        });
      }
      toast({
        title: res.created ? "Member added" : "Already a member",
        description: pickedContact
          ? (pickedContact.email ??
            pickedContact.externalId ??
            pickedContact.id)
          : undefined,
      });
      setMemberPickerValue("");
      setPickedContact(null);
      setMemberRole("");
      setAddMemberOpen(false);
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not add member",
        description:
          err instanceof ApiError
            ? err.message
            : err instanceof Error
              ? err.message
              : "Unexpected error.",
      });
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: (contactId: string) => {
      setRemovingContactId(contactId);
      return removeGroupMember(groupType, groupKey, contactId);
    },
    onSuccess: (_res, contactId) => {
      void queryClient.invalidateQueries({
        queryKey: qk.group(groupType, groupKey),
      });
      void queryClient.invalidateQueries({ queryKey: ["groups"] });
      void queryClient.invalidateQueries({ queryKey: qk.contact(contactId) });
      toast({
        title: "Member removed",
      });
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not remove member",
        description:
          err instanceof ApiError ? err.message : "Unexpected error.",
      });
    },
    onSettled: () => {
      setRemovingContactId(null);
    },
  });

  const group = query.data?.group;

  return (
    <div className="space-y-6">
      <Link
        to="/groups"
        className="inline-flex items-center gap-1 text-sm text-white/50 hover:text-white/80"
      >
        <ArrowLeft className="h-4 w-4" />
        Groups
      </Link>

      {query.isPending ? (
        <TableSkeleton />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : !group ? null : (
        <>
          <PageHeader
            title={group.displayName || group.groupKey}
            description={group.groupKey}
            action={
              <div className="flex items-center gap-2">
                <Button variant="outline" onClick={() => setEditOpen(true)}>
                  <Pencil className="h-4 w-4" />
                  Edit Group
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 className="h-4 w-4" />
                  Delete Group
                </Button>
              </div>
            }
          />

          <div className="flex flex-wrap items-center gap-2">
            <code className="rounded border border-hairline-faint bg-white/[0.04] px-1.5 py-0.5 font-mono text-white/70 text-xs">
              {group.groupType}
            </code>
            <span className="text-sm text-white/50">
              key{" "}
              <code className="font-mono text-accent">{group.groupKey}</code>
            </span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <StatCard
              label="Members"
              value={formatNumber(group.memberCount)}
              icon={Users}
            />
            <StatCard
              label="First seen"
              value={formatDateTime(group.firstSeenAt)}
            />
            <StatCard
              label="Last seen"
              value={formatDateTime(group.lastSeenAt)}
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Properties</CardTitle>
            </CardHeader>
            <CardContent>
              <PropertyTable
                properties={group.properties}
                emptyLabel="No group properties."
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
              <div className="space-y-1">
                <CardTitle>Members</CardTitle>
                <p className="text-xs text-white/40">
                  Most recently joined contacts in this group.
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setAddMemberOpen((prev) => !prev)}
              >
                <UserPlus className="h-3.5 w-3.5" />
                Add Member
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              {addMemberOpen ? (
                <form
                  className="flex flex-wrap items-center gap-2 rounded-md border border-hairline-faint bg-white/[0.02] p-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    addMemberMutation.mutate();
                  }}
                >
                  <ContactPicker
                    ariaLabel="Contact to add"
                    className="min-w-[16rem] flex-1"
                    value={memberPickerValue}
                    placeholder="Pick a contact by email or external ID…"
                    allowClear
                    onChange={(next) => {
                      setMemberPickerValue(next);
                      if (!next) setPickedContact(null);
                    }}
                    onPick={(c) => setPickedContact(c)}
                  />
                  <Input
                    aria-label="Member role"
                    placeholder="Role (optional, e.g. admin)"
                    className="w-48"
                    value={memberRole}
                    onChange={(e) => setMemberRole(e.target.value)}
                  />
                  <Button
                    type="submit"
                    size="sm"
                    disabled={!pickedContact || addMemberMutation.isPending}
                  >
                    {addMemberMutation.isPending ? "Adding…" : "Add"}
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 text-white/50 hover:text-white"
                    aria-label="Cancel add member"
                    onClick={() => {
                      setAddMemberOpen(false);
                      setMemberPickerValue("");
                      setPickedContact(null);
                      setMemberRole("");
                    }}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </form>
              ) : null}

              {group.recentMembers.length === 0 ? (
                <EmptyState
                  title="No members"
                  description="No contacts are associated with this group yet."
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Contact</TableHead>
                      <TableHead>Role</TableHead>
                      <TableHead>Joined</TableHead>
                      <TableHead className="w-24 text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {group.recentMembers.map((m) => (
                      <TableRow
                        key={m.contactId}
                        className="cursor-pointer"
                        onClick={() => setSelectedContactId(m.contactId)}
                      >
                        <TableCell>
                          <span className="text-white/90">
                            {m.email || m.externalId || m.contactId}
                          </span>
                          {m.email && m.externalId ? (
                            <span className="block font-mono text-xs text-white/50">
                              {m.externalId}
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-white/60">
                          {m.role ?? "—"}
                        </TableCell>
                        <TableCell className="text-white/60">
                          {formatDateTime(m.joinedAt)}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs text-white/50 hover:bg-red-500/10 hover:text-red-400"
                            disabled={removingContactId === m.contactId}
                            onClick={(e) => {
                              e.stopPropagation();
                              removeMemberMutation.mutate(m.contactId);
                            }}
                          >
                            {removingContactId === m.contactId
                              ? "Removing…"
                              : "Remove"}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Recent events</CardTitle>
              <p className="text-xs text-white/40">
                Events tagged with this group, newest first.
              </p>
            </CardHeader>
            <CardContent>
              {group.recentEvents.length === 0 ? (
                <EmptyState
                  title="No events"
                  description="No events tagged with this group have been ingested yet."
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Event</TableHead>
                      <TableHead>User</TableHead>
                      <TableHead>Occurred</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {group.recentEvents.map((e) => (
                      <TableRow key={e.id}>
                        <TableCell className="font-mono text-xs text-white/90">
                          {e.event}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-white/60">
                          {e.userId}
                        </TableCell>
                        <TableCell className="text-white/60">
                          {formatDateTime(e.occurredAt)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </>
      )}

      <ContactDetailDrawer
        contactId={selectedContactId}
        onClose={() => setSelectedContactId(null)}
      />

      {group ? (
        <GroupFormDrawer
          open={editOpen}
          onClose={() => setEditOpen(false)}
          group={group}
        />
      ) : null}

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => deleteMutation.mutate()}
        title="Delete this group?"
        description={`Soft-deletes ${group?.displayName || groupKey} (${groupType}). Existing contacts are unaffected.`}
        confirmLabel="Delete group"
        destructive
        loading={deleteMutation.isPending}
      />
    </div>
  );
}
