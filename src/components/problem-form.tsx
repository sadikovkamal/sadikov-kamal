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
} from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import dynamic from "next/dynamic";
import { ImagePlus, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { uploadImageAction } from "@/app/admin/_actions/upload-image";
import { imageSizeError } from "@/lib/storage/image-upload";
import { MetadataForm } from "@/components/metadata-form";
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
      <div className="rounded-2xl ring-1 ring-foreground/10 bg-card p-4 min-h-[240px] text-muted-foreground text-sm">
        Loading editor…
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

  async function onSubmit(values: ProblemFormValues) {
    setIsSaving(true);
    setServerError(null);
    try {
      const result =
        mode === "create"
          ? await createProblemAction(values)
          : await updateProblemAction(problemId!, values);
      if (result && "error" in result) {
        setServerError(result.error);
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
      setServerError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <FormProvider {...methods}>
      <form onSubmit={methods.handleSubmit(onSubmit)} className="space-y-6">
        {/* Details card first (classification before drafting), then the
            writing surface. The page already has an import column beside. */}
        <div className="flex flex-col gap-6">
          <section className="order-2 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <SectionLabel>Masala matni</SectionLabel>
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
            </div>
            <BodyEditor
              fieldName="bodyMd"
              uploadPrefix={uploadPrefix}
              r2PublicUrl={r2PublicUrl}
              showError
            />
            <p className="text-xs text-muted-foreground">
              <kbd className="rounded border bg-card px-1 font-mono">/</kbd> — sarlavha, ro&apos;yxat, jadval,
              formula; matnni belgilang — format paneli chiqadi.
            </p>
          </section>

          <aside className="order-1 space-y-3 rounded-2xl bg-card p-4 ring-1 ring-foreground/10">
            <SectionLabel>Tafsilotlar</SectionLabel>
            <MetadataForm
              topicsAvailable={topicsAvailable}
              sourcesAvailable={sourcesAvailable}
              ageCategoriesAvailable={ageCategoriesAvailable}
              methodsAvailable={methodsAvailable}
            />
          </aside>
        </div>

        {/* Inline footer — actions sit at the bottom of the form. */}
        <footer className="sticky bottom-0 z-20 -mx-1 flex items-center justify-between gap-3 border-t bg-background/90 px-1 py-3 backdrop-blur">
          <div className="min-w-0 flex-1">
            {serverError && (
              <p className="text-sm text-destructive truncate">
                {serverError}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="ghost"
              onClick={() => router.back()}
              disabled={isSaving}
            >
              Bekor qilish
            </Button>
            <Button type="submit" disabled={isSaving}>
              {isSaving
                ? "Saqlanmoqda…"
                : mode === "create"
                  ? "Yaratish"
                  : "Saqlash"}
            </Button>
          </div>
        </footer>
      </form>
    </FormProvider>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  // Tight uppercase eyebrow — same pattern as MetaRow on the detail page.
  return (
    <h3 className="text-[10px] uppercase tracking-wider font-medium text-muted-foreground">
      {children}
    </h3>
  );
}

function FieldHint({ message }: { message?: unknown }) {
  if (typeof message !== "string" || !message) return null;
  return <p className="text-destructive text-xs mt-2">{message}</p>;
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

  return (
    <div className="flex items-center gap-2 shrink-0">
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFile(f);
        }}
      />
      {value ? (
        <div className="flex items-center gap-2 rounded-md ring-1 ring-foreground/10 bg-card pl-1 pr-2 py-1">
          <div className="relative h-6 w-6 overflow-hidden rounded-sm bg-muted shrink-0">
            <Image
              src={value.publicUrl}
              alt={value.originalFilename}
              fill
              sizes="24px"
              className="object-cover"
            />
          </div>
          <span className="text-xs max-w-[140px] truncate">
            {value.originalFilename}
          </span>
          <button
            type="button"
            aria-label="Rasmni o'chirish"
            onClick={() => onChange(null)}
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
        >
          {uploading ? (
            <Loader2 data-icon="inline-start" className="animate-spin" />
          ) : (
            <ImagePlus data-icon="inline-start" />
          )}
          {uploading ? "Yuklanmoqda…" : "Rasm yuklash"}
        </Button>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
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
        minHeight="360px"
        enableImageInsertion={false}
      />
      {showError && (
        <FieldHint message={formState.errors[fieldName]?.message} />
      )}
    </>
  );
}
