"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { courseImportApi, importApi, resumeImport, type RunState } from "../_components/import-api";

/**
 * Continue a stopped ZIP import (chunked) from the row it stopped
 * at, reading the ZIP staged at upload time (kept ~1 day).
 */
export function ResumeImportButton({ batchId, kind }: { batchId: string; kind: "problems" | "courses" }) {
  const router = useRouter();
  const [run, setRun] = useState<RunState | null>(null);
  const [busy, start] = useTransition();

  return (
    <span className="flex items-center gap-2">
      {run && (
        <span
          className={`mono text-[11.5px] tnum ${run.error ? "text-err" : "text-ink2"}`}
          aria-live="polite"
          data-testid="resume-progress"
        >
          {run.error ?? `${run.processed} / ${run.total}`}
        </span>
      )}
      <button
        type="button"
        className="btn sm"
        disabled={busy}
        onClick={() =>
          start(async () => {
            const res = await (kind === "courses"
              ? resumeImport(courseImportApi, batchId, setRun)
              : resumeImport(importApi, batchId, setRun));
            if (res.done) setRun(null);
            router.refresh();
          })
        }
      >
        {busy ? <span className="spin" aria-hidden /> : null}
        Davom ettirish
      </button>
    </span>
  );
}
