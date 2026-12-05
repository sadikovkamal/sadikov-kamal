"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Eye, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isReadOnlyError, READ_ONLY_MESSAGE } from "@/lib/auth/read-only";

/**
 * Last-resort boundary for admin routes (Grafit "Global xato · 500").
 * We deliberately don't render `error.message` to users because it can
 * leak internals; it goes to `console.error` instead for log aggregation.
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
    <div className="flex min-h-[60dvh] items-center justify-center px-2 py-12">
      <div
        role="alert"
        className="rise flex max-w-md flex-col items-center gap-3 text-center"
      >
        {readOnly ? (
          <span className="flex size-[52px] items-center justify-center rounded-[12px] bg-info-soft text-info">
            <Eye className="size-6" aria-hidden />
          </span>
        ) : (
          <span
            className="disp flex size-[52px] items-center justify-center rounded-[12px] bg-err-soft text-[22px] text-err"
            aria-hidden
          >
            !
          </span>
        )}
        <h1 className="disp text-[22px] text-ink sm:text-[26px]">
          {readOnly ? READ_ONLY_MESSAGE : "Nimadir buzildi"}
        </h1>
        <p className="muted max-w-[320px] text-[13.5px]">
          {readOnly
            ? "Siz o'qituvchi ma'lumotlarini faqat ko'rish rejimida ochgansiz. O'zgartirish uchun ko'rish rejimidan chiqing."
            : "Sahifa yuklanmadi. Ma'lumotlaringiz saqlangan — qayta urinib ko'ring yoki keyinroq qayting."}
        </p>
        <div className="mt-1 flex w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row">
          <Button
            variant="outline"
            className="h-11 sm:h-9"
            nativeButton={false}
            render={<Link href="/admin" />}
          >
            Bosh sahifa
          </Button>
          <Button className="h-11 sm:h-9" onClick={() => reset()}>
            <RotateCw data-icon="inline-start" />
            Qayta urinish
          </Button>
        </div>
        {error.digest && !readOnly && (
          <code className="mono subtle mt-1 rounded-md border border-line px-2 py-1 text-[11px]">
            ref: {error.digest}
          </code>
        )}
      </div>
    </div>
  );
}
