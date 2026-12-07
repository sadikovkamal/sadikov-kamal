"use client";

import { useEffect } from "react";
import Link from "next/link";
import { RotateCw } from "lucide-react";

/**
 * App-wide route boundary (landing, login, set-password). Like the admin
 * boundary, `error.message` is never shown — it can leak internals — only
 * logged, with the digest as a reference for server logs.
 */
export default function RootError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error("[app] route boundary caught:", error);
  }, [error]);

  const digest =
    error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;
  return (
    <main className="flex min-h-dvh flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <span
        className="disp flex size-[52px] items-center justify-center rounded-[12px] bg-err-soft text-[22px] text-err"
        aria-hidden
      >
        !
      </span>
      <h1 className="disp text-[22px] sm:text-[26px]">Nimadir buzildi</h1>
      <p className="muted max-w-[300px] text-[13.5px]">
        Sahifa yuklanmadi. Qayta urinib ko&apos;ring yoki keyinroq qayting.
      </p>
      <div className="mt-1 flex w-full max-w-[320px] flex-col-reverse gap-2 sm:w-auto sm:max-w-none sm:flex-row">
        <Link href="/" className="btn max-sm:h-11">
          Bosh sahifa
        </Link>
        <button type="button" className="btn p max-sm:h-11" onClick={() => retry()}>
          <RotateCw aria-hidden />
          Qayta urinish
        </button>
      </div>
      {digest && (
        <code className="mono subtle rounded-md border border-line px-2 py-1 text-[11px]">
          ref: {digest}
        </code>
      )}
    </main>
  );
}
