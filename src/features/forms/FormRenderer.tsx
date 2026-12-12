"use client";

import { useEffect, useMemo, useState } from "react";
import { useForm, Controller, type FieldValues } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useLocale, useTranslations } from "next-intl";
import type {
  FieldDef,
  RegistrationDataValue,
  StepDef,
} from "@/convex/lib/validators";
import { pickLocalized } from "@/convex/lib/validators";
import { buildStepSchema, type FieldMessages } from "./schema";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Upload } from "lucide-react";

export type FormValues = Record<string, RegistrationDataValue>;

export function fieldMessages(
  t: (
    k:
      | "requiredField"
      | "invalidEmail"
      | "invalidPhone"
      | "invalidNumber"
      | "invalidOption"
      | "tooShort"
      | "tooLong"
      | "tooSmall"
      | "tooLarge"
      | "invalidDate",
  ) => string,
): FieldMessages {
  return {
    required: t("requiredField"),
    invalidEmail: t("invalidEmail"),
    invalidPhone: t("invalidPhone"),
    invalidNumber: t("invalidNumber"),
    invalidOption: t("invalidOption"),
    tooShort: t("tooShort"),
    tooLong: t("tooLong"),
    tooSmall: t("tooSmall"),
    tooLarge: t("tooLarge"),
    invalidDate: t("invalidDate"),
  };
}

/**
 * Renders one step for BOTH the public wizard and the builder preview
 * (single source of truth for how a field definition looks/behaves).
 */
export function FormRenderer({
  step,
  locale,
  defaultValues,
  onSubmit,
  submitLabel,
  onValuesChange,
  onFileSelected,
  filePreviews,
  disabled = false,
  serverErrors,
}: {
  step: StepDef;
  locale: "id" | "en";
  defaultValues?: FormValues;
  onSubmit: (values: FormValues) => void | Promise<void>;
  submitLabel?: string;
  onValuesChange?: (values: FormValues) => void;
  onFileSelected?: (fieldKey: string, file: File) => void;
  filePreviews?: Record<string, string>;
  disabled?: boolean;
  serverErrors?: Record<string, string>;
}) {
  const t = useTranslations("Register");
  const msgs = useMemo(() => fieldMessages(t), [t]);
  const schema = useMemo(() => buildStepSchema(step.fields, msgs), [step, msgs]);

  const form = useForm<FieldValues>({
    resolver: zodResolver(schema),
    defaultValues: defaultValues ?? {},
    mode: "onBlur",
  });

  const [pendingUploads, setPendingUploads] = useState(0);
  const handleFileSelected = async (key: string, file: File) => {
    if (!onFileSelected) return;
    setPendingUploads((n) => n + 1);
    try {
      await onFileSelected(key, file);
    } finally {
      setPendingUploads((n) => Math.max(0, n - 1));
    }
  };

  useEffect(() => {
    if (!serverErrors) return;
    for (const [key, message] of Object.entries(serverErrors)) {
      form.setError(key, { type: "server", message });
    }
  }, [serverErrors, form]);

  return (
    <form
      className="space-y-5"
      onSubmit={form.handleSubmit(
        async (values) => {
          await onSubmit(values as FormValues);
        },
      )}
      onChange={() => {
        onValuesChange?.(form.getValues() as FormValues);
      }}
    >
      {step.fields.map((field) => (
        <FieldControl
          key={field.id}
          field={field}
          locale={locale}
          form={form}
          disabled={disabled}
          onFileSelected={onFileSelected ? handleFileSelected : undefined}
          filePreview={filePreviews?.[field.key]}
        />
      ))}
      {submitLabel ? (
        <Button type="submit" disabled={disabled || form.formState.isSubmitting || pendingUploads > 0} className="w-full sm:w-auto">
          {submitLabel}
        </Button>
      ) : null}
    </form>
  );
}

// Exposed for wizard autosave wiring: parent drives its own form instance
// through registerFieldError helper below.

function FieldControl({
  field,
  locale,
  form,
  disabled,
  onFileSelected,
  filePreview,
}: {
  field: FieldDef;
  locale: "id" | "en";
  form: ReturnType<typeof useForm<FieldValues>>;
  disabled?: boolean;
  onFileSelected?: (fieldKey: string, file: File) => void;
  filePreview?: string;
}) {
  const label = pickLocalized(field.label, locale);
  const help = field.helpText ? pickLocalized(field.helpText, locale) : null;
  const placeholder = field.placeholder
    ? pickLocalized(field.placeholder, locale)
    : undefined;
  const error = form.formState.errors[field.key];
  const control = form.control;
  const helpId = help ? `field-${field.key}-help` : undefined;
  const errorId = error ? `field-${field.key}-error` : undefined;
  const describedBy = [helpId, errorId].filter(Boolean).join(" ") || undefined;
  const errorProps = error
    ? { "aria-invalid": true as const, "aria-describedby": describedBy }
    : { "aria-describedby": describedBy };

  return (
    <div className="space-y-2">
      <Label htmlFor={`field-${field.key}`}>
        {label}
        {field.required ? (
          <span className="text-destructive" aria-hidden="true">
            {" "}
            *
          </span>
        ) : null}
      </Label>
      {renderInput()}
      {help ? (
        <p id={helpId} className="text-xs text-muted-foreground">
          {help}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {String(error.message ?? "Invalid")}
        </p>
      ) : null}
    </div>
  );

  function renderInput() {
    switch (field.type) {
      case "textarea":
        return (
          <Controller
            control={control}
            name={field.key}
            render={({ field: f }) => (
              <Textarea
                {...errorProps}
                id={`field-${field.key}`}
                placeholder={placeholder}
                disabled={disabled}
                rows={4}
                value={typeof f.value === "string" ? f.value : ""}
                onChange={f.onChange}
                onBlur={f.onBlur}
              />
            )}
          />
        );
      case "select":
        return (
          <Controller
            control={control}
            name={field.key}
            render={({ field: f }) => (
              <Select
                value={typeof f.value === "string" ? f.value : undefined}
                onValueChange={f.onChange}
                disabled={disabled}
              >
                <SelectTrigger {...errorProps} id={`field-${field.key}`}>
                  <SelectValue placeholder={placeholder} />
                </SelectTrigger>
                <SelectContent>
                  {(field.options ?? []).map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {pickLocalized(o.label, locale)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        );
      case "radio":
        return (
          <Controller
            control={control}
            name={field.key}
            render={({ field: f }) => (
              <RadioGroup
                {...errorProps}
                value={typeof f.value === "string" ? f.value : undefined}
                onValueChange={f.onChange}
                disabled={disabled}
                className="space-y-2"
              >
                {(field.options ?? []).map((o) => (
                  <label key={o.value} className="flex items-center gap-2 text-sm">
                    <RadioGroupItem value={o.value} id={`field-${field.key}-${o.value}`} />
                    {pickLocalized(o.label, locale)}
                  </label>
                ))}
              </RadioGroup>
            )}
          />
        );
      case "checkbox":
        return (
          <Controller
            control={control}
            name={field.key}
            defaultValue={[]}
            render={({ field: f }) => {
              const arr = Array.isArray(f.value) ? (f.value as string[]) : [];
              return (
                <div className="space-y-2">
                  {(field.options ?? []).map((o) => (
                    <label key={o.value} className="flex items-center gap-2 text-sm">
                      <Checkbox
                        id={`field-${field.key}-${o.value}`}
                        checked={arr.includes(o.value)}
                        disabled={disabled}
                        onCheckedChange={(checked) => {
                          const next = checked
                            ? [...arr, o.value]
                            : arr.filter((v) => v !== o.value);
                          f.onChange(next);
                        }}
                      />
                      {pickLocalized(o.label, locale)}
                    </label>
                  ))}
                </div>
              );
            }}
          />
        );
      case "file":
        return (
          <div className="space-y-2">
            <Controller
              control={control}
              name={field.key}
              render={({ field: f }) => (
                <Input
                  {...errorProps}
                  id={`field-${field.key}`}
                  type="file"
                  accept="image/*,application/pdf"
                  disabled={disabled || !onFileSelected}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file || !onFileSelected) return;
                    try {
                      await onFileSelected(field.key, file);
                      f.onChange("__uploaded__");
                    } catch (err) {
                      form.setError(field.key, {
                        type: "manual",
                        message: err instanceof Error ? err.message : "Upload failed",
                      });
                    }
                  }}
                />
              )}
            />
            {filePreview ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Upload className="size-4" />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={filePreview} alt="" className="h-10 rounded object-cover" />
              </div>
            ) : null}
          </div>
        );
      case "number":
        return (
          <Controller
            control={control}
            name={field.key}
            render={({ field: f }) => (
              <Input
                {...errorProps}
                id={`field-${field.key}`}
                type="number"
                placeholder={placeholder}
                disabled={disabled}
                value={typeof f.value === "number" ? f.value : ""}
                onChange={(e) => f.onChange(e.target.value === "" ? undefined : Number(e.target.value))}
                onBlur={f.onBlur}
              />
            )}
          />
        );
      default:
        return (
          <Controller
            control={control}
            name={field.key}
            render={({ field: f }) => (
              <Input
                {...errorProps}
                id={`field-${field.key}`}
                type={field.type === "email" ? "email" : field.type === "phone" ? "tel" : field.type === "date" ? "date" : "text"}
                placeholder={placeholder}
                disabled={disabled}
                value={typeof f.value === "string" ? f.value : ""}
                onChange={f.onChange}
                onBlur={f.onBlur}
              />
            )}
          />
        );
    }
  }
}

export function useRendererLocale(): "id" | "en" {
  const locale = useLocale();
  return locale === "en" ? "en" : "id";
}
