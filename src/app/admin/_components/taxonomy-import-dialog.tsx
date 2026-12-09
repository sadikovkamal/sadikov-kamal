"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, FileSpreadsheet, Upload, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  ImportModeToggle,
  ImportResultLinks,
  ImportRowsTable,
  type ImportMode,
} from "./import-rows";
import {
  previewTaxonomyImportAction,
  executeTaxonomyImportAction,
  type TaxonomyPreviewSuccess as PreviewSuccess,
  type TaxonomyExecuteSuccess as ExecuteSuccess,
} from "../_actions/taxonomy-import";
import type { TaxonomyKind } from "@/lib/taxonomy/taxonomy-xlsx";

const COPY: Record<
  TaxonomyKind,
  { title: string; noun: string; template: string; nested: boolean; codeHint: string; done: string }
> = {
  topics: {
    title: "Mavzularni XLSX dan import qilish",
    noun: "mavzu",
    template: "/api/topics-import-template",
    nested: true,
    codeHint: "T######",
    done: "Daraxtni ko'rish",
  },
  sources: {
    title: "Manbalarni XLSX dan import qilish",
    noun: "manba",
    template: "/api/sources-import-template",
    nested: true,
    codeHint: "S######",
    done: "Manbalarni ko'rish",
  },
  age_categories: {
    title: "Yosh toifalarini XLSX dan import qilish",
    noun: "yosh toifasi",
    template: "/api/age-categories-import-template",
    nested: false,
    codeHint: "A######",
    done: "Ro'yxatni ko'rish",
  },
};

/**
 * Three-step modal (board 61 · D): Fayl → Tekshiruv → Natija, shared by
 * the topics, sources and age-categories XLSX importers. The step-2
 * primary button states the row count and doubles as the confirm.
 */
export function TaxonomyImportDialog({
  kind,
  open,
  onOpenChange,
}: {
  kind: TaxonomyKind;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const copy = COPY[kind];
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PreviewSuccess | null>(null);
  const [success, setSuccess] = useState<ExecuteSuccess | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<ImportMode>("all");
  const [dragOver, setDragOver] = useState(false);
  const [isPreviewing, startPreview] = useTransition();
  const [isImporting, startImport] = useTransition();

  function reset() {
    setFile(null);
    setPreview(null);
    setSuccess(null);
    setError(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  function closeAll() {
    reset();
    onOpenChange(false);
  }

  function onPreview() {
    if (!file) return;
    setError(null);
    setPreview(null);
    setSuccess(null);
    startPreview(async () => {
      const fd = new FormData();
      fd.append("kind", kind);
      fd.append("file", file);
      const res = await previewTaxonomyImportAction(fd);
      if ("error" in res) {
        setError(res.error);
      } else {
        setPreview(res);
      }
    });
  }

  function onExecute() {
    if (!file) return;
    setError(null);
    startImport(async () => {
      const fd = new FormData();
      fd.append("kind", kind);
      fd.append("file", file);
      fd.append("mode", mode);
      const res = await executeTaxonomyImportAction(fd);
      if ("error" in res) {
        setError(res.error);
      } else {
        setPreview(null);
        setSuccess(res);
        router.refresh();
      }
    });
  }

  const validation = preview?.validation ?? null;
  const isClean =
    !!validation &&
    validation.bundleErrors.length === 0 &&
    validation.errorCount === 0 &&
    validation.okCount > 0;
  const canImport =
    isClean ||
    (!!validation && mode === "skip" && validation.bundleErrors.length === 0 && validation.okCount > 0);
  const busy = isPreviewing || isImporting;
  const step = success ? 3 : validation ? 2 : 1;

  function pickFile(f: File | null) {
    setFile(f);
    setMode("all");
    setPreview(null);
    setSuccess(null);
    setError(null);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o && !busy) closeAll();
        else if (o) onOpenChange(o);
      }}
    >
      <DialogContent className="sm:max-w-lg" showCloseButton={!busy} aria-busy={busy}>
        <DialogHeader>
          <div className="flex items-baseline justify-between gap-3 pr-8">
            <DialogTitle className="pr-0">
              {step === 3 ? "Tayyor" : step === 2 ? "Tekshiruv" : copy.title}
            </DialogTitle>
            <span className="mono shrink-0 text-[12px] text-ink3">{step}/3</span>
          </div>
          {step === 2 && file && (
            <p className="mono truncate text-[12px] text-ink3">
              {file.name} · {preview!.parsedSummary.rowCount} qator
            </p>
          )}
          <div className="flex gap-1" role="img" aria-label={`${step}-bosqich, jami 3`}>
            {[1, 2, 3].map((s) => (
              <span key={s} className="bar flex-1">
                {s <= step && <i className={cn(step === 3 && "bg-ok")} />}
              </span>
            ))}
          </div>
          {step === 1 && (
            <DialogDescription>
              {copy.nested ? (
                <>
                  Ustunlar: <Col>name</Col>, <Col>parent_id</Col>, <Col>description</Col>, ixtiyoriy{" "}
                  <Col>slug</Col> va <Col>parent_slug</Col>. Ota — mavjud <Col>{copy.codeHint}</Col>{" "}
                  kodi, slug yoki shu fayldagi istalgan qator. Bazada bor slug — o&apos;sha{" "}
                  {copy.noun} yangilanadi.
                </>
              ) : (
                <>
                  Ustunlar: <Col>name</Col>, <Col>description</Col>, ixtiyoriy <Col>slug</Col>. Bazada
                  bor slug — o&apos;sha {copy.noun} yangilanadi.
                </>
              )}
            </DialogDescription>
          )}
        </DialogHeader>

        {success ? (
          <div className="flex flex-col items-center gap-2 py-3 text-center">
            <SuccessMark />
            <p className="disp mt-2 text-[22px] text-ink">
              {success.createdCodes.length} ta qo&apos;shildi
              {success.updatedCodes.length > 0 && `, ${success.updatedCodes.length} ta yangilandi`}
            </p>
            {success.skippedCount > 0 && (
              <p className="text-[13px] text-warn">{success.skippedCount} ta qator o&apos;tkazib yuborildi</p>
            )}
            <ImportResultLinks batchId={success.batchId} />
            {success.createdCodes.length > 0 && (
              <div className="mt-1 max-h-40 w-full overflow-auto rounded-lg border border-line bg-bg p-2.5">
                <div className="flex flex-wrap justify-center gap-1.5">
                  {success.createdCodes.map((c) => (
                    <span key={c} className="chip mono text-[11px]">
                      {c}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              disabled={busy}
              onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
            />

            {file ? (
              <div className="flex items-center gap-3 rounded-[10px] border border-line2 bg-bg px-3 py-2.5">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-acc-soft text-acc-ink">
                  <FileSpreadsheet className="size-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-medium text-ink">{file.name}</p>
                  <p className="mono text-[11.5px] text-ink3">{(file.size / 1024).toFixed(1)} KB</p>
                </div>
                <button
                  type="button"
                  aria-label="Faylni olib tashlash"
                  disabled={busy}
                  onClick={() => {
                    pickFile(null);
                    if (inputRef.current) inputRef.current.value = "";
                  }}
                  className="btn sm g ic max-sm:size-11"
                >
                  <X aria-hidden />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f && f.name.toLowerCase().endsWith(".xlsx")) pickFile(f);
                }}
                disabled={busy}
                className={cn(
                  "flex w-full flex-col items-center gap-2 rounded-[12px] border-[1.5px] border-dashed px-4 py-7 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc-ink disabled:opacity-50",
                  dragOver ? "border-acc bg-acc-soft" : "border-line2 bg-bg hover:border-ink3 hover:bg-s2"
                )}
              >
                <span
                  className={cn(
                    "flex size-11 items-center justify-center rounded-[10px] border border-line2 bg-s1 text-acc-ink",
                    dragOver && "float"
                  )}
                  aria-hidden
                >
                  <Upload className="size-5" />
                </span>
                <span className="text-[14px] font-semibold text-ink">Faylni shu yerga tashlang</span>
                <span className="text-[12.5px] text-ink3">
                  yoki <span className="acc">tanlang</span> · .xlsx
                </span>
              </button>
            )}

            {!validation && (
              <a
                href={copy.template}
                className="inline-flex items-center gap-1.5 self-start text-[12.5px] text-acc-ink hover:underline"
              >
                <Download className="size-3.5" aria-hidden />
                Namuna XLSX yuklab olish
              </a>
            )}

            {validation && (
              <ValidationDetails validation={validation} parsed={preview!.parsedSummary} />
            )}
            {validation && validation.bundleErrors.length === 0 && (
              <ImportModeToggle
                mode={mode}
                onChange={setMode}
                errorCount={validation.errorCount}
                okCount={validation.okCount}
                disabled={busy}
              />
            )}

            {error && (
              <p role="alert" className="text-[13px] leading-relaxed text-err">
                {error}
              </p>
            )}
          </div>
        )}

        <DialogFooter>
          {success ? (
            <>
              <button type="button" className="btn" onClick={() => reset()}>
                Yana import
              </button>
              <button type="button" className="btn p" onClick={closeAll}>
                {copy.done}
              </button>
            </>
          ) : validation ? (
            <>
              <button
                type="button"
                className="btn g sm:mr-auto"
                disabled={busy}
                onClick={() => {
                  setPreview(null);
                  setError(null);
                }}
              >
                Orqaga
              </button>
              <button type="button" className="btn" onClick={closeAll} disabled={busy}>
                Yopish
              </button>
              {canImport && (
                <button type="button" className="btn p min-w-40" onClick={onExecute} disabled={busy}>
                  {isImporting && <span className="spin border-white/35 border-t-white" aria-hidden />}
                  {isImporting ? "Qo'shilmoqda" : `${validation.okCount} tasini import qilish`}
                </button>
              )}
            </>
          ) : (
            <>
              <button type="button" className="btn" onClick={closeAll} disabled={busy}>
                Bekor qilish
              </button>
              <button
                type="button"
                className="btn p min-w-32"
                onClick={onPreview}
                disabled={!file || busy}
              >
                {isPreviewing && <span className="spin border-white/35 border-t-white" aria-hidden />}
                {isPreviewing ? "Tekshirilmoqda" : "Tekshirish"}
              </button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Col({ children }: { children: React.ReactNode }) {
  return <code className="mono rounded bg-s3 px-1 text-[12px] text-ink">{children}</code>;
}

function SuccessMark() {
  return (
    <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden className="popin text-ok">
      <circle
        cx="28"
        cy="28"
        r="26"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        className="draw"
        style={{ "--len": 170 } as React.CSSProperties}
      />
      <path
        d="M18 29l7 7 13-15"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="draw"
        style={{ "--len": 40 } as React.CSSProperties}
      />
    </svg>
  );
}

function ValidationDetails({
  validation,
  parsed,
}: {
  validation: NonNullable<PreviewSuccess["validation"]>;
  parsed: PreviewSuccess["parsedSummary"];
}) {
  const isClean = validation.bundleErrors.length === 0 && validation.errorCount === 0;
  const okRows = validation.rows.filter((r) => r.status === "ok");
  const updates = okRows.filter((r) => r.action === "update").length;
  const creates = okRows.length - updates;
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap gap-1.5">
        <span className="chip">
          Jami <span className="mono">{parsed.rowCount}</span>
        </span>
        {updates > 0 && (
          <span className="chip a">
            {creates} yangi · {updates} yangilanadi
          </span>
        )}
        {validation.okCount > 0 && (
          <span className="chip ok">
            <span className="dot" aria-hidden />
            {validation.okCount} to&apos;g&apos;ri
          </span>
        )}
        {validation.errorCount > 0 && (
          <span className="chip e">
            <span className="dot" aria-hidden />
            {validation.errorCount} xato
          </span>
        )}
      </div>

      {isClean && (
        <p
          role="status"
          className="rounded-lg border border-ok/30 bg-ok-soft px-3 py-2 text-[13px] text-ok"
        >
          Fayl tayyor — import qilish mumkin.
        </p>
      )}

      {validation.bundleErrors.length > 0 && (
        <div role="alert" className="rounded-lg border border-err/30 bg-err-soft px-3 py-2.5 text-[13px] text-err">
          <p className="font-medium">Fayl darajasidagi xatolar</p>
          <ul className="mt-1 ml-4 list-disc">
            {validation.bundleErrors.map((e, i) => (
              <li key={`bundle-${i}-${e}`}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      <ImportRowsTable
        rows={validation.rows.map((r) => ({
          key: String(r.excelRow),
          label: String(r.excelRow),
          title: r.slug ? `${r.name} · ${r.slug}` : r.name,
          status: r.status,
          action: r.action,
          existingCode: r.existing?.code ?? null,
          errors: r.errors,
        }))}
      />
    </div>
  );
}
