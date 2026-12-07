"use client";

import { Controller, useFormContext } from "react-hook-form";
import {
  AlertCircle,
  BookMarked,
  FolderTree,
  GraduationCap,
  Lightbulb,
} from "lucide-react";
import { TopicTreePicker } from "@/components/problem-form-pickers/topic-tree-picker";
import { AgeCategoryGridPicker } from "@/components/problem-form-pickers/age-category-grid-picker";
import { MethodTreePicker } from "@/components/problem-form-pickers/method-tree-picker";
import {
  SourcePicker,
  type SourcePickerNode,
} from "@/components/problem-form-pickers/source-picker";
import type { Topic, AgeCategory, Method } from "@/db/schema";

export interface MetadataFormProps {
  topicsAvailable: Topic[];
  sourcesAvailable: SourcePickerNode[];
  ageCategoriesAvailable: AgeCategory[];
  methodsAvailable: Method[];
}

/**
 * Grafit definition-list layout: a 150px label column (icon + label +
 * required star) beside each picker; stacks to one column on phones.
 *
 *   Mavzular     → nested tree (popover, multi-select, chips inline)
 *   Manba        → nested tree (popover, single-select)
 *   Yosh toifasi → inline toggle grid (small, stable set)
 *   Metodlar     → nested tree (popover, multi-select, optional)
 */
export function MetadataForm({
  topicsAvailable,
  sourcesAvailable,
  ageCategoriesAvailable,
  methodsAvailable,
}: MetadataFormProps) {
  const { control, formState } = useFormContext();
  const errors = formState.errors;

  return (
    <div className="grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-[150px_minmax(0,1fr)] sm:gap-y-4">
      {/* Topics — placed first so the writer commits to classification
          before drafting the body. */}
      <Row
        id="meta-topics"
        field="topicIds"
        icon={<FolderTree aria-hidden />}
        label="Mavzular"
        required
        error={errors.topicIds?.message}
      >
        <Controller
          control={control}
          name="topicIds"
          render={({ field }) => (
            <TopicTreePicker
              id="problem-topics"
              available={topicsAvailable}
              value={field.value ?? []}
              onChange={field.onChange}
            />
          )}
        />
      </Row>

      <Row
        id="meta-source"
        field="sourceId"
        icon={<BookMarked aria-hidden />}
        label="Manba"
        required
        error={errors.sourceId?.message}
      >
        <Controller
          control={control}
          name="sourceId"
          render={({ field }) => (
            <SourcePicker
              id="problem-source"
              available={sourcesAvailable}
              value={field.value ?? null}
              onChange={field.onChange}
            />
          )}
        />
      </Row>

      {/* Age category — inline toggle grid (small, stable set). */}
      <Row
        id="meta-age"
        field="ageCategoryIds"
        icon={<GraduationCap aria-hidden />}
        label="Yosh toifasi"
        required
        error={errors.ageCategoryIds?.message}
      >
        <Controller
          control={control}
          name="ageCategoryIds"
          render={({ field }) => (
            <AgeCategoryGridPicker
              labelledBy="meta-age"
              available={ageCategoriesAvailable}
              value={field.value ?? []}
              onChange={field.onChange}
            />
          )}
        />
      </Row>

      {/* Methods — optional, can be zero or more. */}
      <Row
        id="meta-methods"
        field="methodIds"
        icon={<Lightbulb aria-hidden />}
        label="Metodlar"
        hint="ixtiyoriy"
        error={errors.methodIds?.message}
      >
        <Controller
          control={control}
          name="methodIds"
          render={({ field }) => (
            <MethodTreePicker
              id="problem-methods"
              available={methodsAvailable}
              value={field.value ?? []}
              onChange={field.onChange}
            />
          )}
        />
      </Row>
    </div>
  );
}

function Row({
  id,
  field,
  icon,
  label,
  required,
  hint,
  error,
  children,
}: {
  id: string;
  /** Form field name — the invalid-submit handler scrolls to it. */
  field: string;
  icon: React.ReactNode;
  label: string;
  required?: boolean;
  hint?: string;
  error?: unknown;
  children: React.ReactNode;
}) {
  return (
    <>
      <div
        id={id}
        className="muted flex items-center gap-2 text-[13.5px] sm:min-h-9 sm:self-start [&_svg]:size-[15px] [&_svg]:shrink-0 [&_svg]:text-ink3"
      >
        {icon}
        <span>{label}</span>
        {required && (
          <span className="text-err" aria-hidden>
            *
          </span>
        )}
        {hint && <span className="subtle text-[11.5px]">· {hint}</span>}
      </div>
      <div
        role="group"
        aria-labelledby={id}
        data-field={field}
        className="-mt-3 flex min-w-0 flex-col gap-2 sm:mt-0"
      >
        {children}
        <FieldError message={error} />
      </div>
    </>
  );
}

function FieldError({ message }: { message?: unknown }) {
  if (typeof message !== "string" || !message) return null;
  return (
    <p role="alert" className="flex items-center gap-1.5 text-[12.5px] text-err">
      <AlertCircle className="size-3.5 shrink-0" aria-hidden />
      {message}
    </p>
  );
}
