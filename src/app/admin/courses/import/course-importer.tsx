"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Copy, FileCheck2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { toast } from "@/components/toast";
import type { CourseFinishResult, CoursePreviewSuccess, ImportMode, UnitView } from "@/lib/courses/import/api-types";
import { cn } from "@/lib/utils";
import {
  courseImportApi,
  failureMessage,
  resumeImport,
  runImport,
  type RunOutcome,
  type RunState,
} from "../../_components/import-api";
import { MAX_IMPORT_MB, Metric, RunProgress, Step, uploadToR2 } from "../../_components/import-parts";
import { ImportModeToggle, ImportResultLinks } from "../../_components/import-rows";

type Summary = Extract<CourseFinishResult, { success: true }>;

const mergePreview = (acc: CoursePreviewSuccess, part: CoursePreviewSuccess): CoursePreviewSuccess => ({
  ...part,
  units: [...acc.units, ...part.units],
  missingRefs: [...new Set([...acc.missingRefs, ...part.missingRefs])],
});

/** Pick a ZIP → preview on the page → write it file by file. */
export function CourseImporter() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  /** The ZIP waiting in R2 and what the check said about it. */
  const [checked, setChecked] = useState<{ storageKey: string; preview: CoursePreviewSuccess } | null>(null);
  const [progress, setProgress] = useState<{ label: string; pct: number } | null>(null);
  const [mode, setMode] = useState<ImportMode>("all");
  const [run, setRun] = useState<RunState | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, startCheck] = useTransition();
  const [importing, startImport] = useTransition();
  const busy = checking || importing;

  function pick(f: File | null) {
    setFile(f);
    setChecked(null);
    setSummary(null);
    setError(null);
    setRun(null);
    setMode("all");
    if (!f && inputRef.current) inputRef.current.value = "";
  }

  function check() {
    if (!file) return;
    if (file.size > MAX_IMPORT_MB * 1024 * 1024) {
      setError(`Arxiv juda katta (ko'pi bilan ${MAX_IMPORT_MB} MB).`);
      return;
    }
    pick(file);
    startCheck(async () => {
      try {
        const url = await courseImportApi.uploadUrl();
        if ("error" in url) return setError(url.error);
        const uploading = (pct: number) => setProgress({ label: `Yuklanmoqda… ${pct}%`, pct });
        uploading(0);
        try {
          await uploadToR2(url.uploadUrl, file, url.contentType, uploading);
        } catch (e) {
          return setError(e instanceof Error ? e.message : "Yuklab bo'lmadi");
        }
        setProgress({ label: "Tekshirilmoqda…", pct: 0 });
        let merged: CoursePreviewSuccess | null = null;
        for (let from: number | null = 0; from !== null; ) {
          const res = await courseImportApi.preview(url.storageKey, from);
          if ("error" in res) return setError(res.error);
          merged = merged ? mergePreview(merged, res) : res;
          from = res.next;
          const done = from ?? res.total;
          setProgress({
            label: `Tekshirilmoqda… ${done} / ${res.total}`,
            pct: res.total ? Math.round((100 * done) / res.total) : 100,
          });
        }
        setChecked({ storageKey: url.storageKey, preview: merged! });
      } catch (e) {
        setError(`${failureMessage(e)}. Birozdan keyin qaytadan urinib ko'ring.`);
      } finally {
        setProgress(null);
      }
    });
  }

  function settle(res: RunOutcome<CourseFinishResult>) {
    if (!res.done) return;
    setRun(null);
    setChecked(null);
    setSummary(res.summary);
    router.refresh();
  }

  function execute() {
    if (!checked) return;
    const { storageKey, preview } = checked;
    setError(null);
    startImport(async () => {
      try {
        const st = await courseImportApi.start(storageKey, {
          mode,
          filename: file?.name,
          bundleSha: preview.bundleSha,
        });
        if ("error" in st) return setError(st.error);
        settle(
          await runImport(
            courseImportApi,
            { batchId: st.batchId, processed: 0, total: st.total, created: 0, updated: 0, skipped: 0, error: null },
            setRun
          )
        );
      } catch (e) {
        setError(`${failureMessage(e)}. Qaytadan urinib ko'ring.`);
      }
    });
  }

  function resume() {
    if (!run) return;
    const { batchId } = run;
    startImport(async () =>
      settle(
        await resumeImport(courseImportApi, batchId, (s) =>
          setRun((cur) => (s.total || !cur ? s : { ...cur, error: s.error }))
        )
      )
    );
  }

  const preview = checked?.preview ?? null;
  const bad = preview?.units.filter((u) => u.status === "error").length ?? 0;
  const good = (preview?.units.length ?? 0) - bad;
  const clean = !!preview && bad === 0 && preview.bundleErrors.length === 0;
  const canImport = !!preview && good > 0 && preview.bundleErrors.length === 0 && (clean || mode === "skip");

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <div className="card flex flex-col gap-4 p-4 sm:p-5">
        <ol aria-label="Import bosqichlari" className="grid grid-cols-3 gap-1.5 text-[12px]">
          <Step n={1} label="Tanlash" state={file ? "done" : "active"} />
          <Step
            n={2}
            label="Tekshirish"
            state={preview || summary ? "done" : file ? "active" : "todo"}
            progress={progress?.pct}
          />
          <Step n={3} label="Import" state={summary ? "done" : preview ? "active" : "todo"} />
        </ol>
        <input
          ref={inputRef}
          id="course-zip"
          type="file"
          accept=".zip,application/zip"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          disabled={busy}
          onChange={(e) => pick(e.target.files?.[0] ?? null)}
        />
        {file ? (
          <div className="flex items-center gap-3 rounded-[10px] border border-line bg-bg p-3">
            <span className="chip a mono shrink-0">.zip</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13.5px] font-medium text-ink">{file.name}</p>
              <p className="subtle mono text-[11.5px] tnum">{(file.size / (1024 * 1024)).toFixed(2)} MB</p>
            </div>
            <button
              type="button"
              aria-label="Faylni olib tashlash"
              disabled={busy}
              onClick={() => pick(null)}
              className="btn sm g ic max-sm:h-11 max-sm:w-11"
            >
              <X aria-hidden />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f && /\.zip$/i.test(f.name)) pick(f);
            }}
            className="flex w-full flex-col items-center justify-center gap-2 rounded-[12px] border border-dashed border-line2 bg-bg px-4 py-6 text-center transition-colors hover:border-ink3 hover:bg-s2"
          >
            <span className="flex size-10 items-center justify-center rounded-[10px] bg-s3 text-ink2">
              <Upload className="size-[18px]" aria-hidden />
            </span>
            <span className="text-[13.5px] font-medium text-ink">Arxivni tanlang yoki shu yerga tashlang</span>
            <span className="subtle mono text-[11.5px]">.zip · {MAX_IMPORT_MB} MB gacha · 200 kichik kursgacha</span>
          </button>
        )}
        {!preview && !summary && (
          <button type="button" onClick={check} disabled={!file || busy} className="btn w-full max-sm:h-11">
            {checking ? <span className="spin" aria-hidden /> : <FileCheck2 aria-hidden />}
            {checking ? (progress?.label ?? "Tekshirilmoqda…") : "Tekshirish"}
          </button>
        )}
        {error && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-[8px] border border-[color-mix(in_oklab,var(--g-err)_35%,transparent)] bg-err-soft px-3 py-2 text-[12.5px] leading-relaxed text-err"
          >
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {error}
          </p>
        )}
      </div>

      {preview && (
        <section className="card rise flex flex-col gap-4 p-4 sm:p-5" aria-label="Ko'rik">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold text-ink">
            {clean ? (
              <CheckCircle2 className="size-4 text-ok" aria-hidden />
            ) : (
              <AlertTriangle className="size-4 text-err" aria-hidden />
            )}
            {clean ? "Arxiv tayyor" : "Arxivda xatolik bor"}
          </h2>
          <Report preview={preview} bad={bad} />
          {preview.bundleErrors.length === 0 && (
            <ImportModeToggle mode={mode} onChange={setMode} errorCount={bad} okCount={good} disabled={importing} />
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" className="max-sm:h-11 max-sm:flex-1" disabled={importing} onClick={() => pick(null)}>
              Boshqa fayl
            </Button>
            <Button className="max-sm:h-11 max-sm:flex-1" disabled={!canImport || importing} onClick={execute}>
              {importing && <span className="spin" aria-hidden />}
              Importni boshlash
            </Button>
          </div>
        </section>
      )}

      {summary && (
        <section className="card rise flex flex-col gap-3 p-4 sm:p-5" aria-label="Natija" role="status">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold text-ink">
            <CheckCircle2 className="size-4 text-ok" aria-hidden />
            Import tugadi
          </h2>
          <p className="text-[13.5px] text-ink2">
            {summary.created} ta fayl yangi, {summary.updated} tasi yangilandi
            {summary.skipped > 0 && `, ${summary.skipped} tasi o'tkazib yuborildi`}. Yangi kurslar qoralama holatida:
            narxini qo&apos;yib, o&apos;zingiz nashr etasiz.
          </p>
          {summary.errors.length > 0 && (
            <ul className="flex flex-col gap-0.5 rounded-[8px] bg-warn-soft px-3 py-2 text-[12.5px] text-ink2">
              {summary.errors.map((e, i) => (
                <li key={i} className="break-words">
                  {e}
                </li>
              ))}
            </ul>
          )}
          <ImportResultLinks batchId={summary.batchId} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" className="max-sm:h-11 max-sm:flex-1" onClick={() => pick(null)}>
              Yana yuklash
            </Button>
            <Button
              className="max-sm:h-11 max-sm:flex-1"
              nativeButton={false}
              render={<Link href="/admin/courses" />}
            >
              Kurslar ro&apos;yxati
            </Button>
          </div>
        </section>
      )}

      <Dialog
        open={!!run}
        onOpenChange={(o) => {
          // A stopped run stays "qisman" in /admin/imports.
          if (!o && !importing) pick(null);
        }}
      >
        <DialogContent className="sm:max-w-sm">
          {run && <RunProgress run={run} hint="Har so'rovda bitta fayl yoziladi." busy={importing} onResume={resume} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Report({ preview, bad }: { preview: CoursePreviewSuccess; bad: number }) {
  const { units, bundleErrors, bundleWarnings, missingRefs } = preview;
  const chapters = units.filter((u) => u.kind === "chapter");
  const sum = (f: (u: UnitView) => number) => chapters.reduce((n, u) => n + f(u), 0);
  const rewritten = units.some((u) => u.status === "ok" && u.action === "update" && !u.unchanged);
  const [onlyErrors, setOnlyErrors] = useState(false);
  const shown = onlyErrors ? units.filter((u) => u.status === "error") : units;
  const refs = missingRefs.join("\n");
  const hide = sum((u) => u.hide);
  const remove = sum((u) => u.remove);
  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-3 overflow-hidden rounded-[10px] border border-line">
        <Metric label="kichik kurs" value={chapters.length} />
        <Metric label="qadam" value={sum((u) => u.steps)} />
        <Metric label="xato fayl" value={bad + bundleErrors.length} tone={bad + bundleErrors.length ? "err" : "neutral"} />
      </dl>

      {bundleErrors.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-[10px] border border-[color-mix(in_oklab,var(--g-err)_35%,transparent)] bg-err-soft px-3 py-2 text-[12.5px] text-err">
          {bundleErrors.map((e, i) => (
            <li key={i} className="break-words">
              {e}
            </li>
          ))}
        </ul>
      )}
      {(rewritten || hide > 0 || remove > 0 || bundleWarnings.length > 0) && (
        <ul className="flex list-disc flex-col gap-1 rounded-[10px] bg-warn-soft py-2 pr-3 pl-7 text-[12.5px] text-ink2">
          {rewritten && (
            <li>
              Panelda qo&apos;lda o&apos;zgartirilgan nom va matnlar fayldagisi bilan almashadi. Narx, holat va
              sozlamalar o&apos;zgarmaydi.
            </li>
          )}
          {hide > 0 && <li>{hide} ta qadam yashiriladi: fayldan olib tashlangan, lekin o&apos;quvchilar bajargan.</li>}
          {remove > 0 && <li>{remove} ta qadam o&apos;chiriladi: faylda yo&apos;q, o&apos;quvchilar ham ochmagan.</li>}
          {bundleWarnings.map((w, i) => (
            <li key={i} className="break-words">
              {w}
            </li>
          ))}
        </ul>
      )}
      {missingRefs.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="missing-refs" className="text-[13px] font-medium text-ink">
              Bankda topilmagan ref: {missingRefs.length} ta
            </label>
            <button
              type="button"
              className="btn sm max-sm:h-11"
              onClick={() =>
                navigator.clipboard
                  .writeText(refs)
                  .then(() => toast("Nusxa olindi"))
                  .catch(() => (document.getElementById("missing-refs") as HTMLTextAreaElement | null)?.select())
              }
            >
              <Copy aria-hidden />
              Nusxa olish
            </button>
          </div>
          <textarea
            id="missing-refs"
            readOnly
            rows={Math.min(6, missingRefs.length)}
            value={refs}
            className="inp mono h-auto py-2 text-[12px]"
          />
        </div>
      )}

      {bad > 0 && bad < units.length && (
        <label className="flex items-center gap-2 self-end text-[12.5px] text-ink2 max-sm:min-h-11">
          <input type="checkbox" checked={onlyErrors} onChange={(e) => setOnlyErrors(e.target.checked)} />
          Faqat xatolar
        </label>
      )}
      <ul className="overflow-hidden rounded-[10px] border border-line">
        {shown.map((u) => (
          <UnitRow key={u.path} u={u} />
        ))}
      </ul>
    </div>
  );
}

function UnitRow({ u }: { u: UnitView }) {
  const details = [
    u.kind === "chapter" && u.status === "ok" && `${u.stages} mavzu · ${u.steps} qadam`,
    u.hide > 0 && `${u.hide} qadam yashiriladi`,
    u.remove > 0 && `${u.remove} qadam o'chiriladi`,
  ].filter(Boolean);
  return (
    <li
      className={cn(
        "flex flex-wrap items-start gap-x-3 gap-y-1 border-b border-line px-3 py-2.5 last:border-b-0",
        u.status === "error" && "bg-err-soft",
        u.kind === "course" && u.status === "ok" && "bg-s2"
      )}
    >
      <div className="min-w-0 flex-1">
        <p className={cn("text-[13.5px] break-words text-ink", u.kind !== "chapter" && "font-semibold")}>
          {u.id && <span className="mono mr-2 text-[12px] text-ink3">{u.id}</span>}
          {u.title || u.path}
        </p>
        {details.length > 0 && <p className="text-[12px] text-ink3 tnum">{details.join(" · ")}</p>}
        {u.errors.length > 0 && (
          <div className="mt-1 text-[12.5px] text-err">
            <p className="mono text-[11.5px] break-all">{u.path}</p>
            <ul className="flex flex-col gap-0.5">
              {u.errors.map((e, i) => (
                <li key={i} className="break-words">
                  {e}
                </li>
              ))}
            </ul>
          </div>
        )}
        {u.warnings.map((w, i) => (
          <p key={i} className="mt-0.5 text-[12px] break-words text-warn">
            {w}
          </p>
        ))}
      </div>
      {u.status === "error" ? (
        <span className="chip e shrink-0">xato</span>
      ) : u.unchanged ? (
        <span className="chip shrink-0">o&apos;zgarishsiz</span>
      ) : u.action === "update" ? (
        <span className="chip a shrink-0">yangilanadi</span>
      ) : (
        <span className="chip ok shrink-0">yangi</span>
      )}
    </li>
  );
}
