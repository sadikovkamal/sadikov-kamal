"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { StatusView } from "@/components/status-view";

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
    <main className="flex flex-1 items-center">
      <StatusView
        glyph="÷0"
        title="Nimadir noto'g'ri ketdi"
        text="Sahifa yuklanmadi. Qayta urinib ko'ring yoki keyinroq qayting."
        reference={digest}
      >
        <Button size="lg" onClick={() => retry()}>
          Qayta urinish
        </Button>
      </StatusView>
    </main>
  );
}
