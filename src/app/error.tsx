"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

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
    <main className="px-6 py-16 max-w-md mx-auto text-center space-y-4">
      <h1 className="font-display text-3xl">Xatolik yuz berdi</h1>
      <p className="text-muted-foreground">
        Sahifa yuklanmadi. Qayta urinib ko&apos;ring yoki keyinroq qayting.
      </p>
      {digest && <p className="text-xs font-mono text-muted-foreground">ref: {digest}</p>}
      <Button onClick={() => retry()}>Qayta urinish</Button>
    </main>
  );
}
