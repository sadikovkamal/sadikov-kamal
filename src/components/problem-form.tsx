"use client";

import { useRef, useState } from "react";
import { IMAGE_ACCEPT } from "@/lib/storage/image-mime";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  useForm,
  FormProvider,
  Controller,
  useFormContext,
  useWatch,
  type FieldErrors,
} from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import dynamic from "next/dynamic";
import { AlertCircle, ImagePlus, RefreshCw, X } from "lucide-react";
import { uploadImageAction } from "@/app/admin/_actions/upload-image";
import { IMAGE_MAX_MB, imageSizeError } from "@/lib/storage/image-upload";
import { MetadataForm } from "@/components/metadata-form";
import { useUnsavedGuard } from "@/components/use-unsaved-guard";
import { actionErrorMessage } from "@/components/action-error";
import type { Topic, AgeCategory, Method } from "@/db/schema";
import type { SourcePickerNode } from "@/components/problem-form-pickers/source-picker";
import {
  createProblemAction,
  updateProblemAction,
} from "@/app/admin/problems/_actions";

// The WYSIWYG editor embeds MathLive/TipTap and only matters in the browser,
// so lazy-load it with ssr:false (mirrors the previous MarkdownEditor import).
const ProblemBodyEditor = dynamic(
  () =>
    import("@/components/problem-body-editor").then(
      (m) => m.ProblemBodyEditor
    ),
  {
    ssr: false,
    loading: () => (
      <div
        className="card flex min-h-[300px] flex-col gap-3 p-4 sm:p-6"
        role="status"
        aria-label="Muharrir yuklanmoqda"
      >
        <div className="skel h-8 w-2/3 max-w-md" />
        <div className="hr" />
        <div className="skel h-4 w-full" />
        <div className="skel h-4 w-11/12" />
        <div className="skel h-4 w-3/5" />
      </div>
    ),
  }
);

const imageSchema = z.object({
  storageKey: z.string().min(1),
  publicUrl: z.string().url(),
  originalFilename: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  mimeType: z.string().min(1),
});

const formSchema = z.object({
  bodyMd: z.string().min(1, "Masala matni bo'sh bo'lmasligi kerak"),
  sourceId: z.string().uuid("Manbani tanlang"),
  topicIds: z.array(z.string()).min(1, "Kamida bitta mavzu tanlang"),
  ageCategoryIds: z
    .array(z.string())
    .min(1, "Kamida bitta yosh toifasini tanlang"),
  // Methods are optional — zero or more allowed. No min(1).
  methodIds: z.array(z.string()),
  image: imageSchema.nullable(),
});

export type ProblemFormValues = z.infer<typeof formSchema>;

/** Top-to-bottom order of the fields on screen. */
const FIELD_ORDER = [
  "topicIds",
  "sourceId",
  "ageCategoryIds",
  "methodIds",
  "bodyMd",
] as const;

export interface ProblemFormProps {
  mode: "create" | "edit";
  problemId?: string;
  defaultValues: ProblemFormValues;
  topicsAvailable: Topic[];
  sourcesAvailable: SourcePickerNode[];
  ageCategoriesAvailable: AgeCategory[];
  methodsAvailable: Method[];
  uploadPrefix: string;
  /** Current R2 public base URL — resolves portable `r2:` image refs for the editor. */
  r2PublicUrl: string;
}

export function ProblemForm({
  mode,
  problemId,
  defaultValues,
  topicsAvailable,
  sourcesAvailable,
  ageCategoriesAvailable,
  methodsAvailable,
  uploadPrefix,
  r2PublicUrl,
}: ProblemFormProps) {
  const router = useRouter();
  const methods = useForm<ProblemFormValues>({
    resolver: zodResolver(formSchema),
    defaultValues,
    mode: "onSubmit",
  });
  const [isSaving, setIsSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  // Saving ends in a redirect, so the guard must stand down while it runs.
  const [submitted, setSubmitted] = useState(false);
  useUnsavedGuard(methods.formState.isDirty && !submitted);

  // Validation failed: bring the first offending field into view — on a
  // long form the message would otherwise sit above the fold, unseen.
  function onInvalid(
    errors: FieldErrors<ProblemFormValues>,
    event?: React.BaseSyntheticEvent
  ) {
    const first = FIELD_ORDER.find((name) => errors[name]);
    const form = event?.target;
    if (!first || !(form instanceof HTMLFormElement)) return;
    const wrapper = form.querySelector<HTMLElement>(`[data-field="${first}"]`);
    if (!wrapper) return;
    wrapper.scrollIntoView({ behavior: "smooth", block: "center" });
    wrapper
      .querySelector<HTMLElement>("button, [contenteditable='true'], input")
      ?.focus({ preventScroll: true });
  }

  async function onSubmit(values: ProblemFormValues) {
    setIsSaving(true);
    setServerError(null);
    setSubmitted(true);
    try {
      const result =
        mode === "create"
          ? await createProblemAction(values)
          : await updateProblemAction(problemId!, values);
      if (result && "error" in result) {
        setServerError(result.error);
        setSubmitted(false);
      }
    } catch (e) {
      if (
        e &&
        typeof e === "object" &&
        "digest" in e &&
        typeof (e as { digest: unknown }).digest === "string" &&
        (e as { digest: string }).digest.startsWith("NEXT_REDIRECT")
      ) {
        throw e;
      }
      setSubmitted(false);
      setServerError(actionErrorMessage(e, "Saqlab bo'lmadi"));
    } finally {
      setIsSaving(false);
    }
  }

  const { isDirty, errors } = methods.formState;
  const errorCount = Object.keys(errors).length;

  return (
    <FormProvider {...methods}>
      <form
        onSubmit={methods.handleSubmit(onSubmit, onInvalid)}
        onKeyDown={(e) => {
          // ⌘↵ / Ctrl+↵ saves. Skip when an inner editor (CodeMirror,
          // MathLive) already handled the keystroke.
          if (
            (e.metaKey || e.ctrlKey) &&
            e.key === "Enter" &&
            !e.nativeEvent.defaultPrevented &&
            !isSaving
          ) {
            e.preventDefault();
            e.currentTarget.requestSubmit();
          }
        }}
        className="flex flex-col gap-6 sm:gap-8"
        noValidate
      >
        {/* Metadata first — Topics lead the form, so the writer commits to
            classification before drafting the markdown body. */}
        <section aria-labelledby="pf-meta" className="flex flex-col gap-4">
          <SectionLabel id="pf-meta">
            {mode === "create"
              ? "Masala · kod saqlanganda beriladi"
              : `Masala · ${problemId ?? ""}`}
          </SectionLabel>
          <MetadataForm
            topicsAvailable={topicsAvailable}
            sourcesAvailable={sourcesAvailable}
            ageCategoriesAvailable={ageCategoriesAvailable}
            methodsAvailable={methodsAvailable}
          />
        </section>

        <div className="hr" aria-hidden />

        <section aria-labelledby="pf-body" className="flex flex-col gap-3" data-field="bodyMd">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <SectionLabel id="pf-body">
              Masala sharti <span className="text-err" aria-hidden>*</span>
            </SectionLabel>
            <span className="subtle hidden text-[12px] sm:inline">
              Formulalar uchun yuqoridagi asboblar paneli
            </span>
          </div>
          <BodyEditor
            fieldName="bodyMd"
            uploadPrefix={uploadPrefix}
            r2PublicUrl={r2PublicUrl}
            showError
          />
        </section>

        <section aria-labelledby="pf-image" className="flex flex-col gap-3">
          <SectionLabel id="pf-image">Masala rasmi · ixtiyoriy</SectionLabel>
          <Controller
            control={methods.control}
            name="image"
            render={({ field }) => (
              <ImageUploadField
                value={field.value}
                onChange={field.onChange}
                uploadPrefix={uploadPrefix}
              />
            )}
          />
        </section>

        {/* Save bar — sticky at the bottom of the viewport (above the phone
            tab-bar on <640px) so the single primary action is always reachable. */}
        <footer className="sticky bottom-[calc(56px+env(safe-area-inset-bottom))] z-20 -mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line bg-bg py-3 sm:bottom-0">
          <div className="min-w-0 flex-1 text-[12.5px]" aria-live="polite">
            <SaveStatus
              isSaving={isSaving}
              serverError={serverError}
              isDirty={isDirty}
              errorCount={errorCount}
              mode={mode}
            />
          </div>
          <div className="flex shrink-0 items-center gap-2 max-sm:w-full">
            <button
              type="button"
              onClick={() => {
                if (
                  methods.formState.isDirty &&
                  !window.confirm(
                    "Saqlanmagan o'zgarishlar bor. Sahifadan chiqilsinmi?"
                  )
                ) {
                  return;
                }
                router.back();
              }}
              disabled={isSaving}
              className="btn g max-sm:h-11 max-sm:flex-1"
            >
              Bekor qilish
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="btn p max-sm:h-11 max-sm:flex-[2]"
            >
              {isSaving && <span className="spin" aria-hidden />}
              {isSaving
                ? "Saqlanmoqda…"
                : mode === "create"
                  ? "Yaratish"
                  : "Saqlash"}
              {!isSaving && (
                <span className="kbd hidden h-[18px] md:inline-flex" aria-hidden>
                  ⌘↵
                </span>
              )}
            </button>
          </div>
        </footer>
      </form>
    </FormProvider>
  );
}

function SaveStatus({
  isSaving,
  serverError,
  isDirty,
  errorCount,
  mode,
}: {
  isSaving: boolean;
  serverError: string | null;
  isDirty: boolean;
  errorCount: number;
  mode: "create" | "edit";
}) {
  if (isSaving) {
    return (
      <span className="muted flex items-center gap-2">
        <span className="spin" aria-hidden />
        Saqlanmoqda…
      </span>
    );
  }
  if (serverError) {
    return (
      <span role="alert" className="flex min-w-0 items-center gap-2 text-err">
        <AlertCircle className="size-3.5 shrink-0" aria-hidden />
        <span className="min-w-0 break-words">
          {"Saqlab bo'lmadi: "}
          {serverError}
        </span>
      </span>
    );
  }
  if (errorCount > 0) {
    return (
      <span className="flex items-center gap-2 text-err">
        <span className="dot" aria-hidden />
        {"Majburiy maydonlarni to'ldiring"}
      </span>
    );
  }
  if (isDirty) {
    return (
      <span className="flex items-center gap-2 text-warn">
        <span className="dot" aria-hidden />
        {"Saqlanmagan o'zgarishlar"}
      </span>
    );
  }
  return (
    <span className="subtle">
      {mode === "create" ? "Yangi masala · qoralama" : "O'zgarish yo'q"}
    </span>
  );
}

function SectionLabel({
  id,
  children,
}: {
  id?: string;
  children: React.ReactNode;
}) {
  return (
    <h2 id={id} className="cap">
      {children}
    </h2>
  );
}

function FieldHint({ message }: { message?: unknown }) {
  if (typeof message !== "string" || !message) return null;
  return (
    <p
      role="alert"
      className="mt-2 flex items-center gap-1.5 text-[12.5px] text-err"
    >
      <AlertCircle className="size-3.5 shrink-0" aria-hidden />
      {message}
    </p>
  );
}

type ImageValue = z.infer<typeof imageSchema> | null;

function ImageUploadField({
  value,
  onChange,
  uploadPrefix,
}: {
  value: ImageValue;
  onChange: (v: ImageValue) => void;
  uploadPrefix: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File) {
    // Reject oversize images up front with a clear message — they'd otherwise
    // fail with a confusing error at the 4 MB server-action body limit.
    const sizeErr = imageSizeError(file);
    if (sizeErr) {
      setError(sizeErr);
      // Clear the input so re-picking the SAME file re-triggers onChange.
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("prefix", uploadPrefix);
      const res = await uploadImageAction(fd);
      if ("success" in res && res.success) {
        onChange({
          storageKey: res.storageKey,
          publicUrl: res.publicUrl,
          originalFilename: file.name,
          sizeBytes: res.sizeBytes,
          mimeType: res.mimeType,
        });
      } else {
        setError(res.error ?? "Yuklab bo'lmadi");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Yuklab bo'lmadi");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const [dragOver, setDragOver] = useState(false);
  const pick = () => inputRef.current?.click();

  return (
    <div className="flex flex-col gap-2">
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFile(f);
        }}
      />
      {value ? (
        <div className="card flex items-center gap-3 p-2.5 sm:p-3">
          <div className="relative size-14 shrink-0 overflow-hidden rounded-[8px] border border-line bg-s2 sm:size-16">
            <Image
              src={value.publicUrl}
              alt={value.originalFilename}
              fill
              sizes="64px"
              className="object-contain"
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13.5px] font-medium text-ink">
              {value.originalFilename}
            </p>
            <p className="subtle mono text-[11.5px] tnum">
              {formatBytes(value.sizeBytes)}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              className="btn sm g max-sm:h-11 max-sm:w-11 max-sm:p-0"
              onClick={pick}
              disabled={uploading}
              title="Rasmni almashtirish"
              aria-label="Rasmni almashtirish"
            >
              {uploading ? <span className="spin" aria-hidden /> : <RefreshCw aria-hidden />}
              <span className="hidden sm:inline">Almashtirish</span>
            </button>
            <button
              type="button"
              aria-label="Rasmni o'chirish"
              title="Rasmni o'chirish"
              onClick={() => onChange(null)}
              className="btn sm g ic max-sm:h-11 max-sm:w-11 hover:text-err"
            >
              <X aria-hidden />
            </button>
          </div>
        </div>
      ) : (
        <div
          onDragOver={(e) => {
            if (!Array.from(e.dataTransfer.types).includes("Files")) return;
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const f = Array.from(e.dataTransfer.files).find((x) =>
              x.type.startsWith("image/")
            );
            if (f) handleFile(f);
          }}
          className={
            "flex flex-col items-start gap-3 rounded-[12px] border border-dashed p-4 transition-colors sm:flex-row sm:items-center sm:gap-4 sm:p-[18px] " +
            (dragOver
              ? "border-acc bg-acc-soft"
              : error
                ? "border-err bg-err-soft"
                : "border-line2 bg-s1")
          }
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-s3 text-ink2">
            {uploading ? (
              <span className="spin" aria-hidden />
            ) : (
              <ImagePlus className="size-[18px]" aria-hidden />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-medium text-ink">
              {uploading
                ? "Yuklanmoqda…"
                : "Rasmni shu yerga tashlang yoki fayl tanlang"}
            </p>
            <p className="subtle text-[12.5px]">
              PNG, JPG, WEBP · {IMAGE_MAX_MB} MB gacha · chizma va grafiklar uchun
            </p>
          </div>
          <button
            type="button"
            className="btn sm max-sm:h-11 max-sm:w-full"
            onClick={pick}
            disabled={uploading}
          >
            Fayl tanlash
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="flex items-center gap-1.5 text-[12.5px] text-err">
          <AlertCircle className="size-3.5 shrink-0" aria-hidden />
          {"Yuklab bo'lmadi: "}
          {error}
        </p>
      )}
    </div>
  );
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Subscribes to a single text field via `useWatch` so keystrokes only
 * re-render this subtree, not the whole form (which would force the
 * MetadataForm + select/popover/command trees to re-render too).
 */
function BodyEditor({
  fieldName,
  uploadPrefix,
  r2PublicUrl,
  showError,
}: {
  fieldName: "bodyMd";
  uploadPrefix: string;
  r2PublicUrl: string;
  showError?: boolean;
}) {
  const { control, setValue, formState } = useFormContext<ProblemFormValues>();
  const value = useWatch({ control, name: fieldName }) ?? "";

  return (
    <>
      <ProblemBodyEditor
        value={value}
        onChange={(v) => setValue(fieldName, v, { shouldDirty: true })}
        uploadPrefix={uploadPrefix}
        r2PublicUrl={r2PublicUrl}
        minHeight="240px"
        enableImageInsertion={false}
      />
      {showError && (
        <FieldHint message={formState.errors[fieldName]?.message} />
      )}
    </>
  );
}
