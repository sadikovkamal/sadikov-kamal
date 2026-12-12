"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  FileCheck2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  createImportUploadUrlAction,
  previewImportAction,
  startImportAction,
  importChunkAction,
  stopImportAction,
  resumeImportAction,
  finishImportAction,
  type PreviewSuccess,
  type FinishResult,
} from "./_actions";
import {
  ImportModeToggle,
  ImportResultLinks,
  ImportRowsTable,
  type ImportMode,
} from "../../_components/import-rows";

/** Mirror of the server-side import cap (`BUNDLE_LIMITS.maxBytes`). */
const MAX_IMPORT_MB = 25;

type ImportSummary = Extract<FinishResult, { success: true }>;

/** A run in progress (or stopped): the batch and how far it got. */
interface RunState {
  batchId: string;
  processed: number;
  total: number;
  created: number;
  updated: number;
  skipped: number;
  /** Set when the run stopped; it can be resumed from `processed`. */
  error: string | null;
}

/**
 * Server actions that end in a platform error (503, network) reject;
 * each chunk is idempotent on the server, so it is safe to try again.
 */
async function withRetry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (i < tries - 1) await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
  throw last;
}

/** Merge one validated slice into the report so far. */
function mergePreview(acc: PreviewSuccess, part: PreviewSuccess): PreviewSuccess {
  return {
    ...part,
    validation: {
      bundleErrors: acc.validation.bundleErrors,
      problems: [...acc.validation.problems, ...part.validation.problems],
      okCount: acc.validation.okCount + part.validation.okCount,
      errorCount: acc.validation.errorCount + part.validation.errorCount,
    },
  };
}

/**
 * PUT a file straight to R2 via a presigned URL, reporting upload
 * progress. Uses XMLHttpRequest because `fetch` can't observe upload
 * progress. The `Content-Type` must match what the URL was signed with,
 * or R2 rejects the signature.
 */
function uploadToR2(
  url: string,
  file: File,
  contentType: string,
  onProgress: (pct: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) {
        onProgress(Math.round((e.loaded / e.total) * 100));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`Yuklab bo'lmadi (HTTP ${xhr.status})`));
    };
    xhr.onerror = () =>
      reject(
        new Error(
          "Yuklab bo'lmadi — tarmoq yoki CORS xatosi. R2 sozlamalarini tekshiring."
        )
      );
    xhr.send(file);
  });
}

/**
 * Two-stage import flow:
 *
 *   1. Pick ZIP → click "Tekshirish".
 *   2. Server parses + validates. Modal opens:
 *      - If clean: "Importni boshlash" button + confirm step.
 *      - If broken: per-problem error list. Only "Yopish" — user fixes
 *        the ZIP and retries.
 *   3. After execute: success modal lists the newly-created P####### codes
 *      with a "Masalalar ro'yxatiga o'tish" button.
 */
export function ImportUploader() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  // Key of the ZIP staged in R2. Set after a successful upload + preview,
  // reused for execute so the file is uploaded only once.
  const [storageKey, setStorageKey] = useState<string | null>(null);
  // Direct-to-R2 upload progress (0-100), or null when not uploading.
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [preview, setPreview] = useState<PreviewSuccess | null>(null);
  const [success, setSuccess] = useState<ImportSummary | null>(null);
  // Preview slices validated so far.
  const [checked, setChecked] = useState<{ done: number; total: number } | null>(null);
  const [run, setRun] = useState<RunState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [mode, setMode] = useState<ImportMode>("all");
  const [isPreviewing, startPreview] = useTransition();
  const [isImporting, startImport] = useTransition();

  function reset() {
    setFile(null);
    setStorageKey(null);
    setUploadPct(null);
    setPreview(null);
    setSuccess(null);
    setError(null);
    setConfirmOpen(false);
    setChecked(null);
    setRun(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  function onPreview() {
    if (!file) return;
    if (file.size > MAX_IMPORT_MB * 1024 * 1024) {
      setError(`Arxiv juda katta (maksimum ${MAX_IMPORT_MB} MB).`);
      return;
    }
    setError(null);
    setPreview(null);
    setSuccess(null);
    setStorageKey(null);
    startPreview(async () => {
      // 1. Ask the server for a short-lived presigned PUT.
      const urlRes = await createImportUploadUrlAction();
      if ("error" in urlRes) {
        setError(urlRes.error);
        return;
      }
      // 2. Upload the ZIP straight to R2 (never touches the Worker).
      setUploadPct(0);
      try {
        await uploadToR2(
          urlRes.uploadUrl,
          file,
          urlRes.contentType,
          setUploadPct
        );
      } catch (e) {
        setUploadPct(null);
        setError(e instanceof Error ? e.message : "Yuklab bo'lmadi");
        return;
      }
      setUploadPct(null);
      // 3. Validate the staged object slice by slice (KaTeX checks are
      //    heavy: one request per ~50 problems keeps each one small).
      let merged: PreviewSuccess | null = null;
      let from = 0;
      try {
        for (;;) {
          const res = await withRetry(() => previewImportAction(urlRes.storageKey, from));
          if ("error" in res) {
            setError(res.error);
            return;
          }
          if (merged && res.bundleSha !== merged.bundleSha) {
            setError("Fayl tekshiruv paytida o'zgardi — qaytadan yuklang.");
            return;
          }
          merged = merged ? mergePreview(merged, res) : res;
          const total = res.parsedSummary.problemCount;
          setChecked({ done: res.next ?? total, total });
          if (res.next === null) break;
          from = res.next;
        }
      } catch {
        setError("Server javob bermadi. Birozdan keyin qaytadan urinib ko'ring.");
        return;
      } finally {
        setChecked(null);
      }
      setStorageKey(urlRes.storageKey);
      setPreview(merged);
    });
  }

  /** Write chunks from `from` until the run is done or stops. */
  async function runChunks(start: RunState) {
    let state = start;
    setRun(state);
    while (state.processed < state.total) {
      const from = state.processed;
      let res;
      try {
        res = await withRetry(() => importChunkAction(state.batchId, from));
      } catch {
        const msg = "Server javob bermadi";
        await stopImportAction(state.batchId, msg).catch(() => {});
        setRun({ ...state, error: `${msg}. Yozilganlar saqlandi — davom ettirishingiz mumkin.` });
        return;
      }
      if ("error" in res) {
        setRun({ ...state, error: res.error });
        return;
      }
      state = { ...state, ...res, error: null };
      setRun(state);
      if (res.done) break;
    }
    const fin = await withRetry(() => finishImportAction(state.batchId)).catch(() => null);
    if (!fin || "error" in fin) {
      setRun({ ...state, error: fin?.error ?? "Natijani olib bo'lmadi" });
      return;
    }
    setRun(null);
    setPreview(null);
    setConfirmOpen(false);
    setSuccess(fin);
    router.refresh();
  }

  function onExecute() {
    if (!storageKey || !preview) return;
    setError(null);
    const bundleSha = preview.bundleSha;
    startImport(async () => {
      let st;
      try {
        st = await startImportAction(storageKey, { mode, filename: file?.name, bundleSha });
      } catch {
        st = { error: "Server javob bermadi. Qaytadan urinib ko'ring." };
      }
      if ("error" in st) {
        setError(st.error);
        setConfirmOpen(false);
        return;
      }
      await runChunks({
        batchId: st.batchId,
        processed: 0,
        total: st.total,
        created: 0,
        updated: 0,
        skipped: 0,
        error: null,
      });
    });
  }

  function onResume() {
    if (!run) return;
    const batchId = run.batchId;
    startImport(async () => {
      const r = await resumeImportAction(batchId).catch(() => null);
      if (!r || "error" in r) {
        setRun((cur) => (cur ? { ...cur, error: r?.error ?? "Server javob bermadi" } : cur));
        return;
      }
      await runChunks({ batchId, ...r, error: null });
    });
  }

  const validation = preview?.validation ?? null;
  const isClean =
    !!validation &&
    validation.bundleErrors.length === 0 &&
    validation.errorCount === 0 &&
    validation.problems.length > 0;

  const okProblems = validation?.problems.filter((p) => p.status === "ok") ?? [];
  const updateCount = okProblems.filter((p) => p.action === "update").length;
  const createCount = okProblems.length - updateCount;
  // Partial import: the good problems go in, the rest land in the report.
  const canImport =
    isClean ||
    (!!validation &&
      mode === "skip" &&
      validation.bundleErrors.length === 0 &&
      okProblems.length > 0);
  const skipCount = canImport && !isClean ? (validation?.errorCount ?? 0) : 0;

  const busy = isPreviewing || isImporting;
  // Stepper: 1 Tanlash → 2 Tekshirish → 3 Tasdiq.
  const step1Done = !!file;
  const step2Done = !!preview || !!success;
  const step3Done = !!success;

  function acceptFile(f: File | null) {
    setFile(f);
    setMode("all");
    setStorageKey(null);
    setPreview(null);
    setSuccess(null);
    setError(null);
  }

  return (
    <div className="flex flex-col gap-4">
      <ol
        aria-label="Import bosqichlari"
        className="grid grid-cols-3 gap-1.5 text-[12px]"
      >
        <Step
          n={1}
          label="Tanlash"
          state={step1Done ? "done" : "active"}
        />
        <Step
          n={2}
          label="Tekshirish"
          state={step2Done ? "done" : step1Done ? "active" : "todo"}
          progress={isPreviewing ? (uploadPct ?? 100) : undefined}
        />
        <Step
          n={3}
          label="Tasdiq"
          state={step3Done ? "done" : step2Done ? "active" : "todo"}
        />
      </ol>

      <input
        ref={inputRef}
        id="zip"
        type="file"
        accept=".zip,application/zip"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        disabled={busy}
        onChange={(e) => acceptFile(e.target.files?.[0] ?? null)}
      />

      {file ? (
        <div className="card flex items-center gap-3 bg-bg p-3">
          <span className="chip a mono shrink-0">.zip</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13.5px] font-medium text-ink">
              {file.name}
            </p>
            <p className="subtle mono text-[11.5px] tnum">
              {(file.size / (1024 * 1024)).toFixed(2)} MB
            </p>
          </div>
          <button
            type="button"
            aria-label="Faylni olib tashlash"
            title="Faylni olib tashlash"
            disabled={busy}
            onClick={reset}
            className="btn sm g ic max-sm:h-11 max-sm:w-11"
          >
            <X aria-hidden />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            if (!Array.from(e.dataTransfer.types).includes("Files")) return;
            e.preventDefault();
          }}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f && /\.zip$/i.test(f.name)) acceptFile(f);
          }}
          disabled={busy}
          className="flex w-full flex-col items-center justify-center gap-2 rounded-[12px] border border-dashed border-line2 bg-bg px-4 py-6 text-center transition-colors hover:border-ink3 hover:bg-s2 disabled:opacity-45"
        >
          <span className="flex size-10 items-center justify-center rounded-[10px] bg-s3 text-ink2">
            <Upload className="size-[18px]" aria-hidden />
          </span>
          <span className="text-[13.5px] font-medium text-ink">
            Arxivni tanlang yoki shu yerga tashlang
          </span>
          <span className="subtle mono text-[11.5px]">
            .zip · {MAX_IMPORT_MB} MB gacha
          </span>
        </button>
      )}

      {isPreviewing && uploadPct !== null && (
        <span
          className="bar"
          role="progressbar"
          aria-label="Yuklanmoqda"
          aria-valuenow={uploadPct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <i style={{ width: `${uploadPct}%` }} />
        </span>
      )}

      <button
        type="button"
        onClick={onPreview}
        disabled={!file || busy}
        className="btn w-full max-sm:h-11"
      >
        {isPreviewing ? (
          <>
            <span className="spin" aria-hidden />
            {uploadPct !== null
              ? `Yuklanmoqda… ${uploadPct}%`
              : checked
                ? `Tekshirilmoqda… ${checked.done} / ${checked.total}`
                : "Tekshirilmoqda…"}
          </>
        ) : (
          <>
            <FileCheck2 aria-hidden />
            Tekshirish
          </>
        )}
      </button>

      {error && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-[8px] border border-[color-mix(in_oklab,var(--g-err)_35%,transparent)] bg-err-soft px-3 py-2 text-[12.5px] leading-relaxed text-err"
        >
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {error}
        </p>
      )}

      {/* Validation result modal */}
      <Dialog
        open={!!preview}
        onOpenChange={(o) => {
          if (!o) setPreview(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <p className="cap">ZIP import · tekshiruv</p>
            <DialogTitle className="flex items-center gap-2">
              {isClean ? (
                <>
                  <CheckCircle2 className="size-4 text-ok" aria-hidden />
                  Arxiv tayyor
                </>
              ) : (
                <>
                  <AlertTriangle className="size-4 text-err" aria-hidden />
                  Arxivda xatolik bor
                </>
              )}
            </DialogTitle>
            <DialogDescription>
              {isClean
                ? `${preview?.parsedSummary.problemCount} ta masala validatsiyadan o'tdi va importga tayyor.`
                : "Quyidagi xatolarni tuzating va arxivni qaytadan yuklang — yoki xatolilarini o'tkazib yuboring."}
            </DialogDescription>
          </DialogHeader>

          {validation && (
            <ValidationDetails
              validation={validation}
              parsed={preview!.parsedSummary}
            />
          )}
          {validation && validation.bundleErrors.length === 0 && (
            <ImportModeToggle
              mode={mode}
              onChange={setMode}
              errorCount={validation.errorCount}
              okCount={okProblems.length}
              disabled={isImporting}
            />
          )}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setPreview(null)}
              disabled={isImporting}
            >
              Yopish
            </Button>
            {canImport && (
              <Button
                onClick={() => setConfirmOpen(true)}
                disabled={isImporting}
              >
                Importni boshlash
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm modal */}
      <Dialog
        open={confirmOpen}
        onOpenChange={(o) => {
          if (isImporting) return;
          setConfirmOpen(o);
          if (!o && run) {
            // A stopped run stays "qisman" in /admin/imports.
            setRun(null);
            setPreview(null);
            router.refresh();
          }
        }}
      >
        <DialogContent className="sm:max-w-sm">
          {run ? (
            <RunProgress run={run} busy={isImporting} onResume={onResume} />
          ) : (
          <>
          <DialogHeader>
            <DialogTitle>Importni tasdiqlang</DialogTitle>
            <DialogDescription>
              <span className="disp text-ink">
                {createCount} ta yangi masala
              </span>{" "}
              qo&apos;shiladi
              {updateCount > 0 && (
                <>
                  , <span className="disp text-ink">{updateCount} tasi</span> yangilanadi
                  (kodi saqlanadi)
                </>
              )}
              {skipCount > 0 && (
                <>
                  , <span className="disp text-ink">{skipCount} tasi</span> xato sababli
                  o&apos;tkaziladi
                </>
              )}
              . Davom etamizmi?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setConfirmOpen(false)}
              disabled={isImporting}
            >
              Bekor qilish
            </Button>
            <Button onClick={onExecute} disabled={isImporting}>
              {isImporting ? (
                <>
                  <span className="spin" aria-hidden />
                  Qo&apos;shilmoqda…
                </>
              ) : (
                "Ha, qo'shamiz"
              )}
            </Button>
          </DialogFooter>
          </>
          )}
        </DialogContent>
      </Dialog>

      {/* Success modal */}
      <Dialog
        open={!!success}
        onOpenChange={(o) => {
          if (!o) reset();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <p className="cap">ZIP import · natija</p>
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle2 className="size-4 text-ok" aria-hidden />
              {success?.createdCodes.length} ta masala qo&apos;shildi
              {!!success?.updatedCodes.length && `, ${success.updatedCodes.length} tasi yangilandi`}
            </DialogTitle>
            <DialogDescription>
              Yangi masala kodlari quyida. Ro&apos;yxatdan ko&apos;rib chiqishingiz mumkin.
            </DialogDescription>
          </DialogHeader>
          {success && <ImportResultLinks batchId={success.batchId} />}
          {success && success.errors.length > 0 && (
            <div
              role="status"
              className="rounded-[8px] border border-[color-mix(in_oklab,var(--g-warn)_35%,transparent)] bg-warn-soft px-3 py-2.5 text-warn"
            >
              <p className="flex items-center gap-2 text-[12.5px] font-medium">
                <span className="dot" aria-hidden />
                {success.skipped} ta masala
                o&apos;tkazib yuborildi
              </p>
              <ul className="mt-1.5 flex flex-col gap-0.5 pl-4 text-[12px] text-ink2">
                {success.errors.map((e, i) => (
                  <li key={i} className="list-disc">
                    {e}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {success && success.createdCodes.length > 0 && (
            <div className="max-h-48 overflow-auto rounded-[8px] border border-line bg-bg p-2.5">
              <div className="flex flex-wrap gap-1.5">
                {success.createdCodes.map((c) => (
                  <code key={c} className="chip mono text-acc-ink tnum">
                    {c}
                  </code>
                ))}
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={reset}>
              Yana yuklash
            </Button>
            <Button
              nativeButton={false}
              render={
                <Link href="/admin/problems" onClick={() => router.refresh()} />
              }
            >
              Masalalar ro&apos;yxati
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Live progress of a run: written / total, and the stop + resume state. */
function RunProgress({
  run,
  busy,
  onResume,
}: {
  run: RunState;
  busy: boolean;
  onResume: () => void;
}) {
  const pct = run.total ? Math.round((run.processed / run.total) * 100) : 0;
  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          {run.error ? (
            <>
              <AlertTriangle className="size-4 text-warn" aria-hidden />
              Import to&apos;xtadi
            </>
          ) : (
            <>
              <span className="spin" aria-hidden />
              Import davom etmoqda
            </>
          )}
        </DialogTitle>
        <DialogDescription>
          Masalalar 50 tadan bo&apos;laklab yoziladi. Sahifani yopmang.
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-2" aria-live="polite">
        <p className="mono text-[13px] text-ink tnum" data-testid="import-progress">
          {run.processed} / {run.total} ishlandi
        </p>
        <span
          className="bar"
          role="progressbar"
          aria-label="Import"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <i style={{ width: `${pct}%` }} />
        </span>
        <p className="subtle text-[12px] tnum">
          {run.created} yangi · {run.updated} yangilandi
          {run.skipped > 0 && ` · ${run.skipped} o'tkazildi`}
        </p>
        {run.error && (
          <p
            role="alert"
            className="rounded-[8px] border border-[color-mix(in_oklab,var(--g-err)_35%,transparent)] bg-err-soft px-3 py-2 text-[12.5px] leading-relaxed text-err"
          >
            {run.error}
          </p>
        )}
      </div>
      {run.error && (
        <DialogFooter>
          <Button
            variant="outline"
            nativeButton={false}
            render={<Link href="/admin/imports" />}
          >
            Importlar tarixi
          </Button>
          <Button onClick={onResume} disabled={busy}>
            {busy ? <span className="spin" aria-hidden /> : null}
            Davom ettirish
          </Button>
        </DialogFooter>
      )}
    </>
  );
}

function Step({
  n,
  label,
  state,
  progress,
}: {
  n: number;
  label: string;
  state: "todo" | "active" | "done";
  /** 0-100 while this step is running. */
  progress?: number;
}) {
  const fill =
    state === "done" ? 100 : progress !== undefined ? progress : 0;
  return (
    <li
      className="flex min-w-0 flex-col gap-1.5"
      aria-current={state === "active" ? "step" : undefined}
    >
      <span className="bar">
        {fill > 0 && (
          <i
            style={{ width: `${fill}%` }}
            className={state === "done" ? "bg-ok" : undefined}
          />
        )}
      </span>
      <span
        className={
          state === "done"
            ? "flex items-center gap-1 truncate text-ok"
            : state === "active"
              ? "truncate font-medium text-ink"
              : "subtle truncate"
        }
      >
        {state === "done" ? (
          <Check className="size-3 shrink-0" strokeWidth={2.5} aria-hidden />
        ) : (
          <span className="mono">{n} ·</span>
        )}{" "}
        {label}
      </span>
    </li>
  );
}

function ValidationDetails({
  validation,
  parsed,
}: {
  validation: NonNullable<PreviewSuccess["validation"]>;
  parsed: PreviewSuccess["parsedSummary"];
}) {
  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-3 overflow-hidden rounded-[10px] border border-line">
        <Metric label="Jami" value={parsed.problemCount} sub={`${parsed.imageCount} rasm`} />
        <Metric label="To'g'ri" value={validation.okCount} tone="ok" />
        <Metric
          label="Xato"
          value={validation.errorCount + validation.bundleErrors.length}
          tone={
            validation.errorCount + validation.bundleErrors.length > 0
              ? "err"
              : "neutral"
          }
        />
      </dl>

      {validation.bundleErrors.length > 0 && (
        <div className="overflow-hidden rounded-[10px] border border-[color-mix(in_oklab,var(--g-err)_35%,transparent)] text-[12.5px]">
          <p className="cap border-b border-line bg-err-soft px-3 py-2 text-err">
            Arxiv darajasidagi xatolar
          </p>
          <ul className="bg-bg">
            {validation.bundleErrors.map((e, i) => (
              <li
                key={`bundle-${i}-${e}`}
                className="flex gap-2.5 border-b border-line px-3 py-2 last:border-b-0"
              >
                <span className="mono shrink-0 text-err">!</span>
                <span className="text-ink">{e}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <ImportRowsTable
        rows={validation.problems.map((p) => ({
          key: `${p.index}-${p.sourcePath}`,
          label: `#${String(p.index).padStart(2, "0")}`,
          title: p.sourcePath,
          externalId: p.externalId,
          status: p.status,
          action: p.action,
          existingCode: p.existing?.code ?? null,
          errors: p.errors,
        }))}
      />
    </div>
  );
}

function Metric({
  label,
  value,
  sub,
  tone = "neutral",
}: {
  label: string;
  value: number;
  sub?: string;
  tone?: "neutral" | "ok" | "err";
}) {
  return (
    <div
      className={
        "flex flex-col gap-0.5 border-r border-line p-3 last:border-r-0 " +
        (tone === "err" ? "bg-err-soft" : "")
      }
    >
      <dt
        className={
          "order-2 text-[12px] " +
          (tone === "err" ? "text-err" : "subtle")
        }
      >
        {label}
        {sub && <span className="subtle"> · {sub}</span>}
      </dt>
      <dd
        className={
          "disp order-1 text-[24px] leading-7 tnum " +
          (tone === "ok" ? "text-ok" : tone === "err" ? "text-err" : "text-ink")
        }
      >
        {value}
      </dd>
    </div>
  );
}
