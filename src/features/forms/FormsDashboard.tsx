"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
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
  FormSection,
  LocaleTabsList,
  SwitchField,
  TextField,
  TextareaField,
} from "@/features/dashboard/fields";
import { FormRenderer } from "@/features/forms/FormRenderer";
import { Link } from "@/i18n/navigation";
import {
  ClipboardList,
  Copy,
  GripVertical,
  Plus,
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

function slugKeyFromLabel(label: string): string {
  return label
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
}

function toLocalInput(ts: number | undefined): string {
  if (!ts) return "";
  const d = new Date(ts - new Date(ts).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

export function FormsDashboard() {
  const t = useTranslations("Forms");
  const forms = useQuery(api.forms.forms.listForms);
  const upsert = useMutation(api.forms.forms.upsertForm);
  const setStatus = useMutation(api.forms.forms.setFormStatus);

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
    return <p className="p-6 text-sm text-muted-foreground">{t("loadError")}</p>;
  }

  const loc: LocalizedString =
    locTab === "id" ? form.title : form.title;
  void loc;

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
                onClick={async () => {
                  await navigator.clipboard
                    .writeText(`${window.location.origin}/register/${f.slug}`)
                    .catch(() => {});
                  toast.success(t("saveForm"));
                }}
              >
                <Copy className="size-4" />
              </Button>
              <Select
                value={f.status}
                onValueChange={async (v) => {
                  await setStatus({ id: f._id, status: v as typeof f.status });
                }}
              >
                <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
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
            <BasicSection form={form} setForm={setForm} locTab={locTab} setLocTab={setLocTab} setLocString={setLocString} />
            <StepsEditor
              form={form}
              setForm={setForm}
              locTab={locTab}
              openField={openField}
              setOpenField={setOpenField}
            />
            <SettingsSection form={form} setForm={setForm} />
            <Button onClick={save}>{t("saveForm")}</Button>
          </TabsContent>
          <TabsContent value="preview" className="space-y-4 pt-4">
            <div className="flex flex-wrap items-center gap-3">
              <LocaleTabsList value={previewLocale} onValueChange={(v) => setPreviewLocale(v as "id" | "en")} />
              <Select value={String(previewStep)} onValueChange={(v) => setPreviewStep(Number(v))}>
                <SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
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
}: {
  form: FormState;
  setForm: React.Dispatch<React.SetStateAction<FormState>>;
  locTab: "id" | "en";
  setLocTab: (v: "id" | "en") => void;
  setLocString: (target: "title" | "description", locale: "id" | "en", value: string) => void;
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
          label="Description"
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
              <SelectTrigger><SelectValue /></SelectTrigger>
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
          <Label>Context</Label>
          <Select value={form.contextKind} onValueChange={(v) => setForm((f) => ({ ...f, contextKind: v as FormState["contextKind"] }))}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="standalone">standalone</SelectItem>
              <SelectItem value="event">event</SelectItem>
              <SelectItem value="organization">organization</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <TextField
          id="form-context-ref"
          label="Context slug (event/org)"
          value={form.contextRefId}
          onChange={(v) => setForm((f) => ({ ...f, contextRefId: v }))}
        />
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
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const activeData = active.data.current as
      | { type: "step" }
      | { type: "field"; stepId: string }
      | undefined;
    const overData = over.data.current as
      | { type: "step" }
      | { type: "field"; stepId: string }
      | undefined;
    if (!activeData) return;

    if (activeData.type === "step") {
      setForm((f) => {
        const from = f.steps.findIndex((s) => s.id === active.id);
        const to = f.steps.findIndex((s) => s.id === over.id);
        if (from === -1 || to === -1) return f;
        const steps = [...f.steps];
        const [item] = steps.splice(from, 1);
        if (!item) return f;
        steps.splice(to, 0, item);
        return { ...f, steps };
      });
      return;
    }

    // Field drag: determine target step + index.
    setForm((f) => {
      const sourceStepIndex = f.steps.findIndex((s) => s.id === activeData.stepId);
      if (sourceStepIndex === -1) return f;
      const sourceStep = f.steps[sourceStepIndex];
      if (!sourceStep) return f;
      const fromIndex = sourceStep.fields.findIndex((fld) => fld.id === active.id);
      if (fromIndex === -1) return f;
      const moving = sourceStep.fields[fromIndex];
      if (!moving) return f;

      let targetStepIndex = sourceStepIndex;
      let targetIndex = sourceStep.fields.length - 1;
      if (overData?.type === "field") {
        const ts = f.steps.findIndex((s) => s.id === overData.stepId);
        if (ts !== -1) {
          targetStepIndex = ts;
          const target = f.steps[ts];
          if (target) {
            const ti = target.fields.findIndex((fld) => fld.id === over.id);
            if (ti !== -1) targetIndex = ti;
          }
        }
      } else if (overData?.type === "step") {
        const ts = f.steps.findIndex((s) => s.id === over.id);
        if (ts !== -1) {
          targetStepIndex = ts;
          targetIndex = f.steps[ts]?.fields.length ?? 0;
        }
      }

      const steps = f.steps.map((s) => ({ ...s, fields: [...s.fields] }));
      const fromStep = steps[sourceStepIndex];
      const toStep = steps[targetStepIndex];
      if (!fromStep || !toStep) return f;
      fromStep.fields.splice(fromIndex, 1);
      const insertAt =
        targetStepIndex === sourceStepIndex
          ? Math.min(targetIndex, toStep.fields.length)
          : Math.min(targetIndex, toStep.fields.length);
      toStep.fields.splice(insertAt, 0, moving);
      return { ...f, steps };
    });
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
              onFieldPatch={(fieldId, patch) =>
                updateStep(stepIndex, {
                  fields: step.fields.map((fld) =>
                    fld.id === fieldId ? { ...fld, ...patch } : fld,
                  ),
                })
              }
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
            aria-label="Drag step"
            {...attributes}
            {...listeners}
          >
            <GripVertical className="size-4" />
          </Button>
          <Input
            value={step.title[locTab] ?? ""}
            onChange={(e) => onTitleChange(e.target.value)}
            placeholder="Step title"
            className="max-w-xs"
            aria-label="Step title"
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
            aria-label="Delete step"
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
          aria-label="Drag field"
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
            <SelectTrigger><SelectValue /></SelectTrigger>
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
      </div>
      {(field.type === "select" || field.type === "radio" || field.type === "checkbox") ? (
        <TextareaField
          id={`fld-opts-${field.id}`}
          label={t("options")}
          value={optionsText}
          rows={4}
          onChange={(v) =>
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
            })
          }
        />
      ) : null}
    </div>
  );
}

function SettingsSection({
  form,
  setForm,
}: {
  form: FormState;
  setForm: React.Dispatch<React.SetStateAction<FormState>>;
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
          label="Step timeout (sec)"
          type="number"
          value={String(s.stepTimeoutSec)}
          onChange={(v) => setSettings({ stepTimeoutSec: Number(v) || 0 })}
        />
        <div className="space-y-2">
          <Label>Identity fields</Label>
          <div className="grid gap-3 sm:grid-cols-3">
            <Select
              value={s.identityFieldKeys.name}
              onValueChange={(v) => setSettings({ identityFieldKeys: { ...s.identityFieldKeys, name: v } })}
            >
              <SelectTrigger><SelectValue placeholder="name field" /></SelectTrigger>
              <SelectContent>
                {allKeys.map((k) => <SelectItem key={k} value={k}>{k} (name)</SelectItem>)}
              </SelectContent>
            </Select>
            <Select
              value={s.identityFieldKeys.phone ?? ""}
              onValueChange={(v) => setSettings({ identityFieldKeys: { ...s.identityFieldKeys, phone: v || undefined } })}
            >
              <SelectTrigger><SelectValue placeholder="phone field (optional)" /></SelectTrigger>
              <SelectContent>
                {allKeys.map((k) => <SelectItem key={k} value={k}>{k} (phone)</SelectItem>)}
              </SelectContent>
            </Select>
            <Select
              value={s.identityFieldKeys.studentNumber ?? ""}
              onValueChange={(v) => setSettings({ identityFieldKeys: { ...s.identityFieldKeys, studentNumber: v || undefined } })}
            >
              <SelectTrigger><SelectValue placeholder="student no. field" /></SelectTrigger>
              <SelectContent>
                {allKeys.map((k) => <SelectItem key={k} value={k}>{k} (student no.)</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-2">
          <Label>Unique fields</Label>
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
      </FormSection>

      <FormSection title="Document verification">
        <SwitchField
          id="set-doc-on"
          label="Enable document verification"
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
            <TextField id="doc-title-id" label="Title (ID)" value={s.documentVerification.title.id} onChange={(v) => setSettings({ documentVerification: { ...s.documentVerification!, title: { ...s.documentVerification!.title, id: v } } })} />
            <TextField id="doc-title-en" label="Title (EN)" value={s.documentVerification.title.en ?? ""} onChange={(v) => setSettings({ documentVerification: { ...s.documentVerification!, title: { ...s.documentVerification!.title, en: v } } })} />
            <TextField id="doc-attempts" label="Max attempts" type="number" value={String(s.documentVerification.maxAttempts)} onChange={(v) => setSettings({ documentVerification: { ...s.documentVerification!, maxAttempts: Number(v) || 1 } })} />
            <TextField id="doc-timeout" label="Timeout (sec)" type="number" value={String(s.documentVerification.timeoutSec)} onChange={(v) => setSettings({ documentVerification: { ...s.documentVerification!, timeoutSec: Number(v) || 0 } })} />
            <SwitchField id="doc-ai" label="AI verification" checked={s.documentVerification.aiVerify} onCheckedChange={(v) => setSettings({ documentVerification: { ...s.documentVerification!, aiVerify: v } })} />
          </div>
        ) : null}
      </FormSection>

      <PaymentSection form={form} setForm={setForm} />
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
    <FormSection title="Payment">
      <SwitchField
        id="pay-on"
        label="Enable payment"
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
            <TextField id="pay-fee" label="Fee (IDR)" type="number" value={String(payment.feeIDR)} onChange={(v) => setPayment({ feeIDR: Number(v) || 0 })} />
            <TextField id="pay-timeout" label="Timeout (sec)" type="number" value={String(payment.timeoutSec)} onChange={(v) => setPayment({ timeoutSec: Number(v) || 0 })} />
            <TextField id="pay-attempts" label="Max attempts" type="number" value={String(payment.maxAttempts)} onChange={(v) => setPayment({ maxAttempts: Number(v) || 1 })} />
            <TextField id="pay-wa" label="WhatsApp group link" value={payment.whatsappGroupLink ?? ""} onChange={(v) => setPayment({ whatsappGroupLink: v || undefined })} />
          </div>
          <SwitchField id="pay-online" label="Online transfer" checked={payment.onlineEnabled} onCheckedChange={(v) => setPayment({ onlineEnabled: v })} />
          <SwitchField id="pay-offline" label="Offline payment" checked={payment.offlineEnabled} onCheckedChange={(v) => setPayment({ offlineEnabled: v })} />
          <SwitchField id="pay-ai" label="AI verification" checked={payment.aiVerify} onCheckedChange={(v) => setPayment({ aiVerify: v })} />
          <div className="space-y-2">
            <Label>Bank accounts</Label>
            {payment.accounts.map((a, i) => (
              <div key={i} className="flex flex-wrap gap-2">
                <Input value={a.bankName} placeholder="Bank" onChange={(e) => setPayment({ accounts: payment.accounts.map((x, j) => j === i ? { ...x, bankName: e.target.value } : x) })} className="w-32" />
                <Input value={a.accountNumber} placeholder="Account number" onChange={(e) => setPayment({ accounts: payment.accounts.map((x, j) => j === i ? { ...x, accountNumber: e.target.value } : x) })} className="w-44" />
                <Input value={a.accountHolder} placeholder="Account holder" onChange={(e) => setPayment({ accounts: payment.accounts.map((x, j) => j === i ? { ...x, accountHolder: e.target.value } : x) })} className="flex-1" />
                <Button type="button" variant="ghost" size="icon" onClick={() => setPayment({ accounts: payment.accounts.filter((_, j) => j !== i) })} aria-label="Remove account">
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" onClick={() => setPayment({ accounts: [...payment.accounts, { bankName: "", accountNumber: "", accountHolder: "" }] })}>
              <Plus className="mr-1 size-4" /> Account
            </Button>
          </div>
          {payment.offlineEnabled ? (
            <div className="grid gap-3 sm:grid-cols-3">
              <TextField id="pay-off-loc" label="Offline location" value={payment.offline?.location ?? ""} onChange={(v) => setPayment({ offline: { location: v, hours: payment.offline?.hours ?? "", deadline: payment.offline?.deadline ?? Date.now() + 86400000 } })} />
              <TextField id="pay-off-hours" label="Offline hours" value={payment.offline?.hours ?? ""} onChange={(v) => setPayment({ offline: { location: payment.offline?.location ?? "", hours: v, deadline: payment.offline?.deadline ?? Date.now() + 86400000 } })} />
              <TextField id="pay-off-deadline" label="Offline deadline" type="datetime-local" value={toLocalInput(payment.offline?.deadline)} onChange={(v) => setPayment({ offline: { location: payment.offline?.location ?? "", hours: payment.offline?.hours ?? "", deadline: v ? new Date(v).getTime() : Date.now() } })} />
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <TextareaField id="pay-complete-id" label="Completion message (ID)" value={payment.completionMessage.id} onChange={(v) => setPayment({ completionMessage: { ...payment.completionMessage, id: v } })} />
            <TextareaField id="pay-complete-en" label="Completion message (EN)" value={payment.completionMessage.en ?? ""} onChange={(v) => setPayment({ completionMessage: { ...payment.completionMessage, en: v } })} />
          </div>
        </div>
      ) : null}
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

  return (
    <FormSection title="Assignment (class/gate)">
      <SwitchField
        id="assign-on"
        label="Enable class/gate assignment"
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
          <TextareaField id="assign-classes" label="Classes (name|max per line)" value={lines(assignment.classes)} rows={4} onChange={(v) => setAssignment({ classes: parseLines(v) })} />
          <TextareaField id="assign-gates" label="Gates (name|max per line)" value={lines(assignment.gates)} rows={4} onChange={(v) => setAssignment({ gates: parseLines(v) })} />
        </div>
      ) : null}
    </FormSection>
  );
}
