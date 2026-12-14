"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type {
  FieldDef,
  FieldType,
  FormSettings,
  LocalizedString,
  StepDef,
} from "@/convex/lib/validators";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
  SwitchField,
  TextField,
  TextareaField,
} from "@/features/dashboard/fields";
import { FormRenderer } from "@/features/forms/FormRenderer";
import { useMediaUpload } from "@/features/dashboard/useMediaUpload";
import { Link } from "@/i18n/navigation";
import {
  ClipboardList,
  Copy,
  GripVertical,
  Plus,
  QrCode,
  Trash2,
} from "lucide-react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

type FormState = {
  slug: string;
  title: LocalizedString;
  description: LocalizedString;
  status: "active" | "paused" | "archived";
  quota: number;
  opensAt?: number;
  closesAt?: number;
  contextKind: "event" | "organization" | "standalone";
  contextRefId: string;
  steps: StepDef[];
  settings: FormSettings;
};

const ls = (id = "", en = ""): LocalizedString =>
  en ? { id, en } : { id };

function emptyForm(): FormState {
  return {
    slug: "",
    title: ls(),
    description: ls(),
    status: "active",
    quota: 0,
    contextKind: "standalone",
    contextRefId: "",
    steps: [
      {
        id: crypto.randomUUID(),
        title: ls("Langkah 1"),
        fields: [
          {
            id: crypto.randomUUID(),
            key: "full_name",
            label: ls("Nama lengkap"),
            type: "text",
            required: true,
          },
        ],
      },
    ],
    settings: {
      uniqueFieldKeys: [],
      identityFieldKeys: { name: "full_name" },
      stepTimeoutSec: 900,
    },
  };
}

const FIELD_TYPES: FieldType[] = [
  "text", "textarea", "number", "email", "phone",
  "select", "radio", "checkbox", "date", "file",
];

export function slugKeyFromLabel(label: string): string {
  return label
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
}

export function toLocalInput(ts: number | undefined): string {
  if (!ts) return "";
  const d = new Date(ts - new Date(ts).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

export type DragEndLike = {
  active: { id: string | number; data?: { current?: unknown } };
  over: { id: string | number; data?: { current?: unknown } } | null;
};

/**
 * Pure drag-reorder for steps and fields (extracted from StepsEditor so the
 * ordering rules are unit-testable without simulating pointer drags).
 * Returns the original array reference when the drag is a no-op.
 */
export function applyDragEnd(steps: StepDef[], event: DragEndLike): StepDef[] {
  const { active, over } = event;
  if (!over || active.id === over.id) return steps;
  const activeData = active.data?.current as
    | { type: "step" }
    | { type: "field"; stepId: string }
    | undefined;
  const overData = over.data?.current as
    | { type: "step" }
    | { type: "field"; stepId: string }
    | undefined;
  if (!activeData) return steps;

  if (activeData.type === "step") {
    const from = steps.findIndex((s) => s.id === active.id);
    const to = steps.findIndex((s) => s.id === over.id);
    if (from === -1 || to === -1) return steps;
    const next = [...steps];
    const [item] = next.splice(from, 1);
    if (!item) return steps;
    next.splice(to, 0, item);
    return next;
  }

  const sourceStepIndex = steps.findIndex((s) => s.id === activeData.stepId);
  if (sourceStepIndex === -1) return steps;
  const sourceStep = steps[sourceStepIndex];
  if (!sourceStep) return steps;
  const fromIndex = sourceStep.fields.findIndex((fld) => fld.id === active.id);
  if (fromIndex === -1) return steps;
  const moving = sourceStep.fields[fromIndex];
  if (!moving) return steps;

  let targetStepIndex = sourceStepIndex;
  let targetIndex = sourceStep.fields.length - 1;
  if (overData?.type === "field") {
    const ts = steps.findIndex((s) => s.id === overData.stepId);
    if (ts !== -1) {
      targetStepIndex = ts;
      const target = steps[ts];
      if (target) {
        const ti = target.fields.findIndex((fld) => fld.id === over.id);
        if (ti !== -1) targetIndex = ti;
      }
    }
  } else if (overData?.type === "step") {
    const ts = steps.findIndex((s) => s.id === over.id);
    if (ts !== -1) {
      targetStepIndex = ts;
      targetIndex = steps[ts]?.fields.length ?? 0;
    }
  }

  const next = steps.map((s) => ({ ...s, fields: [...s.fields] }));
  const fromStep = next[sourceStepIndex];
  const toStep = next[targetStepIndex];
  if (!fromStep || !toStep) return steps;
  fromStep.fields.splice(fromIndex, 1);
  const insertAt = Math.min(targetIndex, toStep.fields.length);
  toStep.fields.splice(insertAt, 0, moving);
  return next;
}

export function FormsDashboard() {
  const t = useTranslations("Forms");
  const uiLocale = useLocale();
  const common = useTranslations("Common");
  const operatorT = useTranslations("Operator");
  const forms = useQuery(api.forms.forms.listForms);
  const me = useQuery(api.users.getMe);
  const isSiteAdmin = me?.role === "site_admin";
  const adminEvents = useQuery(
    api.content.events.listAdmin,
    isSiteAdmin ? {} : "skip",
  );
  const adminOrgs = useQuery(
    api.content.organizations.listAdmin,
    isSiteAdmin ? {} : "skip",
  );
  const contextEvents = (adminEvents ?? []).flatMap((e) => {
    const tr = e.translations.find((r) => r.locale === "id");
    return tr ? [{ slug: tr.slug, label: tr.title }] : [];
  });
  const contextOrgs = (adminOrgs ?? []).flatMap((o) => {
    const tr = o.translations.find((r) => r.locale === "id");
    return tr ? [{ slug: tr.slug, label: tr.name }] : [];
  });
  const upsert = useMutation(api.forms.forms.upsertForm);
  const setStatus = useMutation(api.forms.forms.setFormStatus);
  const deleteForm = useMutation(api.forms.forms.deleteForm);

  const [selectedId, setSelectedId] = useState<Id<"forms"> | "new" | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [locTab, setLocTab] = useState<"id" | "en">("id");
  const [previewLocale, setPreviewLocale] = useState<"id" | "en">("id");
  const [previewStep, setPreviewStep] = useState(0);
  const [openField, setOpenField] = useState<string | null>(null);

  const selected = forms?.find((f) => f._id === selectedId);
  const [prevSelectedId, setPrevSelectedId] = useState<typeof selectedId>(null);
  if (selectedId !== prevSelectedId) {
    setPrevSelectedId(selectedId);
    if (selectedId === "new") {
      setForm(emptyForm());
    } else if (selected) {
      setForm({
        slug: selected.slug,
        title: selected.title,
        description: selected.description ?? ls(),
        status: selected.status,
        quota: selected.quota,
        opensAt: selected.opensAt,
        closesAt: selected.closesAt,
        contextKind: selected.context?.kind ?? "standalone",
        contextRefId: selected.context?.refId ?? "",
        steps: selected.steps,
        settings: selected.settings,
      });
    }
  }

  if (forms === undefined) {
    return <p className="p-6 text-sm text-muted-foreground">{common("loading")}</p>;
  }

  function setLocString(
    target: "title" | "description",
    locale: "id" | "en",
    value: string,
  ) {
    setForm((f) => ({
      ...f,
      [target]: { ...f[target], [locale]: value },
    }));
  }

  async function save() {
    try {
      const id = await upsert({
        id: selectedId === "new" ? undefined : (selectedId ?? undefined),
        form: {
          slug: form.slug,
          title: form.title,
          description: form.description.id || form.description.en ? form.description : undefined,
          status: form.status,
          quota: form.quota,
          opensAt: form.opensAt,
          closesAt: form.closesAt,
          context:
            form.contextKind === "standalone"
              ? undefined
              : { kind: form.contextKind, refId: form.contextRefId || undefined },
          steps: form.steps,
          settings: form.settings,
        },
      });
      toast.success(t("saveForm"));
      setSelectedId(id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <Button size="sm" onClick={() => setSelectedId("new")}>
          <Plus className="mr-1 size-4" /> {t("newForm")}
        </Button>
      </div>

      <div className="space-y-2">
        {forms.map((f) => (
          <div
            key={f._id}
            className="flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2 text-sm"
          >
            <button
              className="font-medium hover:underline"
              onClick={() => setSelectedId(f._id)}
            >
              {f.title.id}
            </button>
            <Badge variant="secondary">/{f.slug}</Badge>
            <span className="text-muted-foreground">
              {f.registrationCount} {t("registrations").toLowerCase()}
            </span>
            <span className="ml-auto flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={t("copyLink")}
                onClick={async () => {
                  await navigator.clipboard
                    .writeText(
                      `${window.location.origin}${uiLocale === "en" ? "/en" : ""}/register/${f.slug}`,
                    )
                    .catch(() => {});
                  toast.success(t("linkCopied"));
                }}
              >
                <Copy className="size-4" />
              </Button>
              <Select
                value={f.status}
                onValueChange={async (v) => {
                  try {
                    await setStatus({ id: f._id, status: v as typeof f.status });
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : "Failed");
                  }
                }}
              >
                <SelectTrigger aria-label={`${t("status")}: ${f.slug}`} className="w-32"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">{t("active")}</SelectItem>
                  <SelectItem value="paused">{t("paused")}</SelectItem>
                  <SelectItem value="archived">{t("archived")}</SelectItem>
                </SelectContent>
              </Select>
              <Button asChild size="sm" variant="outline">
                <Link href={{ pathname: "/dashboard/forms/[formId]/registrations", params: { formId: f._id } }}>
                  <ClipboardList className="mr-1 size-4" /> {t("registrations")}
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href={{ pathname: "/dashboard/forms/[formId]/operator", params: { formId: f._id } }}>
                  <QrCode className="mr-1 size-4" /> {operatorT("console")}
                </Link>
              </Button>
              <ConfirmDeleteButton
                label={t("deleteForm")}
                confirmLabel={t("deleteFormConfirm")}
                onConfirm={async () => {
                  try {
                    await deleteForm({ id: f._id });
                    if (selectedId === f._id) setSelectedId(null);
                    toast.success(common("save"));
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : "Failed");
                  }
                }}
              />
            </span>
          </div>
        ))}
        {forms.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noForms")}</p>
        ) : null}
      </div>

      {selectedId !== null ? (
        <Tabs defaultValue="editor">
          <TabsList>
            <TabsTrigger value="editor">{t("builder")}</TabsTrigger>
            <TabsTrigger value="preview">{t("preview")}</TabsTrigger>
          </TabsList>
          <TabsContent value="editor" className="space-y-4 pt-4">
            <BasicSection form={form} setForm={setForm} locTab={locTab} setLocTab={setLocTab} setLocString={setLocString} contextEvents={contextEvents} contextOrgs={contextOrgs} />
            <StepsEditor
              form={form}
              setForm={setForm}
              locTab={locTab}
              openField={openField}
              setOpenField={setOpenField}
            />
            <SettingsSection key={selectedId ?? "new"} form={form} setForm={setForm} isSiteAdmin={isSiteAdmin} selectedId={selectedId} />
            <Button onClick={save}>{t("saveForm")}</Button>
          </TabsContent>
          <TabsContent value="preview" className="space-y-4 pt-4">
            <div className="flex flex-wrap items-center gap-3">
              <LocaleTabsList value={previewLocale} onValueChange={(v) => setPreviewLocale(v as "id" | "en")} />
              <Select value={String(previewStep)} onValueChange={(v) => setPreviewStep(Number(v))}>
                <SelectTrigger aria-label={t("preview")} className="w-52"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {form.steps.map((s, i) => (
                    <SelectItem key={s.id} value={String(i)}>
                      {s.title.id || `Step ${i + 1}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {form.steps[previewStep] ? (
              <div className="rounded-xl border bg-card p-4">
                <FormRenderer
                  step={form.steps[previewStep]}
                  locale={previewLocale}
                  onSubmit={() => {}}
                  submitLabel={t("preview")}
                />
              </div>
            ) : null}
          </TabsContent>
        </Tabs>
      ) : null}
    </main>
  );
}

function BasicSection({
  form,
  setForm,
  locTab,
  setLocTab,
  setLocString,
  contextEvents,
  contextOrgs,
}: {
  form: FormState;
  setForm: React.Dispatch<React.SetStateAction<FormState>>;
  locTab: "id" | "en";
  setLocTab: (v: "id" | "en") => void;
  setLocString: (target: "title" | "description", locale: "id" | "en", value: string) => void;
  contextEvents: Array<{ slug: string; label: string }>;
  contextOrgs: Array<{ slug: string; label: string }>;
}) {
  const t = useTranslations("Forms");
  return (
    <FormSection title={t("builder")}>
      <LocaleTabsList value={locTab} onValueChange={(v) => setLocTab(v as "id" | "en")} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          id="form-title"
          label={`${t("fieldLabel")} (Title)`}
          value={form.title[locTab] ?? ""}
          onChange={(v) => setLocString("title", locTab, v)}
        />
        <TextField
          id="form-slug"
          label="Slug (URL)"
          value={form.slug}
          onChange={(v) => setForm((f) => ({ ...f, slug: v }))}
        />
        <TextareaField
          id="form-desc"
          label={t("description")}
          value={form.description[locTab] ?? ""}
          onChange={(v) => setLocString("description", locTab, v)}
        />
        <div className="grid grid-cols-2 gap-3">
          <TextField
            id="form-quota"
            label={t("quota")}
            type="number"
            value={String(form.quota)}
            onChange={(v) => setForm((f) => ({ ...f, quota: Number(v) || 0 }))}
          />
          <div className="space-y-2">
            <Label>{t("status")}</Label>
            <Select value={form.status} onValueChange={(v) => setForm((f) => ({ ...f, status: v as FormState["status"] }))}>
              <SelectTrigger aria-label={t("status")}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="active">{t("active")}</SelectItem>
                <SelectItem value="paused">{t("paused")}</SelectItem>
                <SelectItem value="archived">{t("archived")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <TextField
          id="form-opens"
          label={`${t("openWindow")} (${t("opens")})`}
          type="datetime-local"
          value={toLocalInput(form.opensAt)}
          onChange={(v) => setForm((f) => ({ ...f, opensAt: v ? new Date(v).getTime() : undefined }))}
        />
        <TextField
          id="form-closes"
          label={`${t("openWindow")} (${t("closes")})`}
          type="datetime-local"
          value={toLocalInput(form.closesAt)}
          onChange={(v) => setForm((f) => ({ ...f, closesAt: v ? new Date(v).getTime() : undefined }))}
        />
        <div className="space-y-2">
          <Label>{t("context")}</Label>
          <Select value={form.contextKind} onValueChange={(v) => setForm((f) => ({ ...f, contextKind: v as FormState["contextKind"] }))}>
            <SelectTrigger aria-label={t("context")}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="standalone">standalone</SelectItem>
              <SelectItem value="event">event</SelectItem>
              <SelectItem value="organization">organization</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {form.contextKind !== "standalone" ? (
          (contextEvents.length > 0 || contextOrgs.length > 0) ? (
            <div className="space-y-2">
              <Label htmlFor="form-context-ref">{t("contextSlug")}</Label>
              <Select
                value={form.contextRefId || "__none__"}
                onValueChange={(v) =>
                  setForm((f) => ({ ...f, contextRefId: v === "__none__" ? "" : v }))
                }
              >
                <SelectTrigger id="form-context-ref" aria-label={t("contextSlug")}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">-</SelectItem>
                  {(form.contextKind === "event" ? contextEvents : contextOrgs).map((o) => (
                    <SelectItem key={o.slug} value={o.slug}>{o.label} ({o.slug})</SelectItem>
                  ))}
                  {form.contextRefId &&
                  !(form.contextKind === "event" ? contextEvents : contextOrgs).some(
                    (o) => o.slug === form.contextRefId,
                  ) ? (
                    <SelectItem value={form.contextRefId}>{form.contextRefId}</SelectItem>
                  ) : null}
                </SelectContent>
              </Select>
            </div>
          ) : (
            <TextField
              id="form-context-ref"
              label={t("contextSlug")}
              value={form.contextRefId}
              onChange={(v) => setForm((f) => ({ ...f, contextRefId: v }))}
            />
          )
        ) : null}
      </div>
    </FormSection>
  );
}

function StepsEditor({
  form,
  setForm,
  locTab,
  openField,
  setOpenField,
}: {
  form: FormState;
  setForm: React.Dispatch<React.SetStateAction<FormState>>;
  locTab: "id" | "en";
  openField: string | null;
  setOpenField: (id: string | null) => void;
}) {
  const t = useTranslations("Forms");
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function updateStep(index: number, patch: Partial<StepDef>) {
    setForm((f) => ({
      ...f,
      steps: f.steps.map((s, i) => (i === index ? { ...s, ...patch } : s)),
    }));
  }

  function handleDragEnd(event: DragEndEvent) {
    setForm((f) => ({ ...f, steps: applyDragEnd(f.steps, event) }));
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext
        items={form.steps.map((s) => s.id)}
        strategy={verticalListSortingStrategy}
      >
        <div className="space-y-4">
          {form.steps.map((step, stepIndex) => (
            <SortableStep
              key={step.id}
              step={step}
              stepIndex={stepIndex}
              totalSteps={form.steps.length}
              locTab={locTab}
              openField={openField}
              setOpenField={setOpenField}
              onTitleChange={(v) =>
                updateStep(stepIndex, {
                  title: { ...step.title, [locTab]: v },
                })
              }
              onDelete={() =>
                setForm((f) => ({ ...f, steps: f.steps.filter((_, i) => i !== stepIndex) }))
              }
              onFieldPatch={(fieldId, patch) => {
                updateStep(stepIndex, {
                  fields: step.fields.map((fld) =>
                    fld.id === fieldId ? { ...fld, ...patch } : fld,
                  ),
                });
                // Legacy parity: email fields and the whatsapp tel field
                // are uniqueness-checked by default (admin can untick in
                // settings), matching the old simple-form engine.
                const fld = step.fields.find((f) => f.id === fieldId);
                const nextKey = patch.key ?? fld?.key;
                const nextType = patch.type ?? fld?.type;
                if (nextKey && (nextType === "email" || nextKey === "whatsapp")) {
                  setForm((f) =>
                    f.settings.uniqueFieldKeys.includes(nextKey)
                      ? f
                      : {
                          ...f,
                          settings: {
                            ...f.settings,
                            uniqueFieldKeys: [...f.settings.uniqueFieldKeys, nextKey],
                          },
                        },
                  );
                }
              }}
              onAddField={() =>
                updateStep(stepIndex, {
                  fields: [
                    ...step.fields,
                    {
                      id: crypto.randomUUID(),
                      key: "",
                      label: ls("Field baru"),
                      type: "text",
                      required: false,
                    },
                  ],
                })
              }
            />
          ))}
        </div>
      </SortableContext>
      <Button
        type="button"
        variant="outline"
        onClick={() =>
          setForm((f) => ({
            ...f,
            steps: [...f.steps, { id: crypto.randomUUID(), title: ls("Langkah baru"), fields: [] }],
          }))
        }
      >
        <Plus className="mr-1 size-4" /> {t("addStep")}
      </Button>
    </DndContext>
  );
}

function SortableStep({
  step,
  stepIndex,
  totalSteps,
  locTab,
  openField,
  setOpenField,
  onTitleChange,
  onDelete,
  onFieldPatch,
  onAddField,
}: {
  step: StepDef;
  stepIndex: number;
  totalSteps: number;
  locTab: "id" | "en";
  openField: string | null;
  setOpenField: (id: string | null) => void;
  onTitleChange: (v: string) => void;
  onDelete: () => void;
  onFieldPatch: (fieldId: string, patch: Partial<FieldDef>) => void;
  onAddField: () => void;
}) {
  const t = useTranslations("Forms");
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: step.id, data: { type: "step" } });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={isDragging ? "opacity-60" : undefined}
    >
      <FormSection title={`${step.title.id || `Step ${stepIndex + 1}`} (${t("preview")})`}>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="cursor-grab active:cursor-grabbing"
            aria-label={t("dragStep")}
            {...attributes}
            {...listeners}
          >
            <GripVertical className="size-4" />
          </Button>
          <Input
            value={step.title[locTab] ?? ""}
            onChange={(e) => onTitleChange(e.target.value)}
            placeholder={t("stepTitle")}
            className="max-w-xs"
            aria-label={t("stepTitle")}
          />
          <span className="text-xs text-muted-foreground">
            {stepIndex + 1}/{totalSteps}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="text-destructive"
            onClick={onDelete}
            aria-label={t("deleteStep")}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>

        <SortableContext
          items={step.fields.map((f) => f.id)}
          strategy={verticalListSortingStrategy}
        >
          <div className="space-y-2">
            {step.fields.map((field) => (
              <SortableFieldRow
                key={field.id}
                field={field}
                stepId={step.id}
                open={openField === field.id}
                onToggle={() => setOpenField(openField === field.id ? null : field.id)}
                locTab={locTab}
                onPatch={(patch) => onFieldPatch(field.id, patch)}
              />
            ))}
          </div>
        </SortableContext>

        <Button type="button" variant="outline" size="sm" onClick={onAddField}>
          <Plus className="mr-1 size-4" /> {t("addField")}
        </Button>
      </FormSection>
    </div>
  );
}

function SortableFieldRow({
  field,
  stepId,
  open,
  onToggle,
  locTab,
  onPatch,
}: {
  field: FieldDef;
  stepId: string;
  open: boolean;
  onToggle: () => void;
  locTab: "id" | "en";
  onPatch: (patch: Partial<FieldDef>) => void;
}) {
  const t = useTranslations("Forms");
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: field.id, data: { type: "field", stepId } });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`rounded-lg border ${isDragging ? "opacity-60" : ""}`}
    >
      <div className="flex items-center gap-1 px-2 py-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="cursor-grab active:cursor-grabbing"
          aria-label={t("dragField")}
          {...attributes}
          {...listeners}
        >
          <GripVertical className="size-4" />
        </Button>
        <button
          type="button"
          className="flex-1 text-left text-sm font-medium"
          onClick={onToggle}
        >
          {field.label.id || field.key || "Field"}
          <span className="ml-2 text-xs text-muted-foreground">
            {field.key} · {field.type}
            {field.required ? " *" : ""}
          </span>
        </button>
      </div>
      {open ? (
        <FieldEditor field={field} locTab={locTab} onPatch={onPatch} />
      ) : null}
    </div>
  );
}

function FieldEditor({
  field,
  locTab,
  onPatch,
}: {
  field: FieldDef;
  locTab: "id" | "en";
  onPatch: (patch: Partial<FieldDef>) => void;
}) {
  const t = useTranslations("Forms");
  const labelValue = field.label[locTab] ?? "";
  const optionsText = (field.options ?? [])
    .map((o) => `${o.value}|${o.label.id}|${o.label.en ?? ""}`)
    .join("\n");
  // Local draft: feeding the parsed options straight back as the textarea
  // value rewrites in-progress lines on every keystroke (a trailing "|" or
  // a half-typed line gets normalized away), breaking multi-line entry.
  const [optionsDraft, setOptionsDraft] = useState(optionsText);

  return (
    <div className="space-y-3 border-t px-3 py-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          id={`fld-label-${field.id}`}
          label={t("fieldLabel")}
          value={labelValue}
          onChange={(v) => {
            const patch: Partial<FieldDef> = {
              label: { ...field.label, [locTab]: v },
            };
            if (locTab === "id" && (!field.key || field.key === slugKeyFromLabel(field.label.id))) {
              patch.key = slugKeyFromLabel(v);
            }
            onPatch(patch);
          }}
        />
        <TextField
          id={`fld-key-${field.id}`}
          label={t("fieldKey")}
          value={field.key}
          onChange={(v) => onPatch({ key: v })}
        />
        <div className="space-y-2">
          <Label>{t("type")}</Label>
          <Select value={field.type} onValueChange={(v) => onPatch({ type: v as FieldType })}>
            <SelectTrigger aria-label={t("type")}><SelectValue /></SelectTrigger>
            <SelectContent>
              {FIELD_TYPES.map((ft) => (
                <SelectItem key={ft} value={ft}>{ft}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <SwitchField
          id={`fld-req-${field.id}`}
          label={t("required")}
          checked={field.required}
          onCheckedChange={(v) => onPatch({ required: v })}
        />
        <TextField
          id={`fld-ph-${field.id}`}
          label={t("placeholder")}
          value={field.placeholder?.[locTab] ?? ""}
          onChange={(v) =>
            onPatch({ placeholder: { ...(field.placeholder ?? { id: "" }), [locTab]: v } })
          }
        />
        <TextField
          id={`fld-help-${field.id}`}
          label={t("helpText")}
          value={field.helpText?.[locTab] ?? ""}
          onChange={(v) =>
            onPatch({ helpText: { ...(field.helpText ?? { id: "" }), [locTab]: v } })
          }
        />
        {field.type === "number" ? (
          <>
            <TextField
              id={`fld-min-${field.id}`}
              label={t("minValue")}
              type="number"
              value={field.validation?.min !== undefined ? String(field.validation.min) : ""}
              onChange={(v) =>
                onPatch({ validation: { ...field.validation, min: v === "" ? undefined : Number(v) } })
              }
            />
            <TextField
              id={`fld-max-${field.id}`}
              label={t("maxValue")}
              type="number"
              value={field.validation?.max !== undefined ? String(field.validation.max) : ""}
              onChange={(v) =>
                onPatch({ validation: { ...field.validation, max: v === "" ? undefined : Number(v) } })
              }
            />
          </>
        ) : field.type === "text" || field.type === "textarea" || field.type === "email" || field.type === "phone" ? (
          <>
            <TextField
              id={`fld-minlen-${field.id}`}
              label={t("minLength")}
              type="number"
              value={field.validation?.minLength !== undefined ? String(field.validation.minLength) : ""}
              onChange={(v) =>
                onPatch({ validation: { ...field.validation, minLength: v === "" ? undefined : Number(v) } })
              }
            />
            <TextField
              id={`fld-maxlen-${field.id}`}
              label={t("maxLength")}
              type="number"
              value={field.validation?.maxLength !== undefined ? String(field.validation.maxLength) : ""}
              onChange={(v) =>
                onPatch({ validation: { ...field.validation, maxLength: v === "" ? undefined : Number(v) } })
              }
            />
          </>
        ) : null}
      </div>
      {(field.type === "select" || field.type === "radio" || field.type === "checkbox") ? (
        <TextareaField
          id={`fld-opts-${field.id}`}
          label={t("options")}
          value={optionsDraft}
          rows={4}
          onChange={(v) => {
            setOptionsDraft(v);
            onPatch({
              options: v
                .split("\n")
                .map((l) => l.trim())
                .filter(Boolean)
                .map((l) => {
                  const parts = l.split("|").map((s) => s?.trim() ?? "");
                  const value = parts[0] ?? "";
                  const labelId = parts[1] ?? "";
                  const labelEn = parts[2] ?? "";
                  return { value: value || labelId, label: ls(labelId, labelEn) };
                }),
            });
          }}
        />
      ) : null}
    </div>
  );
}

function SettingsSection({
  form,
  setForm,
  isSiteAdmin,
  selectedId,
}: {
  form: FormState;
  setForm: React.Dispatch<React.SetStateAction<FormState>>;
  isSiteAdmin: boolean;
  selectedId: Id<"forms"> | "new" | null;
}) {
  const t = useTranslations("Forms");
  const s = form.settings;
  const setSettings = (patch: Partial<FormSettings>) =>
    setForm((f) => ({ ...f, settings: { ...f.settings, ...patch } }));

  const allKeys = form.steps.flatMap((st) => st.fields.map((f) => f.key)).filter(Boolean);

  return (
    <div className="space-y-4">
      <FormSection title={t("settings")}>
        <TextField
          id="set-timeout"
          label={t("stepTimeout")}
          type="number"
          value={String(s.stepTimeoutSec)}
          onChange={(v) => setSettings({ stepTimeoutSec: Number(v) || 0 })}
        />
        <div className="space-y-2">
          <Label>{t("identityFields")}</Label>
          <div className="grid gap-3 sm:grid-cols-3">
            <Select
              value={s.identityFieldKeys.name}
              onValueChange={(v) => setSettings({ identityFieldKeys: { ...s.identityFieldKeys, name: v } })}
            >
              <SelectTrigger aria-label={`${t("identityFields")} (name)`}><SelectValue placeholder="name field" /></SelectTrigger>
              <SelectContent>
                {allKeys.map((k) => <SelectItem key={k} value={k}>{k} (name)</SelectItem>)}
              </SelectContent>
            </Select>
            <Select
              value={s.identityFieldKeys.phone ?? ""}
              onValueChange={(v) => setSettings({ identityFieldKeys: { ...s.identityFieldKeys, phone: v || undefined } })}
            >
              <SelectTrigger aria-label={`${t("identityFields")} (phone)`}><SelectValue placeholder="phone field (optional)" /></SelectTrigger>
              <SelectContent>
                {allKeys.map((k) => <SelectItem key={k} value={k}>{k} (phone)</SelectItem>)}
              </SelectContent>
            </Select>
            <Select
              value={s.identityFieldKeys.studentNumber ?? ""}
              onValueChange={(v) => setSettings({ identityFieldKeys: { ...s.identityFieldKeys, studentNumber: v || undefined } })}
            >
              <SelectTrigger aria-label={`${t("identityFields")} (student no.)`}><SelectValue placeholder="student no. field" /></SelectTrigger>
              <SelectContent>
                {allKeys.map((k) => <SelectItem key={k} value={k}>{k} (student no.)</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-2">
          <Label>{t("uniqueFields")}</Label>
          <div className="flex flex-wrap gap-3">
            {allKeys.map((k) => (
              <label key={k} className="flex items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  checked={s.uniqueFieldKeys.includes(k)}
                  onChange={(e) =>
                    setSettings({
                      uniqueFieldKeys: e.target.checked
                        ? [...s.uniqueFieldKeys, k]
                        : s.uniqueFieldKeys.filter((x) => x !== k),
                    })
                  }
                />
                {k}
              </label>
            ))}
          </div>
        </div>
        <SwitchField
          id="set-merch"
          label={t("merchEnabled")}
          checked={s.merchEnabled !== false}
          onCheckedChange={(v) => setSettings({ merchEnabled: v })}
        />
        <SwitchField
          id="set-require-approval"
          label={t("requireApproval")}
          checked={s.requireApproval === true}
          onCheckedChange={(v) => setSettings({ requireApproval: v })}
        />
      </FormSection>

      <FormSection title={t("documentVerification")}>
        <SwitchField
          id="set-doc-on"
          label={t("enableDocumentVerification")}
          checked={Boolean(s.documentVerification)}
          onCheckedChange={(on) =>
            setSettings({
              documentVerification: on
                ? { title: ls("Verifikasi identitas"), aiVerify: false, maxAttempts: 3, timeoutSec: 3600 }
                : undefined,
            })
          }
        />
        {s.documentVerification ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField id="doc-title-id" label={`${t("fieldLabel")} (ID)`} value={s.documentVerification.title.id} onChange={(v) => setSettings({ documentVerification: { ...s.documentVerification!, title: { ...s.documentVerification!.title, id: v } } })} />
            <TextField id="doc-title-en" label={`${t("fieldLabel")} (EN)`} value={s.documentVerification.title.en ?? ""} onChange={(v) => setSettings({ documentVerification: { ...s.documentVerification!, title: { ...s.documentVerification!.title, en: v } } })} />
            <TextField id="doc-attempts" label={t("maxAttempts")} type="number" value={String(s.documentVerification.maxAttempts)} onChange={(v) => setSettings({ documentVerification: { ...s.documentVerification!, maxAttempts: Number(v) || 1 } })} />
            <TextField id="doc-timeout" label={t("timeoutSec")} type="number" value={String(s.documentVerification.timeoutSec)} onChange={(v) => setSettings({ documentVerification: { ...s.documentVerification!, timeoutSec: Number(v) || 0 } })} />
            <SwitchField id="doc-ai" label={t("aiVerification")} checked={s.documentVerification.aiVerify} onCheckedChange={(v) => setSettings({ documentVerification: { ...s.documentVerification!, aiVerify: v } })} />
          </div>
        ) : null}
      </FormSection>

      <PaymentSection form={form} setForm={setForm} />
      {isSiteAdmin && selectedId !== "new" && selectedId !== null ? (
        <FormAdminsSection formId={selectedId} />
      ) : null}
      <CompletionSection form={form} setForm={setForm} isSiteAdmin={isSiteAdmin} formId={selectedId !== "new" && selectedId !== null ? selectedId : undefined} />
      <AssignmentSection form={form} setForm={setForm} />
    </div>
  );
}

function PaymentSection({
  form,
  setForm,
}: {
  form: FormState;
  setForm: React.Dispatch<React.SetStateAction<FormState>>;
}) {
  const t = useTranslations("Forms");
  const s = form.settings;
  const payment = s.payment;
  const setPayment = (patch: Partial<NonNullable<FormSettings["payment"]>>) =>
    setForm((f) => ({
      ...f,
      settings: {
        ...f.settings,
        payment: f.settings.payment ? { ...f.settings.payment, ...patch } : undefined,
      },
    }));
  return (
    <FormSection title={t("payment")}>
      <SwitchField
        id="pay-on"
        label={t("enablePayment")}
        checked={Boolean(payment)}
        onCheckedChange={(on) =>
          setForm((f) => ({
            ...f,
            settings: {
              ...f.settings,
              payment: on
                ? {
                    feeIDR: 150000,
                    onlineEnabled: true,
                    offlineEnabled: false,
                    accounts: [],
                    timeoutSec: 7200,
                    aiVerify: false,
                    maxAttempts: 2,
                    completionMessage: ls("Pendaftaran selesai. Terima kasih!"),
                  }
                : undefined,
            },
          }))
        }
      />
      {payment ? (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField id="pay-fee" label={t("feeIdr")} type="number" value={String(payment.feeIDR)} onChange={(v) => setPayment({ feeIDR: Number(v) || 0 })} />
            <TextField id="pay-timeout" label={t("timeoutSec")} type="number" value={String(payment.timeoutSec)} onChange={(v) => setPayment({ timeoutSec: Number(v) || 0 })} />
            <TextField id="pay-attempts" label={t("maxAttempts")} type="number" value={String(payment.maxAttempts)} onChange={(v) => setPayment({ maxAttempts: Number(v) || 1 })} />
          </div>
          <SwitchField id="pay-online" label={t("onlineTransfer")} checked={payment.onlineEnabled} onCheckedChange={(v) => setPayment({ onlineEnabled: v })} />
          <SwitchField id="pay-offline" label={t("offlinePayment")} checked={payment.offlineEnabled} onCheckedChange={(v) => setPayment({ offlineEnabled: v })} />
          <SwitchField id="pay-ai" label={t("aiVerification")} checked={payment.aiVerify} onCheckedChange={(v) => setPayment({ aiVerify: v })} />
          <div className="space-y-2">
            <Label>{t("bankAccounts")}</Label>
            {payment.accounts.map((a, i) => (
              <div key={i} className="flex flex-wrap gap-2">
                <Input value={a.bankName} placeholder={t("bank")} onChange={(e) => setPayment({ accounts: payment.accounts.map((x, j) => j === i ? { ...x, bankName: e.target.value } : x) })} className="w-32" />
                <Input value={a.accountNumber} placeholder={t("accountNumber")} onChange={(e) => setPayment({ accounts: payment.accounts.map((x, j) => j === i ? { ...x, accountNumber: e.target.value } : x) })} className="w-44" />
                <Input value={a.accountHolder} placeholder={t("accountHolder")} onChange={(e) => setPayment({ accounts: payment.accounts.map((x, j) => j === i ? { ...x, accountHolder: e.target.value } : x) })} className="flex-1" />
                <Button type="button" variant="ghost" size="icon" onClick={() => setPayment({ accounts: payment.accounts.filter((_, j) => j !== i) })} aria-label={t("removeAccount")}>
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" onClick={() => setPayment({ accounts: [...payment.accounts, { bankName: "", accountNumber: "", accountHolder: "" }] })}>
              <Plus className="mr-1 size-4" /> {t("account")}
            </Button>
          </div>
          {payment.offlineEnabled ? (
            <div className="grid gap-3 sm:grid-cols-3">
              <TextField id="pay-off-loc" label={t("offlineLocation")} value={payment.offline?.location ?? ""} onChange={(v) => setPayment({ offline: { location: v, hours: payment.offline?.hours ?? "", deadline: payment.offline?.deadline ?? Date.now() + 86400000 } })} />
              <TextField id="pay-off-hours" label={t("offlineHours")} value={payment.offline?.hours ?? ""} onChange={(v) => setPayment({ offline: { location: payment.offline?.location ?? "", hours: v, deadline: payment.offline?.deadline ?? Date.now() + 86400000 } })} />
              <TextField id="pay-off-deadline" label={t("offlineDeadline")} type="datetime-local" value={toLocalInput(payment.offline?.deadline)} onChange={(v) => setPayment({ offline: { location: payment.offline?.location ?? "", hours: payment.offline?.hours ?? "", deadline: v ? new Date(v).getTime() : Date.now() } })} />
            </div>
          ) : null}
        </div>
      ) : null}
    </FormSection>
  );
}


function CompletionSection({
  form,
  setForm,
  isSiteAdmin,
  formId,
}: {
  form: FormState;
  setForm: React.Dispatch<React.SetStateAction<FormState>>;
  isSiteAdmin: boolean;
  formId?: Id<"forms">;
}) {
  const t = useTranslations("Forms");
  const { upload } = useMediaUpload();
  const [pdfBusy, setPdfBusy] = useState(false);
  const generateFormPdfUrl = useMutation(api.media.generateFormPdfUploadUrl);
  const setEventPdf = useMutation(api.media.setEventPdf);
  const s = form.settings;
  const setSettings = (patch: Partial<FormSettings>) =>
    setForm((f) => ({ ...f, settings: { ...f.settings, ...patch } }));
  const completion = s.completionMessage ?? { id: "" };
  const pdfStorageId = s.eventPdfStorageId;
  const pdfUrl = useQuery(
    api.media.formPdfUrl,
    formId && pdfStorageId ? { formId } : "skip",
  );

  return (
    <FormSection title={t("completionExtras")}>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextareaField id="complete-id" label={`${t("completionMessage")} (ID)`} value={completion.id} onChange={(v) => setSettings({ completionMessage: { ...completion, id: v } })} />
        <TextareaField id="complete-en" label={`${t("completionMessage")} (EN)`} value={completion.en ?? ""} onChange={(v) => setSettings({ completionMessage: { ...completion, en: v } })} />
      </div>
      <TextField id="complete-wa" label={t("whatsappGroupLink")} value={s.whatsappGroupLink ?? ""} onChange={(v) => setSettings({ whatsappGroupLink: v || undefined })} />
      <div className="space-y-2">
        <Label>{t("eventPdf")}</Label>
        <div className="flex flex-wrap items-center gap-2">
          {pdfStorageId ? (
            <>
              {pdfUrl ? (
                <a href={pdfUrl} target="_blank" rel="noreferrer" className="text-sm font-medium text-navy-700 hover:underline dark:text-navy-300">
                  {t("eventPdf")}
                </a>
              ) : (
                <span className="text-sm text-muted-foreground">{pdfStorageId}</span>
              )}
              <Button type="button" variant="outline" size="sm" onClick={() => setSettings({ eventPdfStorageId: undefined })}>
                {t("removeEventPdf")}
              </Button>
            </>
          ) : null}
          {isSiteAdmin || formId ? (
            <label className="inline-flex cursor-pointer items-center rounded-md border px-3 py-2 text-sm font-medium hover:bg-muted">
              {pdfBusy ? "…" : t("uploadEventPdf")}
              <input
                type="file"
                accept="application/pdf"
                className="hidden"
                aria-label={t("uploadEventPdf")}
                disabled={pdfBusy}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  setPdfBusy(true);
                  try {
                    if (isSiteAdmin) {
                      const storageId = await upload(file);
                      setSettings({ eventPdfStorageId: storageId });
                    } else if (formId) {
                      const url = await generateFormPdfUrl({ formId });
                      const res = await fetch(url, {
                        method: "POST",
                        headers: { "Content-Type": file.type || "application/pdf" },
                        body: file,
                      });
                      if (!res.ok) throw new Error(`Upload failed (${res.status})`);
                      const { storageId } = (await res.json()) as {
                        storageId: Id<"_storage">;
                      };
                      await setEventPdf({ formId, storageId });
                      setSettings({ eventPdfStorageId: storageId });
                    }
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Failed");
                  } finally {
                    setPdfBusy(false);
                  }
                }}
              />
            </label>
          ) : (
            <span className="text-xs text-muted-foreground">{t("pdfSaveFirst")}</span>
          )}
        </div>
      </div>
    </FormSection>
  );
}

function AssignmentSection({
  form,
  setForm,
}: {
  form: FormState;
  setForm: React.Dispatch<React.SetStateAction<FormState>>;
}) {
  const t = useTranslations("Forms");
  const s = form.settings;
  const assignment = s.assignment;
  const setAssignment = (patch: Partial<NonNullable<FormSettings["assignment"]>>) =>
    setForm((f) => ({
      ...f,
      settings: {
        ...f.settings,
        assignment: f.settings.assignment ? { ...f.settings.assignment, ...patch } : undefined,
      },
    }));

  const lines = (items: Array<{ name: string; max: number }>) =>
    items.map((i) => `${i.name}|${i.max}`).join("\n");
  const parseLines = (text: string) =>
    text.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
      const [name, max] = l.split("|").map((x) => x?.trim() ?? "");
      return { name: name || l, max: Number(max) || 0 };
    });
  // Local drafts for the same reason as the options editor: parsing on
  // every keystroke and feeding the result back mangles multi-line entry.
  // The parent keys this section by selected form, so drafts reset on switch.
  const [classesDraft, setClassesDraft] = useState(() => lines(assignment?.classes ?? []));
  const [gatesDraft, setGatesDraft] = useState(() => lines(assignment?.gates ?? []));

  return (
    <FormSection title={t("assignment")}>
      <SwitchField
        id="assign-on"
        label={t("enableAssignment")}
        checked={Boolean(assignment)}
        onCheckedChange={(on) =>
          setForm((f) => ({
            ...f,
            settings: { ...f.settings, assignment: on ? { classes: [], gates: [] } : undefined },
          }))
        }
      />
      {assignment ? (
        <div className="space-y-3">
          <TextareaField id="assign-classes" label={t("classesLines")} value={classesDraft} rows={4} onChange={(v) => { setClassesDraft(v); setAssignment({ classes: parseLines(v) }); }} />
          <TextareaField id="assign-gates" label={t("gatesLines")} value={gatesDraft} rows={4} onChange={(v) => { setGatesDraft(v); setAssignment({ gates: parseLines(v) }); }} />
          <SwitchField
            id="assign-sn-on"
            label={t("specialNeeds")}
            checked={Boolean(assignment.specialNeeds)}
            onCheckedChange={(on) =>
              setAssignment({
                specialNeeds: on
                  ? { fieldKey: form.steps.flatMap((st) => st.fields)[0]?.key ?? "", value: "", className: "", gateName: "" }
                  : undefined,
              })
            }
          />
          {assignment.specialNeeds ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>{t("specialNeedsField")}</Label>
                <Select
                  value={assignment.specialNeeds.fieldKey}
                  onValueChange={(v) =>
                    setAssignment({ specialNeeds: { ...assignment.specialNeeds!, fieldKey: v } })
                  }
                >
                  <SelectTrigger aria-label={t("specialNeedsField")}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {form.steps.flatMap((st) => st.fields).filter((f) => f.key).map((f) => (
                      <SelectItem key={f.id} value={f.key}>{f.key}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <TextField
                id="assign-sn-value"
                label={t("specialNeedsValue")}
                value={assignment.specialNeeds.value}
                onChange={(v) => setAssignment({ specialNeeds: { ...assignment.specialNeeds!, value: v } })}
              />
              <TextField
                id="assign-sn-class"
                label={t("specialNeedsClass")}
                value={assignment.specialNeeds.className}
                onChange={(v) => setAssignment({ specialNeeds: { ...assignment.specialNeeds!, className: v } })}
              />
              <TextField
                id="assign-sn-gate"
                label={t("specialNeedsGate")}
                value={assignment.specialNeeds.gateName}
                onChange={(v) => setAssignment({ specialNeeds: { ...assignment.specialNeeds!, gateName: v } })}
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </FormSection>
  );
}

function FormAdminsSection({ formId }: { formId: Id<"forms"> }) {
  const t = useTranslations("Forms");
  const common = useTranslations("Common");
  const assigned = useQuery(api.users.listFormAdmins, { formId });
  const candidates = useQuery(api.users.listFormAdminCandidates);
  const assign = useMutation(api.users.assignFormAdmin);
  const remove = useMutation(api.users.removeFormAdmin);
  const [candidateId, setCandidateId] = useState("");
  return (
    <FormSection title={t("formAdmins")}>
      {assigned === undefined ? (
        <p className="text-sm text-muted-foreground">{common("loading")}</p>
      ) : assigned.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("noFormAdmins")}</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {assigned.map((a) => (
            <li key={a._id} className="flex items-center justify-between rounded-lg border px-3 py-2">
              <span>{a.name ?? a.email ?? String(a.userId)}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={async () => {
                  try {
                    await remove({ id: a._id });
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : "Failed");
                  }
                }}
              >
                {common("delete")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <Select value={candidateId} onValueChange={setCandidateId}>
          <SelectTrigger aria-label={t("assignFormAdmin")} className="max-w-xs flex-1">
            <SelectValue placeholder={t("assignFormAdmin")} />
          </SelectTrigger>
          <SelectContent>
            {(candidates ?? []).map((u) => (
              <SelectItem key={u._id} value={u._id}>
                {u.name ?? u.email ?? u._id} ({u.role})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          size="sm"
          disabled={!candidateId}
          onClick={async () => {
            try {
              await assign({ formId, userId: candidateId as Id<"users"> });
              setCandidateId("");
              toast.success(common("save"));
            } catch (e) {
              toast.error(e instanceof Error ? e.message : "Failed");
            }
          }}
        >
          {t("assignFormAdmin")}
        </Button>
      </div>
    </FormSection>
  );
}
