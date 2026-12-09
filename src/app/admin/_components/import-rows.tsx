"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

/** One row of an import preview, whatever the importer. */
export interface ImportPreviewRow {
  key: string;
  /** Row label: "#3" for ZIP problems, "12" for an Excel row. */
  label: string;
  /** What the row is: a path, a name or a question preview. */
  title: string;
  externalId?: string | null;
  status: "ok" | "error";
  action: "create" | "update";
  /** Code of the row an "update" rewrites. */
  existingCode?: string | null;
  errors: string[];
}

/**
 * Preview table shared by the ZIP / XLSX importers: every row with its
 * fate — «yangi» (created), «yangilanadi» (an existing row is rewritten,
 * its code kept) or the errors that stop it. "Faqat xatolar" narrows the
 * list on big files.
 */
export function ImportRowsTable({ rows }: { rows: ImportPreviewRow[] }) {
  const errors = rows.filter((r) => r.status === "error").length;
  const [onlyErrors, setOnlyErrors] = useState(false);
  const shown = onlyErrors ? rows.filter((r) => r.status === "error") : rows;
  if (rows.length === 0) return null;
  return (
    <div className="flex flex-col gap-1.5">
      {errors > 0 && errors < rows.length && (
        <label className="flex items-center gap-2 self-end text-[12px] text-ink2">
          <input
            type="checkbox"
            checked={onlyErrors}
            onChange={(e) => setOnlyErrors(e.target.checked)}
          />
          Faqat xatolar
        </label>
      )}
      <div className="max-h-72 overflow-auto overscroll-contain rounded-lg border border-line">
        <table className="tbl text-[12.5px]">
          <thead>
            <tr>
              <th className="w-14">#</th>
              <th>Qator</th>
              <th className="w-32">Holat</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.key} className={cn(r.status === "error" && "bg-err-soft hover:bg-err-soft!")}>
                <td className="mono align-top text-ink3 tnum">{r.label}</td>
                <td className="min-w-0 align-top">
                  <p className="truncate text-ink2">{r.title || "—"}</p>
                  {r.externalId && (
                    <p className="mono truncate text-[11px] text-ink3">external_id: {r.externalId}</p>
                  )}
                  {r.errors.length > 0 && (
                    <ul className="mt-0.5 text-[12px] text-err">
                      {r.errors.map((e, i) => (
                        <li key={`${i}-${e}`}>{e}</li>
                      ))}
                    </ul>
                  )}
                </td>
                <td className="align-top">
                  {r.status === "error" ? (
                    <span className="chip e">xato</span>
                  ) : r.action === "update" ? (
                    <span className="chip a" title={r.existingCode ?? undefined}>
                      yangilanadi
                      {r.existingCode && <span className="mono"> {r.existingCode}</span>}
                    </span>
                  ) : (
                    <span className="chip ok">yangi</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export type ImportMode = "all" | "skip";

/**
 * «Hammasi yoki hech narsa» (default) vs «xatolarni o'tkazib yuborish».
 * Only offered when the file has both good and bad rows.
 */
export function ImportModeToggle({
  mode,
  onChange,
  errorCount,
  okCount,
  disabled,
}: {
  mode: ImportMode;
  onChange: (m: ImportMode) => void;
  errorCount: number;
  okCount: number;
  disabled?: boolean;
}) {
  if (errorCount === 0 || okCount === 0) return null;
  const opt = (value: ImportMode, label: string, hint: string) => (
    <label
      className={cn(
        "flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-[12.5px]",
        mode === value ? "border-acc bg-acc-soft" : "border-line"
      )}
    >
      <input
        type="radio"
        name="import-mode"
        className="mt-0.5"
        checked={mode === value}
        disabled={disabled}
        onChange={() => onChange(value)}
      />
      <span>
        <span className="font-medium text-ink">{label}</span>
        <span className="block text-ink3">{hint}</span>
      </span>
    </label>
  );
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="cap mb-1">Import rejimi</legend>
      {opt("all", "Hammasi yoki hech narsa", "Xato bor ekan, hech narsa yozilmaydi.")}
      {opt(
        "skip",
        "Xatolarni o'tkazib yuborish",
        `${okCount} ta to'g'ri qator yoziladi, ${errorCount} tasi o'tkaziladi (CSV hisobotda).`
      )}
    </fieldset>
  );
}

/** CSV report + import history links shown after a run. */
export function ImportResultLinks({ batchId }: { batchId: string }) {
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px]">
      <a className="text-acc-ink underline" href={`/api/import-batches/${batchId}/report`} download>
        CSV hisobotni yuklab olish
      </a>
      <a className="text-acc-ink underline" href="/admin/imports">
        Importlar tarixi (bekor qilish)
      </a>
    </p>
  );
}
