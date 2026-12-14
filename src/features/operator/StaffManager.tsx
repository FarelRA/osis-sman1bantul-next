"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDeleteButton } from "@/features/dashboard/fields";
import { MapPin, Plus } from "lucide-react";
import { formatDateTime } from "@/lib/format";
import { useLocale } from "next-intl";

const ACTIONS = ["check_in", "payment", "merch", "location"] as const;
type StaffRole = "operator" | "lead";

export function StaffManager({ formId }: { formId: Id<"forms"> }) {
  const t = useTranslations("Operator");
  const adminT = useTranslations("Admin");
  const me = useQuery(api.users.getMe);
  const staffScope = useQuery(api.operator.operator.myStaff, { formId });
  const canPickUsers = me?.role === "site_admin" || me?.role === "form_admin";

  const locations = useQuery(
    api.operator.operator.listLocations,
    staffScope ? { formId } : "skip",
  );
  const staff = useQuery(
    api.operator.operator.listStaff,
    staffScope?.isLead ? { formId } : "skip",
  );
  const assignable = useQuery(
    api.users.listAssignableUsers,
    canPickUsers ? {} : "skip",
  );
  const upsertLocation = useMutation(api.operator.operator.upsertLocation);
  const swapLocations = useMutation(api.operator.operator.swapLocations);
  const removeLocation = useMutation(api.operator.operator.removeLocation);
  const upsertStaff = useMutation(api.operator.operator.upsertStaff);
  const removeStaff = useMutation(api.operator.operator.removeStaff);
  const inviteOperator = useMutation(api.operator.operator.inviteOperator);
  const bulkInviteOperators = useMutation(api.operator.operator.bulkInviteOperators);
  const [bulkEmails, setBulkEmails] = useState("");
  const [inviteAllStations, setInviteAllStations] = useState(false);
  const pendingInvites = useQuery(
    api.operator.operator.listPendingInvites,
    staffScope?.isLead ? { formId } : "skip",
  );
  const revokeOperatorInvite = useMutation(api.operator.operator.revokeOperatorInvite);
  const resendOperatorInvite = useMutation(api.operator.operator.resendOperatorInvite);
  const locale = useLocale();
  const [editingStaffId, setEditingStaffId] = useState<string | null>(null);
  const [editRole, setEditRole] = useState<StaffRole>("operator");
  const [editActions, setEditActions] = useState<string[]>([]);
  const [editLocIds, setEditLocIds] = useState<string[]>([]);
  const [editActive, setEditActive] = useState(true);
  const [editAllStations, setEditAllStations] = useState(false);
  const [editingLocId, setEditingLocId] = useState<string | null>(null);
  const [locEditName, setLocEditName] = useState("");

  const [locName, setLocName] = useState("");
  const [userId, setUserId] = useState("");
  const [role, setRole] = useState<StaffRole>("operator");
  const [actions, setActions] = useState<string[]>(["check_in", "merch", "location"]);
  const [locIds, setLocIds] = useState<string[]>([]);
  const [assignAllStations, setAssignAllStations] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<StaffRole>("operator");
  const [inviteActions, setInviteActions] = useState<string[]>([
    "check_in",
    "merch",
    "location",
  ]);
  const [inviteLocIds, setInviteLocIds] = useState<string[]>([]);

  if (staffScope === undefined) {
    return <p className="p-6 text-sm text-muted-foreground">{adminT("loading")}</p>;
  }
  if (staffScope === null || !staffScope.isLead) {
    return (
      <main className="mx-auto max-w-lg px-4 py-16 text-center">
        <p className="text-muted-foreground">{t("noAccess")}</p>
      </main>
    );
  }

  const actionLabel = (a: string) =>
    a === "check_in"
      ? t("checkIn")
      : a === "merch"
        ? t("merch")
        : a === "payment"
          ? t("verifyPayment")
          : t("setLocation");
  const staffRoleLabel = (r: string) => (r === "lead" ? t("staffLead") : t("staffOperator"));

  const actionCheckboxes = (
    values: string[],
    setValues: (updater: (prev: string[]) => string[]) => void,
    idPrefix: string,
  ) => (
    <div className="flex flex-wrap gap-3">
      {ACTIONS.map((a) => (
        <label key={a} className="flex items-center gap-1.5 text-sm" htmlFor={`${idPrefix}-${a}`}>
          <Checkbox
            id={`${idPrefix}-${a}`}
            checked={values.includes(a)}
            onCheckedChange={(checked) =>
              setValues((prev) => (checked ? [...prev, a] : prev.filter((x) => x !== a)))
            }
          />
          {actionLabel(a)}
        </label>
      ))}
    </div>
  );

  const locationCheckboxes = (values: string[], setValues: (updater: (prev: string[]) => string[]) => void, idPrefix: string) =>
    (locations ?? []).length > 0 ? (
      <div className="flex flex-wrap gap-3">
        {(locations ?? []).map((l) => (
          <label key={l._id} className="flex items-center gap-1.5 text-sm" htmlFor={`${idPrefix}-${l._id}`}>
            <Checkbox
              id={`${idPrefix}-${l._id}`}
              checked={values.includes(l._id)}
              onCheckedChange={(checked) =>
                setValues((prev) =>
                  checked ? [...prev, l._id] : prev.filter((x) => x !== l._id),
                )
              }
            />
            {l.name}
          </label>
        ))}
      </div>
    ) : null;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <MapPin className="size-4" /> {t("locationsTitle")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <ul className="space-y-1 text-sm">
            {(locations ?? []).map((l, idx) => (
              <li key={l._id} className="space-y-2">
                <div className="flex items-center justify-between">
                <span>{l.name}</span>
                <span className="flex items-center gap-2">
                  <Badge variant="secondary">{l.sortOrder}</Badge>
                  <Button
                    type="button" variant="outline" size="sm"
                    onClick={() => {
                      setEditingLocId(editingLocId === l._id ? null : l._id);
                      setLocEditName(l.name);
                    }}
                  >
                    {t("rename")}
                  </Button>
                  <Button
                    type="button" variant="outline" size="sm"
                    disabled={idx === 0}
                    aria-label={t("moveUp")}
                    onClick={async () => {
                      const prev = (locations ?? [])[idx - 1];
                      if (!prev) return;
                      try {
                        await swapLocations({ formId, idA: l._id, idB: prev._id });
                      } catch (e) {
                        toast.error(e instanceof Error ? e.message : "Failed");
                      }
                    }}
                  >
                    ↑
                  </Button>
                  <Button
                    type="button" variant="outline" size="sm"
                    disabled={idx === (locations ?? []).length - 1}
                    aria-label={t("moveDown")}
                    onClick={async () => {
                      const next = (locations ?? [])[idx + 1];
                      if (!next) return;
                      try {
                        await swapLocations({ formId, idA: l._id, idB: next._id });
                      } catch (e) {
                        toast.error(e instanceof Error ? e.message : "Failed");
                      }
                    }}
                  >
                    ↓
                  </Button>
                  <ConfirmDeleteButton
                    label={adminT("delete")}
                    confirmLabel={adminT("confirmDelete")}
                    onConfirm={async () => {
                      try {
                        await removeLocation({ id: l._id });
                        toast.success(adminT("saved"));
                      } catch (e) {
                        toast.error(e instanceof Error ? e.message : "Failed");
                      }
                    }}
                  />
                </span>
                </div>
                {editingLocId === l._id ? (
                  <form
                    className="flex gap-2"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!locEditName.trim()) return;
                      try {
                        await upsertLocation({ id: l._id, formId, name: locEditName.trim(), sortOrder: l.sortOrder });
                        setEditingLocId(null);
                        toast.success(adminT("saved"));
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : "Failed");
                      }
                    }}
                  >
                    <Input
                      value={locEditName}
                      onChange={(e) => setLocEditName(e.target.value)}
                      aria-label={t("rename")}
                    />
                    <Button type="submit" size="sm">{t("save")}</Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => setEditingLocId(null)}>
                      {t("cancel")}
                    </Button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
          <form
            className="flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!locName.trim()) return;
              try {
                await upsertLocation({
                  formId,
                  name: locName.trim(),
                  sortOrder: (locations?.length ?? 0) + 1,
                });
                setLocName("");
                toast.success(adminT("saved"));
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Failed");
              }
            }}
          >
            <Input
              value={locName}
              onChange={(e) => setLocName(e.target.value)}
              placeholder={t("locationName")}
              aria-label={t("locationName")}
            />
            <Button type="submit" size="sm">
              <Plus className="mr-1 size-4" /> {t("addLocation")}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">{t("staffTitle")}</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <ul className="space-y-2 text-sm">
            {(staff ?? []).map((s) => (
              <li key={s._id} className="space-y-3 rounded-lg border px-3 py-2">
                <div className="flex items-center justify-between">
                <span>
                  {[s.name ?? "", s.email ?? ""].join(" ").trim() || String(s.userId)}{" "}
                  <Badge variant="secondary">{staffRoleLabel(s.role)}</Badge>{" "}
                  {!s.active ? <Badge variant="outline">{t("inactive")}</Badge> : null}{" "}
                  <span className="text-xs text-muted-foreground">
                    {s.allowedActions.map(actionLabel).join(", ")}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <Button
                    type="button" variant="outline" size="sm"
                    onClick={() => {
                      if (editingStaffId === s._id) {
                        setEditingStaffId(null);
                        return;
                      }
                      setEditingStaffId(s._id);
                      setEditRole(s.role);
                      setEditActions(s.allowedActions);
                      setEditLocIds(s.allowedLocationIds);
                      setEditAllStations(s.allStations === true);
                      setEditActive(s.active);
                    }}
                  >
                    {t("editStaff")}
                  </Button>
                <ConfirmDeleteButton
                  label={t("removeStaff")}
                  confirmLabel={adminT("confirmDelete")}
                  onConfirm={async () => {
                    try {
                      await removeStaff({ id: s._id });
                      toast.success(adminT("saved"));
                    } catch (e) {
                      toast.error(e instanceof Error ? e.message : "Failed");
                    }
                  }}
                />
                </span>
                </div>
                {editingStaffId === s._id ? (
                  <form
                    className="space-y-3 border-t pt-3"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await upsertStaff({
                          id: s._id,
                          userId: s.userId,
                          formId,
                          role: editRole,
                          allowedActions: editActions as never,
                          allowedLocationIds: editLocIds as Id<"formLocations">[],
                          allStations: editAllStations,
                          active: editActive,
                        });
                        setEditingStaffId(null);
                        toast.success(adminT("saved"));
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : "Failed");
                      }
                    }}
                  >
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor={`edit-role-${s._id}`}>{t("staffLead")}/{t("staffOperator")}</Label>
                        <Select value={editRole} onValueChange={(v) => setEditRole(v as StaffRole)}>
                          <SelectTrigger id={`edit-role-${s._id}`}><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="operator">{t("staffOperator")}</SelectItem>
                            <SelectItem value="lead">{t("staffLead")}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <label className="flex items-center gap-2 self-end text-sm" htmlFor={`edit-active-${s._id}`}>
                        <Checkbox
                          id={`edit-active-${s._id}`}
                          checked={editActive}
                          onCheckedChange={(c) => setEditActive(c === true)}
                        />
                        {t("active")}
                      </label>
                    </div>
                    <div className="space-y-2">
                      <Label>{t("allowedActions")}</Label>
                      {actionCheckboxes(editActions, (u) => setEditActions(u(editActions)), `edit-${s._id}-action`)}
                    </div>
                    <div className="space-y-2">
                      <Label>{t("locationsTitle")}</Label>
                      {locationCheckboxes(editLocIds, (u) => setEditLocIds(u(editLocIds)), `edit-${s._id}-loc`)}
                      <label className="flex items-center gap-2 text-sm" htmlFor={`edit-all-stations-${s._id}`}>
                        <Checkbox
                          id={`edit-all-stations-${s._id}`}
                          checked={editAllStations}
                          onCheckedChange={(c) => setEditAllStations(c === true)}
                        />
                        {t("allStations")}
                      </label>
                    </div>
                    <div className="flex gap-2">
                      <Button type="submit" size="sm">{t("save")}</Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => setEditingStaffId(null)}>
                        {t("cancel")}
                      </Button>
                    </div>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>

          {canPickUsers && assignable ? (
            <form
              className="space-y-3 border-t pt-4"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!userId) return;
                try {
                  await upsertStaff({
                    userId: userId as Id<"users">,
                    formId,
                    role,
                    allowedActions: actions as never,
                    allowedLocationIds: locIds as Id<"formLocations">[],
                    allStations: assignAllStations,
                  });
                  toast.success(adminT("saved"));
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Failed");
                }
              }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="staff-user">{t("selectUser")}</Label>
                  <Select value={userId} onValueChange={setUserId}>
                    <SelectTrigger id="staff-user"><SelectValue placeholder={t("selectUser")} /></SelectTrigger>
                    <SelectContent>
                      {assignable.map((u) => (
                        <SelectItem key={u._id} value={u._id}>
                          {u.name ?? u.email ?? u._id} ({u.role})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="staff-role">{t("staffLead")}/{t("staffOperator")}</Label>
                  <Select value={role} onValueChange={(v) => setRole(v as StaffRole)}>
                    <SelectTrigger id="staff-role"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="operator">{t("staffOperator")}</SelectItem>
                      <SelectItem value="lead">{t("staffLead")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-2">
                <Label>{t("allowedActions")}</Label>
                {actionCheckboxes(actions, (u) => setActions(u(actions)), "assign-action")}
              </div>
              <div className="space-y-2">
                <Label>{t("locationsTitle")}</Label>
                {locationCheckboxes(locIds, (u) => setLocIds(u(locIds)), "assign-loc")}
                <label className="flex items-center gap-2 text-sm" htmlFor="assign-all-stations">
                  <Checkbox
                    id="assign-all-stations"
                    checked={assignAllStations}
                    onCheckedChange={(c) => setAssignAllStations(c === true)}
                  />
                  {t("allStations")}
                </label>
              </div>
              <Button type="submit" size="sm">{t("saveStaff")}</Button>
            </form>
          ) : null}

          <form
            className="space-y-3 border-t pt-4"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!inviteEmail.trim()) return;
              try {
                await inviteOperator({
                  formId,
                  email: inviteEmail.trim(),
                  staffRole: inviteRole,
                  allowedActions: inviteActions as never,
                  allowedLocationIds: inviteLocIds as Id<"formLocations">[],
                  allStations: inviteAllStations,
                });
                setInviteEmail("");
                toast.success(adminT("saved"));
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Failed");
              }
            }}
          >
            <p className="text-sm font-medium">{t("inviteOperator")}</p>
            <p className="text-xs text-muted-foreground">{t("inviteNote")}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="invite-email">{t("operatorEmail")}</Label>
                <Input
                  id="invite-email"
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="invite-role">{t("staffLead")}/{t("staffOperator")}</Label>
                <Select value={inviteRole} onValueChange={(v) => setInviteRole(v as StaffRole)}>
                  <SelectTrigger id="invite-role"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="operator">{t("staffOperator")}</SelectItem>
                    <SelectItem value="lead">{t("staffLead")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label>{t("allowedActions")}</Label>
              {actionCheckboxes(inviteActions, (u) => setInviteActions(u(inviteActions)), "invite-action")}
            </div>
            <div className="space-y-2">
              <Label>{t("locationsTitle")}</Label>
              {locationCheckboxes(inviteLocIds, (u) => setInviteLocIds(u(inviteLocIds)), "invite-loc")}
              <p className="text-xs text-muted-foreground">{t("allStationsHint")}</p>
            </div>
            <label className="flex items-center gap-2 text-sm" htmlFor="invite-all-stations">
              <Checkbox
                id="invite-all-stations"
                checked={inviteAllStations}
                onCheckedChange={(c) => setInviteAllStations(c === true)}
              />
              {t("allStations")}
            </label>
            <Button type="submit" size="sm">{t("inviteOperator")}</Button>
          </form>

          <form
            className="space-y-3 border-t pt-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const emails = bulkEmails
                .split(/[\s,;]+/)
                .map((s) => s.trim())
                .filter(Boolean);
              if (emails.length === 0) return;
              try {
                const res = await bulkInviteOperators({
                  formId,
                  emails,
                  staffRole: inviteRole,
                  allowedActions: inviteActions as never,
                  allowedLocationIds: inviteLocIds as Id<"formLocations">[],
                  allStations: inviteAllStations,
                });
                toast.success(
                  res.failed.length > 0
                    ? `${t("bulkInvited")} (${res.created.length}) · ${t("bulkFailed", { count: res.failed.length })}`
                    : `${t("bulkInvited")} (${res.created.length})`,
                );
                if (res.failed.length === 0) setBulkEmails("");
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Failed");
              }
            }}
          >
            <p className="text-sm font-medium">{t("bulkInvite")}</p>
            <Textarea
              aria-label={t("bulkEmails")}
              placeholder={t("bulkEmails")}
              value={bulkEmails}
              onChange={(e) => setBulkEmails(e.target.value)}
              rows={4}
            />
            <Button type="submit" size="sm" variant="outline">
              {t("bulkInvite")}
            </Button>
          </form>

          {pendingInvites && pendingInvites.length > 0 ? (
            <div className="space-y-2 border-t pt-4">
              <p className="text-sm font-medium">{t("pendingInvites")}</p>
              <ul className="space-y-2 text-sm">
                {pendingInvites.map((inv) => (
                  <li key={inv._id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2">
                    <span>
                      {inv.email}{" "}
                      <span className="text-xs text-muted-foreground">
                        {formatDateTime(inv.expiresAt, locale)}
                      </span>
                    </span>
                    <span className="flex gap-2">
                      <Button
                        type="button" variant="outline" size="sm"
                        onClick={async () => {
                          try {
                            await resendOperatorInvite({ id: inv._id });
                            toast.success(adminT("saved"));
                          } catch (e) {
                            toast.error(e instanceof Error ? e.message : "Failed");
                          }
                        }}
                      >
                        {t("resendInvite")}
                      </Button>
                      <ConfirmDeleteButton
                        label={t("revokeInvite")}
                        confirmLabel={adminT("confirmDelete")}
                        onConfirm={async () => {
                          try {
                            await revokeOperatorInvite({ id: inv._id });
                            toast.success(adminT("saved"));
                          } catch (e) {
                            toast.error(e instanceof Error ? e.message : "Failed");
                          }
                        }}
                      />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
