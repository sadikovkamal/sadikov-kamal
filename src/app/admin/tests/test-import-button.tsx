"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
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
} from "../_components/import-rows";
import {
  previewTestsImportAction,
  executeTestsImportAction,
  type TestsPreviewResult,
} from "./_import-actions";

type Report = Extract<TestsPreviewResult, { success: true }>["report"];

/** "XLSX import" button + dialog: pick → check → import (roadmap 3.2.5). */
export function TestImportButton() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [created, setCreated] = useState<string[] | null>(null);
  const [updated, setUpdated] = useState<string[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [mode, setMode] = useState<ImportMode>("all");
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [pending, start] = useTransition();

  function reset() {
    setFile(null);
    setReport(null);
    setCreated(null);
    setError(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  function pick(f: File | null) {
    setFile(f);
    setMode("all");
    setReport(null);
    setError(null);
  }

  function run(kind: "preview" | "execute") {
    if (!file) return;
    setError(null);
    // The upload goes through a 4 MB server action (see tests-xlsx.ts).
    if (file.size > 3.5 * 1024 * 1024) {
      setError("Fayl juda katta (maksimum 3.5 MB)");
      return;
    }
    start(async () => {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("mode", mode);
      if (kind === "preview") {
        const res = await previewTestsImportAction(fd);
        if ("error" in res) setError(res.error);
        else setReport(res.report);
      } else {
        const res = await executeTestsImportAction(fd);
        if ("error" in res) setError(res.error);
        else {
          setReport(null);
          setCreated(res.createdCodes);
          setUpdated(res.updatedCodes);
          setSkipped(res.skippedCount);
          setBatchId(res.batchId);
          router.refresh();
        }
      }
    });
  }

  const clean =
    !!report &&
    !report.bundleErrors.length &&
    report.okCount > 0 &&
    (!report.errorCount || mode === "skip");
  const step = created ? 3 : report ? 2 : 1;

  return (
    <>
      <button type="button" className="btn sm max-sm:h-11 max-sm:flex-1" onClick={() => setOpen(true)}>
        <FileSpreadsheet aria-hidden />
        XLSX import
      </button>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          if (pending) return;
          if (!o) reset();
          setOpen(o);
        }}
      >
        <DialogContent className="sm:max-w-lg" aria-busy={pending}>
          <DialogHeader>
            <div className="flex items-baseline justify-between gap-3 pr-8">
              <DialogTitle className="pr-0">
                {step === 3 ? "Tayyor" : step === 2 ? "Tekshiruv" : "Testlarni XLSX dan import qilish"}
              </DialogTitle>
              <span className="mono shrink-0 text-[12px] text-ink3">{step}/3</span>
            </div>
            {step === 2 && file && (
              <p className="mono truncate text-[12px] text-ink3">
                {file.name} · {report!.rows.length} qator
              </p>
            )}
            <ImportSteps step={step} done={step === 3} />
            {step === 1 && (
              <DialogDescription>
                Har bir qator — bitta savol. Ustunlar: <Col>turi</Col> (yopiq/ochiq), <Col>savol</Col>,{" "}
                <Col>a</Col>…<Col>h</Col>, <Col>javob</Col> (yopiqda harf, ochiqda <Col>;</Col> bilan
                ajratilgan javoblar), <Col>rejim</Col> (matn/son), <Col>xatolik</Col>, <Col>izoh</Col>,{" "}
                <Col>mavzular</Col>, <Col>yosh</Col> (kod yoki slug), <Col>daraja</Col> (0–5),{" "}
                <Col>external_id</Col> (bazada bor bo&apos;lsa, o&apos;sha test yangilanadi),{" "}
                <Col>manba</Col> (kod yoki slug), <Col>asl_matn</Col>, <Col>asl_til</Col>,{" "}
                <Col>rasm</Col> (fayl nomi). Rasmli testlar uchun <Col>tests.xlsx</Col> va{" "}
                <Col>images/</Col> papkasini bitta .zip qilib yuklang. Odatda
                biror qatorda xato bo&apos;lsa, hech narsa qo&apos;shilmaydi; tekshiruvdan keyin
                xatolilarini o&apos;tkazib yuborishni tanlash mumkin. Maksimum 500 qator.
              </DialogDescription>
            )}
          </DialogHeader>

          {created ? (
            <div className="flex flex-col items-center gap-2 py-4 text-center">
              <SuccessMark />
              <p className="disp mt-2 text-[22px] text-ink">
                {created.length} ta test qo&apos;shildi
                {updated.length > 0 && `, ${updated.length} ta yangilandi`}
              </p>
              {skipped > 0 && (
                <p className="text-[13px] text-warn">{skipped} ta qator o&apos;tkazib yuborildi</p>
              )}
              <p className="mono max-h-28 overflow-auto text-[12px] break-words text-ink3">
                {[...created, ...updated].join(", ")}
              </p>
              {batchId && <ImportResultLinks batchId={batchId} />}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <input
                ref={inputRef}
                type="file"
                accept=".xlsx,.zip,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/zip"
                className="sr-only"
                tabIndex={-1}
                aria-hidden
                disabled={pending}
                onChange={(e) => pick(e.target.files?.[0] ?? null)}
              />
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
                  if (f && /\.(xlsx|zip)$/i.test(f.name)) pick(f);
                }}
                disabled={pending}
                className={cn(
                  "flex w-full flex-col items-center gap-2 rounded-[12px] border-[1.5px] border-dashed px-4 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc-ink disabled:opacity-50",
                  report ? "py-3" : "py-7",
                  dragOver || file
                    ? "border-acc bg-acc-soft"
                    : "border-line2 bg-bg hover:border-ink3 hover:bg-s2"
                )}
              >
                {!report && (
                  <span
                    className={cn(
                      "flex size-11 items-center justify-center rounded-[10px] border border-line2 bg-s1 text-acc-ink",
                      dragOver && "float"
                    )}
                    aria-hidden
                  >
                    <Upload className="size-5" />
                  </span>
                )}
                <span className="text-[14px] font-semibold text-ink">
                  {file ? file.name : "Faylni shu yerga tashlang"}
                </span>
                <span className="text-[12.5px] text-ink3">
                  {file ? (
                    <>
                      boshqasini <span className="acc">tanlash</span>
                    </>
                  ) : (
                    <>
                      yoki <span className="acc">tanlang</span> · .xlsx yoki .zip
                    </>
                  )}
                </span>
              </button>
              {!report && (
                <a
                  href="/api/tests-import-template"
                  className="inline-flex items-center gap-1.5 self-start text-[12.5px] text-acc-ink hover:underline"
                >
                  <Download className="size-3.5" aria-hidden />
                  Namuna XLSX yuklab olish
                </a>
              )}

              {report && (
                <div className="flex flex-col gap-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    <span className="chip">
                      Jami <span className="mono">{report.rows.length}</span>
                    </span>
                    <span className="chip ok">
                      <span className="dot" aria-hidden />
                      {report.okCount} to&apos;g&apos;ri
                    </span>
                    {report.rows.some((r) => r.status === "ok" && r.action === "update") && (
                      <span className="chip a">
                        {report.rows.filter((r) => r.status === "ok" && r.action === "create").length} yangi ·{" "}
                        {report.rows.filter((r) => r.status === "ok" && r.action === "update").length} yangilanadi
                      </span>
                    )}
                    {report.errorCount > 0 && (
                      <span className="chip e">
                        <span className="dot" aria-hidden />
                        {report.errorCount} xato
                      </span>
                    )}
                  </div>
                  {report.bundleErrors.map((e) => (
                    <p
                      key={e}
                      role="alert"
                      className="rounded-lg border border-err/30 bg-err-soft px-3 py-2 text-[13px] text-err"
                    >
                      {e}
                    </p>
                  ))}
                  <ImportRowsTable
                    rows={report.rows.map((r) => ({
                      key: String(r.excelRow),
                      label: String(r.excelRow),
                      title: r.preview,
                      externalId: r.externalId,
                      status: r.status,
                      action: r.action,
                      existingCode: r.existing?.code ?? null,
                      errors: r.errors,
                    }))}
                  />
                  {!report.bundleErrors.length && (
                    <ImportModeToggle
                      mode={mode}
                      onChange={setMode}
                      errorCount={report.errorCount}
                      okCount={report.okCount}
                      disabled={pending}
                    />
                  )}
                </div>
              )}
              {error && (
                <p role="alert" className="text-[13px] text-err">
                  {error}
                </p>
              )}
            </div>
          )}

          <DialogFooter>
            {created ? (
              <>
                <Button variant="outline" onClick={reset}>
                  Yana import
                </Button>
                <Button
                  onClick={() => {
                    reset();
                    setOpen(false);
                  }}
                >
                  Ro&apos;yxatni ko&apos;rish
                </Button>
              </>
            ) : clean ? (
              <>
                <Button variant="ghost" className="sm:mr-auto" onClick={() => setReport(null)} disabled={pending}>
                  Orqaga
                </Button>
                <Button onClick={() => run("execute")} disabled={pending} className="min-w-40">
                  {pending && <span className="spin border-white/35 border-t-white" aria-hidden />}
                  {pending ? "Qo'shilmoqda" : `${report!.okCount} ta testni qo'shish`}
                </Button>
              </>
            ) : (
              <Button onClick={() => run("preview")} disabled={!file || pending} className="min-w-32">
                {pending && <span className="spin border-white/35 border-t-white" aria-hidden />}
                {pending ? "Tekshirilmoqda" : report ? "Qayta tekshirish" : "Tekshirish"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Col({ children }: { children: React.ReactNode }) {
  return <code className="mono rounded bg-s3 px-1 text-[12px] text-ink">{children}</code>;
}

/** 3-segment progress: Fayl → Tekshiruv → Natija. */
function ImportSteps({ step, done }: { step: number; done: boolean }) {
  return (
    <div className="flex gap-1" role="img" aria-label={`${step}-bosqich, jami 3`}>
      {[1, 2, 3].map((s) => (
        <span key={s} className="bar flex-1">
          {s <= step && <i className={cn(done && "bg-ok")} />}
        </span>
      ))}
    </div>
  );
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
