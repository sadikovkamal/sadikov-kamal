"use client";

import { useEffect, type CSSProperties } from "react";
import "./globals.css";

/**
 * Replaces the root layout when it (or this boundary's tree) fails, so it
 * renders its own document: the root layout's CSS and next/font variables
 * don't reach it. It imports globals.css itself (as the Next docs advise)
 * and maps the font variables to system stacks; dark (grafit) is fixed
 * because the theme script lives in the root layout.
 */
const FONT_VARS = {
  "--font-inter": "ui-sans-serif, system-ui, -apple-system, sans-serif",
  "--font-inter-tight": "ui-sans-serif, system-ui, -apple-system, sans-serif",
  "--font-jetbrains": "ui-monospace, Menlo, monospace",
  "--font-stix": "'Times New Roman', serif",
} as CSSProperties;

export default function GlobalError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error("[app] global boundary caught:", error);
  }, [error]);

  const digest =
    error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;

  return (
    <html lang="uz" className="dark h-full antialiased" style={FONT_VARS}>
      <body className="flex min-h-full flex-col bg-bg font-sans text-ink">
        <title>Xatolik yuz berdi</title>
        <main className="flex min-h-dvh flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center">
          <span
            className="disp flex size-[52px] items-center justify-center rounded-[12px] bg-err-soft text-[22px] text-err"
            aria-hidden
          >
            !
          </span>
          <h1 className="disp text-[22px] sm:text-[26px]">Nimadir buzildi</h1>
          <p className="muted max-w-[300px] text-[13.5px]">
            Xatolik bizda. Sahifani qayta yuklang yoki birozdan keyin qayting.
          </p>
          <div className="mt-1 flex w-full max-w-[320px] flex-col-reverse gap-2 sm:w-auto sm:max-w-none sm:flex-row">
            {/* Plain <a>: the root layout is broken, do a full reload. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/" className="btn max-sm:h-11">
              Bosh sahifa
            </a>
            <button type="button" className="btn p max-sm:h-11" onClick={() => retry()}>
              Qayta urinish
            </button>
          </div>
          {digest && (
            <code className="mono subtle rounded-md border border-line px-2 py-1 text-[11px]">
              ref: {digest}
            </code>
          )}
        </main>
      </body>
    </html>
  );
}
