"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileSpreadsheet, Loader2, Upload } from "lucide-react";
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
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function reset() {
    setFile(null);
    setReport(null);
    setCreated(null);
    setError(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  function run(kind: "preview" | "execute") {
    if (!file) return;
    setError(null);
    start(async () => {
      const fd = new FormData();
      fd.append("file", file);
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
          router.refresh();
        }
      }
    });
  }

  const clean = !!report && !report.bundleErrors.length && !report.errorCount && report.okCount > 0;

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <FileSpreadsheet data-icon="inline-start" />
        XLSX import
      </Button>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          if (pending) return;
          if (!o) reset();
          setOpen(o);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Testlarni XLSX dan import qilish</DialogTitle>
            <DialogDescription>
              Har bir qator — bitta savol. Ustunlar: <code>turi</code> (yopiq/ochiq), <code>savol</code>,{" "}
              <code>a</code>…<code>h</code>, <code>javob</code> (yopiqda harf, ochiqda <code>;</code> bilan ajratilgan
              javoblar), <code>rejim</code> (matn/son), <code>xatolik</code>, <code>izoh</code>, <code>mavzular</code>,{" "}
              <code>yosh</code>. Biror qatorda xato bo&apos;lsa, hech narsa qo&apos;shilmaydi.
            </DialogDescription>
          </DialogHeader>

          {created ? (
            <div className="space-y-2 text-sm">
              <p className="flex items-center gap-2 font-medium">
                <CheckCircle2 className="size-4 text-emerald-600" aria-hidden />
                {created.length} ta test qo&apos;shildi
              </p>
              <p className="text-xs text-muted-foreground font-mono break-words">{created.join(", ")}</p>
            </div>
          ) : (
            <div className="space-y-3">
              <a
                href="/api/tests-import-template"
                className="text-xs text-primary hover:underline inline-flex items-center gap-1"
              >
                <FileSpreadsheet className="size-3.5" aria-hidden />
                Namuna XLSX yuklab olish
              </a>
              <input
                ref={inputRef}
                type="file"
        aria-label="XLSX fayl"
        tabIndex={-1}
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="sr-only"
                disabled={pending}
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setReport(null);
                  setError(null);
                }}
              />
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                disabled={pending}
                className="w-full flex flex-col items-center gap-1.5 rounded-lg ring-1 ring-dashed ring-foreground/15 bg-card/40 hover:bg-card px-4 py-5 text-center disabled:opacity-50"
              >
                <Upload className="size-4 text-muted-foreground" aria-hidden />
                <span className="text-sm font-medium">{file ? file.name : "Faylni tanlang"}</span>
                <span className="text-xs text-muted-foreground">.xlsx</span>
              </button>

              {report && (
                <div className="space-y-2 text-xs">
                  <p>
                    Jami {report.rows.length} ta qator · <span className="text-emerald-700">{report.okCount} to&apos;g&apos;ri</span>
                    {report.errorCount > 0 && <span className="text-destructive"> · {report.errorCount} xato</span>}
                  </p>
                  {report.bundleErrors.map((e) => (
                    <p key={e} className="text-destructive">
                      {e}
                    </p>
                  ))}
                  <div className="max-h-64 space-y-1.5 overflow-auto">
                    {report.rows
                      .filter((r) => r.status === "error")
                      .map((r) => (
                        <div key={r.excelRow} className="rounded-md ring-1 ring-destructive/30 bg-destructive/5 p-2">
                          <p className="font-mono text-[10px] text-muted-foreground">
                            qator {r.excelRow}
                            {r.preview ? ` — ${r.preview}` : ""}
                          </p>
                          <ul className="mt-1 text-destructive/90">
                            {r.errors.map((e, i) => (
                              <li key={i}>• {e}</li>
                            ))}
                          </ul>
                        </div>
                      ))}
                  </div>
                </div>
              )}
              {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
            </div>
          )}

          <DialogFooter>
            {created ? (
              <Button variant="outline" onClick={reset}>
                Yana yuklash
              </Button>
            ) : clean ? (
              <Button onClick={() => run("execute")} disabled={pending}>
                {pending && <Loader2 data-icon="inline-start" className="animate-spin" />}
                {report!.okCount} ta testni qo&apos;shish
              </Button>
            ) : (
              <Button onClick={() => run("preview")} disabled={!file || pending}>
                {pending && <Loader2 data-icon="inline-start" className="animate-spin" />}
                Tekshirish
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
