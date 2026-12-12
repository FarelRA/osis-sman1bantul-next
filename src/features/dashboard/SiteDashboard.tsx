"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Plus, Trash2 } from "lucide-react";
import { FormSection, LocaleTabsList, TextField, TextareaField } from "@/features/dashboard/fields";

type ActivityDraft = { title: string; description: string };

type Form = {
  name: string; tagline: string; vision: string; mission: string; aboutMarkdown: string;
  address: string; email: string; instagram: string; tiktok: string; facebook: string; whatsapp: string;
  activities: ActivityDraft[];
};
const empty = (): Form => ({
  name: "", tagline: "", vision: "", mission: "", aboutMarkdown: "",
  address: "", email: "", instagram: "", tiktok: "", facebook: "", whatsapp: "",
  activities: [],
});

export function SiteDashboard() {
  const t = useTranslations("Admin");
  const rows = useQuery(api.content.site.listAdmin);
  const upsert = useMutation(api.content.site.upsert);
  const [tab, setTab] = useState<"id" | "en">("id");
  const [forms, setForms] = useState<Record<"id" | "en", Form>>({ id: empty(), en: empty() });

  // Initialize form state once from server rows (render-phase adjustment;
  // later realtime row updates must not clobber in-progress edits).
  const [initialized, setInitialized] = useState(false);
  if (rows && !initialized) {
    setInitialized(true);
    const next: Record<"id" | "en", Form> = { id: empty(), en: empty() };
    for (const r of rows) {
      next[r.locale] = {
        name: r.name,
        tagline: r.tagline ?? "",
        vision: r.vision ?? "",
        mission: r.mission ?? "",
        aboutMarkdown: r.aboutMarkdown ?? "",
        address: r.address ?? "",
        email: r.contact.email ?? "",
        instagram: r.contact.instagram ?? "",
        tiktok: r.contact.tiktok ?? "",
        facebook: r.contact.facebook ?? "",
        whatsapp: r.contact.whatsapp ?? "",
        activities: (r.activities ?? []).map((a) => ({ title: a.title, description: a.description })),
      };
    }
    setForms(next);
  }

  if (rows === undefined) return <p className="p-6 text-sm text-muted-foreground">{t("loading")}</p>;
  const form = forms[tab];
  const set = (patch: Partial<Form>) =>
    setForms((f) => ({ ...f, [tab]: { ...f[tab], ...patch } }));

  async function save() {
    try {
      await upsert({
        locale: tab,
        name: form.name,
        tagline: form.tagline || undefined,
        vision: form.vision || undefined,
        mission: form.mission || undefined,
        aboutMarkdown: form.aboutMarkdown || undefined,
        address: form.address || undefined,
        contact: {
          email: form.email || undefined,
          instagram: form.instagram || undefined,
          tiktok: form.tiktok || undefined,
          facebook: form.facebook || undefined,
          whatsapp: form.whatsapp || undefined,
        },
        activities: form.activities
          .map((a) => ({ title: a.title.trim(), description: a.description.trim() }))
          .filter((a) => a.title !== ""),
      });
      toast.success(t("saved"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    }
  }

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8">
      <h1 className="text-2xl font-bold">{t("about")}</h1>
      <LocaleTabsList value={tab} onValueChange={(v) => setTab(v as "id" | "en")} />
      <FormSection title={t("content")}>
        <TextField id="site-name" label={t("name")} value={form.name} onChange={(v) => set({ name: v })} />
        <TextField id="site-tagline" label={t("tagline")} value={form.tagline} onChange={(v) => set({ tagline: v })} />
        <TextareaField id="site-vision" label={t("vision")} value={form.vision} onChange={(v) => set({ vision: v })} />
        <TextareaField id="site-mission" label={t("mission")} value={form.mission} onChange={(v) => set({ mission: v })} />
        <TextareaField id="site-about" label={t("aboutMarkdown")} value={form.aboutMarkdown} onChange={(v) => set({ aboutMarkdown: v })} rows={8} />
      </FormSection>
      <FormSection title={t("activities")}>
        <div className="space-y-3">
          {form.activities.map((a, i) => (
            <div key={i} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor={`site-activity-title-${i}`}>{t("activityTitle")}</Label>
                <Input
                  id={`site-activity-title-${i}`}
                  value={a.title}
                  onChange={(e) =>
                    set({
                      activities: form.activities.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)),
                    })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor={`site-activity-desc-${i}`}>{t("activityDescription")}</Label>
                <Input
                  id={`site-activity-desc-${i}`}
                  value={a.description}
                  onChange={(e) =>
                    set({
                      activities: form.activities.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)),
                    })
                  }
                />
              </div>
              <Button
                type="button" variant="ghost" size="sm"
                className="text-destructive sm:col-span-2 sm:justify-self-end"
                aria-label={t("activityTitle")}
                onClick={() =>
                  set({ activities: form.activities.filter((_, j) => j !== i) })
                }
              >
                <Trash2 className="mr-1 size-4" /> {t("delete")}
              </Button>
            </div>
          ))}
          <Button
            type="button" variant="outline" size="sm"
            onClick={() =>
              set({ activities: [...form.activities, { title: "", description: "" }] })
            }
          >
            <Plus className="mr-1 size-4" /> {t("addActivity")}
          </Button>
        </div>
      </FormSection>
      <FormSection title={t("contact")}>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField id="site-email" label={t("contactEmail")} value={form.email} onChange={(v) => set({ email: v })} />
          <TextField id="site-address" label={t("address")} value={form.address} onChange={(v) => set({ address: v })} />
          <TextField id="site-ig" label={t("instagramUrl")} value={form.instagram} onChange={(v) => set({ instagram: v })} />
          <TextField id="site-tt" label={t("tiktokUrl")} value={form.tiktok} onChange={(v) => set({ tiktok: v })} />
          <TextField id="site-fb" label={t("facebookUrl")} value={form.facebook} onChange={(v) => set({ facebook: v })} />
          <TextField id="site-wa" label={t("whatsappUrl")} value={form.whatsapp} onChange={(v) => set({ whatsapp: v })} />
        </div>
      </FormSection>
      <Button onClick={save}>{t("save")}</Button>
    </main>
  );
}
