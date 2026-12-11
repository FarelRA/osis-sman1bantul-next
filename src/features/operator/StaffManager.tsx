"use client";

import { useState } from "react";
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
import { MapPin, Plus, Trash2 } from "lucide-react";

const ACTIONS = ["check_in", "payment", "merch", "location"] as const;

export function StaffAndLocations({
  formId,
  canManageStaff,
}: {
  formId: Id<"forms">;
  canManageStaff: boolean;
}) {
  return (
    <div className="space-y-4">
      <LocationsManager formId={formId} />
      {canManageStaff ? <StaffManager formId={formId} /> : null}
    </div>
  );
}

function LocationsManager({ formId }: { formId: Id<"forms"> }) {
  const locations = useQuery(api.operator.operator.listLocations, { formId });
  const upsertLocation = useMutation(api.operator.operator.upsertLocation);
  const [name, setName] = useState("");

  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2 text-base"><MapPin className="size-4" /> Locations</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <ul className="space-y-1 text-sm">
          {(locations ?? []).map((l) => (
            <li key={l._id} className="flex justify-between">
              <span>{l.name}</span>
              <Badge variant="secondary">{l.sortOrder}</Badge>
            </li>
          ))}
        </ul>
        <form
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!name.trim()) return;
            await upsertLocation({
              formId,
              name: name.trim(),
              sortOrder: (locations?.length ?? 0) + 1,
            });
            setName("");
          }}
        >
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Room / gate name" />
          <Button type="submit" size="sm"><Plus className="mr-1 size-4" /> Add</Button>
        </form>
      </CardContent>
    </Card>
  );
}

function StaffManager({ formId }: { formId: Id<"forms"> }) {
  const staff = useQuery(api.operator.operator.listStaff, { formId });
  const users = useQuery(api.users.listAssignableUsers);
  const upsertStaff = useMutation(api.operator.operator.upsertStaff);
  const removeStaff = useMutation(api.operator.operator.removeStaff);
  const locations = useQuery(api.operator.operator.listLocations, { formId });

  const [userId, setUserId] = useState<string>("");
  const [role, setRole] = useState<"operator" | "lead">("operator");
  const [actions, setActions] = useState<string[]>(["check_in", "merch", "location"]);
  const [locIds, setLocIds] = useState<string[]>([]);

  if (staff === undefined || users === undefined) return null;

  const userLabel = (id: Id<"users">) => {
    const u = users.find((x) => x._id === id);
    return u ? `${u.name ?? ""} ${u.email ?? ""}`.trim() || String(id) : String(id);
  };

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Team / Operators</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <ul className="space-y-2 text-sm">
          {staff.map((s) => (
            <li key={s._id} className="flex items-center justify-between rounded-lg border px-3 py-2">
              <span>
                {userLabel(s.userId)}{" "}
                <Badge variant="secondary">{s.role}</Badge>{" "}
                <span className="text-xs text-muted-foreground">{s.allowedActions.join(", ")}</span>
              </span>
              <Button
                type="button" variant="ghost" size="icon"
                onClick={async () => { await removeStaff({ id: s._id }); }}
                aria-label="Remove staff"
              >
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
        <form
          className="space-y-3"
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
              toast.success("Saved");
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "Failed");
            }
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>User</Label>
              <Select value={userId} onValueChange={setUserId}>
                <SelectTrigger><SelectValue placeholder="Select user" /></SelectTrigger>
                <SelectContent>
                  {users.map((u) => (
                    <SelectItem key={u._id} value={u._id}>
                      {u.name ?? u.email ?? u._id} ({u.role})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Role</Label>
              <Select value={role} onValueChange={(v) => setRole(v as "operator" | "lead")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="operator">operator</SelectItem>
                  <SelectItem value="lead">lead</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-2">
            <Label>Allowed actions</Label>
            <div className="flex flex-wrap gap-3">
              {ACTIONS.map((a) => (
                <label key={a} className="flex items-center gap-1.5 text-sm">
                  <Checkbox
                    checked={actions.includes(a)}
                    onCheckedChange={(checked) =>
                      setActions((prev) =>
                        checked ? [...prev, a] : prev.filter((x) => x !== a),
                      )
                    }
                  />
                  {a}
                </label>
              ))}
            </div>
          </div>
          {(locations ?? []).length > 0 ? (
            <div className="space-y-2">
              <Label>Restricted locations (empty = all)</Label>
              <div className="flex flex-wrap gap-3">
                {(locations ?? []).map((l) => (
                  <label key={l._id} className="flex items-center gap-1.5 text-sm">
                    <Checkbox
                      checked={locIds.includes(l._id)}
                      onCheckedChange={(checked) =>
                        setLocIds((prev) =>
                          checked ? [...prev, l._id] : prev.filter((x) => x !== l._id),
                        )
                      }
                    />
                    {l.name}
                  </label>
                ))}
              </div>
            </div>
          ) : null}
          <Button type="submit" size="sm">Assign</Button>
        </form>
      </CardContent>
    </Card>
  );
}
