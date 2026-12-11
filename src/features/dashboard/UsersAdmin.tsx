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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/format";

const ROLES = ["pending", "operator", "form_admin", "site_admin"] as const;
type Role = (typeof ROLES)[number];

export function UsersAdmin() {
  const t = useTranslations("Admin");
  const users = useQuery(api.users.listUsers);
  const invites = useQuery(api.users.listInvites);
  const setRole = useMutation(api.users.setUserRole);
  const createInvite = useMutation(api.users.createInvite);
  const revokeInvite = useMutation(api.users.revokeInvite);

  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Role>("operator");

  const roleLabel = (role: string) =>
    role === "site_admin"
      ? t("roleSiteAdmin")
      : role === "form_admin"
        ? t("roleFormAdmin")
        : role === "operator"
          ? t("roleOperator")
          : t("rolePending");

  if (users === undefined || invites === undefined) {
    return <p className="p-6 text-sm text-muted-foreground">{t("loading")}</p>;
  }

  return (
    <main className="mx-auto w-full max-w-5xl space-y-6 px-4 py-8">
      <h1 className="text-2xl font-bold">{t("users")}</h1>

      <Card>
        <CardHeader><CardTitle>{t("invite")}</CardTitle></CardHeader>
        <CardContent>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await createInvite({ email, role: inviteRole as "site_admin" | "form_admin" | "operator" });
                toast.success(t("saved"));
                setEmail("");
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Failed");
              }
            }}
          >
            <div className="min-w-64 flex-1 space-y-2">
              <Label htmlFor="invite-email">{t("email")}</Label>
              <Input id="invite-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>{t("role")}</Label>
              <Select value={inviteRole} onValueChange={(v) => setInviteRole(v as Role)}>
                <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="operator">{t("roleOperator")}</SelectItem>
                  <SelectItem value="form_admin">{t("roleFormAdmin")}</SelectItem>
                  <SelectItem value="site_admin">{t("roleSiteAdmin")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button type="submit">{t("invite")}</Button>
          </form>
          {invites.filter((i) => !i.acceptedAt).length > 0 ? (
            <ul className="mt-4 space-y-2 text-sm">
              {invites
                .filter((i) => !i.acceptedAt)
                .map((inv) => (
                  <li key={inv._id} className="flex items-center justify-between rounded-lg border px-3 py-2">
                    <span>{inv.email} <Badge variant="secondary">{roleLabel(inv.role)}</Badge></span>
                    <Button
                      type="button" variant="ghost" size="sm"
                      onClick={async () => { await revokeInvite({ inviteId: inv._id }); }}
                    >
                      {t("revoke")}
                    </Button>
                  </li>
                ))}
            </ul>
          ) : null}
        </CardContent>
      </Card>

      {users.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("noUsers")}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("email")}</TableHead>
              <TableHead>{t("role")}</TableHead>
              <TableHead>Last sign-in</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((u) => (
              <TableRow key={u._id}>
                <TableCell>
                  <div className="font-medium">{u.name ?? u.username ?? "—"}</div>
                  <div className="text-xs text-muted-foreground">
                    {u.email ?? (u.username ? `@${u.username}` : "")}
                  </div>
                </TableCell>
                <TableCell>
                  <Select
                    value={u.role}
                    onValueChange={async (v) => {
                      try {
                        await setRole({ userId: u._id as Id<"users">, role: v as Role });
                        toast.success(t("saved"));
                      } catch (e) {
                        toast.error(e instanceof Error ? e.message : "Failed");
                      }
                    }}
                  >
                    <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {ROLES.map((r) => (
                        <SelectItem key={r} value={r}>{roleLabel(r)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">
                  {u.lastSignInAt ? formatDateTime(u.lastSignInAt, "id") : "—"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </main>
  );
}
