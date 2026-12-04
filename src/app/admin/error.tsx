"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { StatusView } from "@/components/status-view";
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
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[admin] route boundary caught:", error);
  }, [error]);

  const readOnly = isReadOnlyError(error);
  return (
    <StatusView
      glyph={readOnly ? "⊘" : "÷0"}
      title={readOnly ? READ_ONLY_MESSAGE : "Nimadir noto'g'ri ketdi"}
      text={
        readOnly
          ? "Siz o'qituvchi ma'lumotlarini faqat ko'rish rejimida ochgansiz. O'zgartirish uchun ko'rish rejimidan chiqing."
          : "Sahifa yuklanmadi. Qayta urinib ko'ring yoki keyinroq qayting."
      }
      reference={readOnly ? undefined : error.digest}
    >
      <Button onClick={() => reset()}>Qayta urinish</Button>
    </StatusView>
  );
}
