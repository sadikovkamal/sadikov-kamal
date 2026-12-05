"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { isReadOnlyError, READ_ONLY_MESSAGE } from "@/lib/auth/read-only";

/**
 * Last-resort boundary for admin routes. Without it, Next falls back to
 * the framework default (English, no styling). Most real failures (DB
 * down, R2 misconfig) bubble here with a generic message — we deliberately
 * don't render `error.message` to users because it can leak internals;
 * it goes to `console.error` instead for log aggregation.
 */
export default function AdminError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    console.error("[admin] route boundary caught:", error);
  }, [error]);

  const readOnly = isReadOnlyError(error);
  return (
    <div className="px-6 py-16 max-w-md mx-auto text-center space-y-4">
      <h1 className="font-display text-3xl">
        {readOnly ? READ_ONLY_MESSAGE : "Xatolik yuz berdi"}
      </h1>
      <p className="text-muted-foreground">
        {readOnly
          ? "Siz o'qituvchi ma'lumotlarini faqat ko'rish rejimida ochgansiz. O'zgartirish uchun ko'rish rejimidan chiqing."
          : "Sahifa yuklanmadi. Qayta urinib ko'ring yoki keyinroq qayting."}
      </p>
      {error.digest && !readOnly && (
        <p className="text-xs font-mono text-muted-foreground">
          ref: {error.digest}
        </p>
      )}
      <Button onClick={() => retry()}>Qayta urinish</Button>
    </div>
  );
}
