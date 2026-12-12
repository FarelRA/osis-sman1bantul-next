"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ConfirmDeleteButton,
  FormSection,
  LocaleTabsList,
  TextField,
  TextareaField,
} from "@/features/dashboard/fields";
import { ImageUploadField } from "@/features/dashboard/useMediaUpload";
import { Plus } from "lucide-react";

type RoleKey = "chair" | "vice_chair" | "secretary" | "treasurer" | "coordinator" | "member";
const ROLE_KEYS: RoleKey[] = ["chair", "vice_chair", "secretary", "treasurer", "coordinator", "member"];

type Tr = { slug: string; name: string; description: string; vision: string; mission: string };
const emptyTr = (): Tr => ({ slug: "", name: "", description: "", vision: "", mission: "" });

export function DivisionsDashboard() {
  const t = useTranslations("Admin");
  const council = useTranslations("Council");
  const divisions = useQuery(api.content.divisions.listAdmin);
  const upsertDivision = useMutation(api.content.divisions.upsertDivision);
  const removeDivision = useMutation(api.content.divisions.removeDivision);
  const upsertMember = useMutation(api.content.divisions.upsertMember);
  const removeMember = useMutation(api.content.divisions.removeMember);
  const upsertProgram = useMutation(api.content.divisions.upsertProgram);
  const removeProgram = useMutation(api.content.divisions.removeProgram);

  const [selectedId, setSelectedId] = useState<Id<"divisions"> | "new" | null>(null);
  const [tab, setTab] = useState<"id" | "en">("id");
  const [kind, setKind] = useState<"core" | "division">("division");
  const [number, setNumber] = useState("");
  const [sortOrder, setSortOrder] = useState("10");
  const [imageStorageId, setImageStorageId] = useState<Id<"_storage"> | undefined>(undefined);
  const [teamPhotoStorageId, setTeamPhotoStorageId] = useState<Id<"_storage"> | undefined>(undefined);
  const [trId, setTrId] = useState<Tr>(emptyTr());
  const [trEn, setTrEn] = useState<Tr>(emptyTr());

  // member form
  const [memberId, setMemberId] = useState<Id<"members"> | null>(null);
  const [memberName, setMemberName] = useState("");
  const [memberRole, setMemberRole] = useState<RoleKey>("member");
  const [memberCustom, setMemberCustom] = useState("");
  const [memberIg, setMemberIg] = useState("");
  const [memberPhoto, setMemberPhoto] = useState<Id<"_storage"> | undefined>(undefined);
  const [memberSort, setMemberSort] = useState("1");

  // program form
  const [progId, setProgId] = useState<Id<"programs"> | null>(null);
  const [progTitleId, setProgTitleId] = useState("");
  const [progDescId, setProgDescId] = useState("");
  const [progTitleEn, setProgTitleEn] = useState("");
  const [progDescEn, setProgDescEn] = useState("");
  const [progSort, setProgSort] = useState("1");
  const [progRole, setProgRole] = useState("");

  const selected = divisions?.find((d) => d._id === selectedId);

  // React-docs pattern: adjust form state during render on selection change.
  const [prevSelectedId, setPrevSelectedId] = useState<typeof selectedId>(null);
  if (selectedId !== prevSelectedId) {
    setPrevSelectedId(selectedId);
    if (selectedId === "new") {
      setKind("division"); setNumber(""); setSortOrder("10");
      setImageStorageId(undefined); setTeamPhotoStorageId(undefined);
      setTrId(emptyTr()); setTrEn(emptyTr());
      return;
    }
    else if (selected) {
      setKind(selected.kind);
    setNumber(selected.number !== undefined ? String(selected.number) : "");
    setSortOrder(String(selected.sortOrder));
    setImageStorageId(selected.imageStorageId);
    setTeamPhotoStorageId(selected.teamPhotoStorageId);
    const toTr = (r: (typeof selected.translations)[number] | undefined): Tr =>
      r ? { slug: r.slug, name: r.name, description: r.description, vision: r.vision ?? "", mission: r.mission ?? "" } : emptyTr();
    setTrId(toTr(selected.translations.find((r) => r.locale === "id")));
    setTrEn(toTr(selected.translations.find((r) => r.locale === "en")));
    }
  }

  if (divisions === undefined) return <p className="p-6 text-sm text-muted-foreground">{t("loading")}</p>;
  const tr = tab === "id" ? trId : trEn;
  const setTr = tab === "id" ? setTrId : setTrEn;

  async function saveDivision() {
    try {
      const translations: Array<{
        locale: "id" | "en"; slug?: string; name: string; description: string; vision?: string; mission?: string;
      }> = [
        { locale: "id", slug: trId.slug || undefined, name: trId.name, description: trId.description, vision: trId.vision || undefined, mission: trId.mission || undefined },
      ];
      if (trEn.name.trim() || trEn.description.trim()) {
        translations.push({ locale: "en", slug: trEn.slug || undefined, name: trEn.name, description: trEn.description, vision: trEn.vision || undefined, mission: trEn.mission || undefined });
      }
      const id = await upsertDivision({
        id: selectedId === "new" ? undefined : (selectedId ?? undefined),
        base: {
          kind,
          number: number ? Number(number) : undefined,
          imageStorageId,
          teamPhotoStorageId,
          sortOrder: Number(sortOrder) || 0,
        },
        translations,
      });
      toast.success(t("saved"));
      setSelectedId(id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    }
  }

  async function saveMember() {
    if (selectedId === null || selectedId === "new") return;
    try {
      await upsertMember({
        id: memberId ?? undefined,
        divisionId: selectedId,
        name: memberName,
        roleKey: memberRole,
        customRole: memberCustom || undefined,
        photoStorageId: memberPhoto,
        instagram: memberIg || undefined,
        sortOrder: Number(memberSort) || 0,
      });
      toast.success(t("saved"));
      setMemberId(null); setMemberName(""); setMemberCustom(""); setMemberIg(""); setMemberPhoto(undefined);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    }
  }

  async function saveProgram() {
    if (selectedId === null || selectedId === "new") return;
    try {
      const translations: Array<{ locale: "id" | "en"; title: string; description: string }> = [
        { locale: "id", title: progTitleId, description: progDescId },
      ];
      if (progTitleEn.trim()) translations.push({ locale: "en", title: progTitleEn, description: progDescEn });
      await upsertProgram({
        id: progId ?? undefined,
        divisionId: selectedId,
        sortOrder: Number(progSort) || 1,
        role: progRole.trim() || undefined,
        translations,
      });
      toast.success(t("saved"));
      setProgId(null); setProgTitleId(""); setProgDescId(""); setProgTitleEn(""); setProgDescEn(""); setProgSort("1"); setProgRole("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("divisions")}</h1>
        <Button size="sm" onClick={() => setSelectedId("new")}>
          <Plus className="mr-1 size-4" /> {t("newItem")}
        </Button>
      </div>
      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
        <div className="space-y-2">
          {divisions.map((d) => {
            const name = d.translations.find((r) => r.locale === "id")?.name ?? d._id;
            return (
              <button
                key={d._id}
                onClick={() => setSelectedId(d._id)}
                className={`w-full rounded-lg border px-3 py-2 text-left text-sm ${selectedId === d._id ? "border-navy-600 bg-navy-50 dark:bg-navy-900/40" : "hover:bg-muted"}`}
              >
                <span className="line-clamp-1">{d.number ? `${d.number}. ` : ""}{name}</span>
                <span className="text-xs text-muted-foreground">{d.kind} · {d.members.length} {t("members")}</span>
              </button>
            );
          })}
        </div>

        {selectedId !== null ? (
          <div className="space-y-4">
            <FormSection title={t("content")}>
              <LocaleTabsList value={tab} onValueChange={(v) => setTab(v as "id" | "en")} />
              <TextField id="div-name" label={t("name")} value={tr.name} onChange={(v) => setTr({ ...tr, name: v })} />
              <TextField id="div-slug" label={`${t("slug")} (optional)`} value={tr.slug} onChange={(v) => setTr({ ...tr, slug: v })} />
              <TextareaField id="div-desc" label={t("description")} value={tr.description} onChange={(v) => setTr({ ...tr, description: v })} />
              <TextareaField id="div-vision" label={t("vision")} value={tr.vision} onChange={(v) => setTr({ ...tr, vision: v })} />
              <TextareaField id="div-mission" label={t("mission")} value={tr.mission} onChange={(v) => setTr({ ...tr, mission: v })} />
            </FormSection>
            <FormSection title={t("status")}>
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                  <label className="text-sm font-medium">{t("kind")}</label>
                  <Select value={kind} onValueChange={(v) => setKind(v as "core" | "division")}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="core">core</SelectItem>
                      <SelectItem value="division">division</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <TextField id="div-num" label={t("number")} type="number" value={number} onChange={setNumber} />
                <TextField id="div-sort" label={t("sortOrder")} type="number" value={sortOrder} onChange={setSortOrder} />
              </div>
              <ImageUploadField id="div-image" label={t("image")} storageId={imageStorageId} onChange={setImageStorageId} />
              <ImageUploadField id="div-team" label={t("teamPhoto")} storageId={teamPhotoStorageId} onChange={setTeamPhotoStorageId} />
            </FormSection>
            <div className="flex items-center gap-3">
              <Button onClick={saveDivision}>{t("save")}</Button>
              {selectedId !== "new" ? (
                <ConfirmDeleteButton
                  label={t("delete")}
                  confirmLabel={t("confirmDelete")}
                  onConfirm={async () => {
                    await removeDivision({ id: selectedId });
                    setSelectedId(null);
                  }}
                />
              ) : null}
            </div>

            {selectedId !== "new" && selected ? (
              <>
                <FormSection title={t("members")}>
                  <ul className="space-y-2">
                    {selected.members.map((m) => (
                      <li key={m._id} className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm">
                        <button
                          className="text-left"
                          onClick={() => {
                            setMemberId(m._id); setMemberName(m.name); setMemberRole(m.roleKey);
                            setMemberCustom(m.customRole ?? ""); setMemberIg(m.instagram ?? "");
                            setMemberPhoto(m.photoStorageId); setMemberSort(String(m.sortOrder));
                          }}
                        >
                          {m.name} <span className="text-muted-foreground">· {m.customRole ?? council(`roles.${m.roleKey}` as "roles.chair")}</span>
                        </button>
                        <ConfirmDeleteButton
                          label={t("delete")}
                          confirmLabel={t("confirmDelete")}
                          onConfirm={async () => {
                            try {
                              await removeMember({ id: m._id });
                              toast.success(t("saved"));
                            } catch (e) {
                              toast.error(e instanceof Error ? e.message : "Save failed");
                            }
                          }}
                        />
                      </li>
                    ))}
                  </ul>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <TextField id="mem-name" label={t("memberName")} value={memberName} onChange={setMemberName} />
                    <div className="space-y-2">
                      <label className="text-sm font-medium">{t("role")}</label>
                      <Select value={memberRole} onValueChange={(v) => setMemberRole(v as RoleKey)}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {ROLE_KEYS.map((r) => (
                            <SelectItem key={r} value={r}>{council(`roles.${r}` as "roles.chair")}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <TextField id="mem-custom" label={t("customRole")} value={memberCustom} onChange={setMemberCustom} />
                    <TextField id="mem-ig" label={t("instagramUrl")} value={memberIg} onChange={setMemberIg} />
                    <TextField id="mem-sort" label={t("sortOrder")} type="number" value={memberSort} onChange={setMemberSort} />
                  </div>
                  <ImageUploadField id="mem-photo" label={t("image")} storageId={memberPhoto} onChange={setMemberPhoto} />
                  <Button type="button" size="sm" onClick={saveMember}>{t("addMember")}</Button>
                </FormSection>

                <FormSection title={t("programs")}>
                  <ul className="space-y-2">
                    {selected.programs.map((p) => {
                      const title = p.translations.find((r) => r.locale === "id")?.title ?? p._id;
                      return (
                        <li key={p._id}>
                          <button
                            className="w-full rounded-lg border px-3 py-2 text-left text-sm hover:bg-muted"
                            onClick={() => {
                              setProgId(p._id);
                              setProgSort(String(p.sortOrder));
                              setProgTitleId(p.translations.find((r) => r.locale === "id")?.title ?? "");
                              setProgDescId(p.translations.find((r) => r.locale === "id")?.description ?? "");
                              setProgTitleEn(p.translations.find((r) => r.locale === "en")?.title ?? "");
                              setProgDescEn(p.translations.find((r) => r.locale === "en")?.description ?? "");
                              setProgRole(p.role ?? "");
                            }}
                          >
                            {title}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  <TextField id="prog-title-id" label={`${t("title")} (ID)`} value={progTitleId} onChange={setProgTitleId} />
                  <TextareaField id="prog-desc-id" label={t("description")} value={progDescId} onChange={setProgDescId} />
                  <TextField id="prog-title-en" label={`${t("title")} (EN)`} value={progTitleEn} onChange={setProgTitleEn} />
                  <TextareaField id="prog-desc-en" label={`${t("description")} (EN)`} value={progDescEn} onChange={setProgDescEn} />
                  <TextField id="prog-sort" label={t("sortOrder")} type="number" value={progSort} onChange={setProgSort} />
                  <TextField id="prog-role" label={t("programRole")} value={progRole} onChange={setProgRole} />
                  <div className="flex gap-2">
                    <Button type="button" size="sm" onClick={saveProgram}>{t("addProgram")}</Button>
                    {progId ? (
                      <ConfirmDeleteButton
                        label={t("delete")}
                        confirmLabel={t("confirmDelete")}
                        onConfirm={async () => {
                          try {
                            await removeProgram({ id: progId });
                            setProgId(null); setProgTitleId(""); setProgDescId(""); setProgTitleEn(""); setProgDescEn(""); setProgSort("1"); setProgRole("");
                            toast.success(t("saved"));
                          } catch (e) {
                            toast.error(e instanceof Error ? e.message : "Save failed");
                          }
                        }}
                      />
                    ) : null}
                  </div>
                </FormSection>
              </>
            ) : null}
          </div>
        ) : null}
      </div>
    </main>
  );
}
