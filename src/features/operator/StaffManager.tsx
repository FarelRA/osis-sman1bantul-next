"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  const removeLocation = useMutation(api.operator.operator.removeLocation);
  const upsertStaff = useMutation(api.operator.operator.upsertStaff);
  const removeStaff = useMutation(api.operator.operator.removeStaff);
  const inviteOperator = useMutation(api.operator.operator.inviteOperator);

  const [locName, setLocName] = useState("");
  const [userId, setUserId] = useState("");
  const [role, setRole] = useState<StaffRole>("operator");
  const [actions, setActions] = useState<string[]>(["check_in", "merch", "location"]);
  const [locIds, setLocIds] = useState<string[]>([]);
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
            {(locations ?? []).map((l) => (
              <li key={l._id} className="flex items-center justify-between">
                <span>{l.name}</span>
                <span className="flex items-center gap-2">
                  <Badge variant="secondary">{l.sortOrder}</Badge>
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
              <li key={s._id} className="flex items-center justify-between rounded-lg border px-3 py-2">
                <span>
                  {[s.name ?? "", s.email ?? ""].join(" ").trim() || String(s.userId)}{" "}
                  <Badge variant="secondary">{staffRoleLabel(s.role)}</Badge>{" "}
                  {!s.active ? <Badge variant="outline">{t("active")}: off</Badge> : null}{" "}
                  <span className="text-xs text-muted-foreground">
                    {s.allowedActions.map(actionLabel).join(", ")}
                  </span>
                </span>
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
            </div>
            <Button type="submit" size="sm">{t("inviteOperator")}</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
