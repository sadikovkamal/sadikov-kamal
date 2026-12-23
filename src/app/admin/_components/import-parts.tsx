"use client";

// Pieces shared by the ZIP importers (problems, courses).
import Link from "next/link";
import { AlertTriangle, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { RunState } from "./import-api";

/** Mirror of the server-side import cap (`BUNDLE_LIMITS.maxBytes`). */
export const MAX_IMPORT_MB = 25;

/**
 * PUT a file straight to R2 via a presigned URL, reporting upload
 * progress. Uses XMLHttpRequest because `fetch` can't observe upload
 * progress. The `Content-Type` must match what the URL was signed with,
 * or R2 rejects the signature.
 */
export function uploadToR2(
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

/** Live progress of a run: written / total, and the stop + resume state. */
export function RunProgress({
  run,
  hint,
  busy,
  onResume,
}: {
  run: RunState;
  /** What is written per request. */
  hint: string;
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
          {hint} Sahifani yopmang.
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

export function Step({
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

export function Metric({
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
