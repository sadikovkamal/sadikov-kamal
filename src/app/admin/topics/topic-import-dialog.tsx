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
  previewTopicsImportAction,
  executeTopicsImportAction,
  type PreviewSuccess,
  type ExecuteSuccess,
} from "./_import-actions";

/**
 * Three-step modal (board 61 · D): Fayl → Tekshiruv → Natija. Mirrors the
 * problem ZIP importer but specialized for the topics XLSX schema. The
 * step-2 primary button states the row count and doubles as the confirm.
 */
export function TopicImportDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PreviewSuccess | null>(null);
  const [success, setSuccess] = useState<ExecuteSuccess | null>(null);
  const [error, setError] = useState<string | null>(null);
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
      fd.append("file", file);
      const res = await previewTopicsImportAction(fd);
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
      fd.append("file", file);
      const res = await executeTopicsImportAction(fd);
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
  const busy = isPreviewing || isImporting;
  const step = success ? 3 : validation ? 2 : 1;

  function pickFile(f: File | null) {
    setFile(f);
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
              {step === 3 ? "Tayyor" : step === 2 ? "Tekshiruv" : "Mavzularni XLSX dan import qilish"}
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
              Ustunlar: <Col>name</Col>, <Col>parent_id</Col>, <Col>description</Col>. Asosiy mavzu
              uchun <Col>parent_id = 0</Col>; aks holda mavjud <Col>T######</Col> kodi.
            </DialogDescription>
          )}
        </DialogHeader>

        {success ? (
          <div className="flex flex-col items-center gap-2 py-3 text-center">
            <SuccessMark />
            <p className="disp mt-2 text-[22px] text-ink">
              {success.successCount} ta mavzu qo&apos;shildi
            </p>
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
                href="/api/topics-import-template"
                className="inline-flex items-center gap-1.5 self-start text-[12.5px] text-acc-ink hover:underline"
              >
                <Download className="size-3.5" aria-hidden />
                Namuna XLSX yuklab olish
              </a>
            )}

            {validation && (
              <ValidationDetails validation={validation} parsed={preview!.parsedSummary} />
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
                Daraxtni ko&apos;rish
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
              {isClean && (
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
  const errorRows = validation.rows.filter((r) => r.status === "error");
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap gap-1.5">
        <span className="chip">
          Jami <span className="mono">{parsed.rowCount}</span>
        </span>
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

      {errorRows.length > 0 && (
        <div className="max-h-64 overflow-auto rounded-lg border border-line">
          <table className="tbl text-[12.5px]">
            <thead>
              <tr>
                <th className="w-14">#</th>
                <th>Nomi</th>
                <th>Xato</th>
              </tr>
            </thead>
            <tbody>
              {errorRows.map((r) => (
                <tr key={r.excelRow} className="bg-err-soft hover:bg-err-soft!">
                  <td className="mono align-top text-ink3">{r.excelRow}</td>
                  <td className="align-top">
                    {r.name ? r.name : <span className="text-ink3">(bo&apos;sh)</span>}
                  </td>
                  <td className="text-[12px] text-err">
                    <ul>
                      {r.errors.map((e, i) => (
                        <li key={`err-${i}-${e}`}>{e}</li>
                      ))}
                    </ul>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
