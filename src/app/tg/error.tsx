"use client";

import { useEffect } from "react";
import { TriangleAlert } from "lucide-react";
import { Message } from "./tg-load";

/** Mini App route boundary: same full-screen Message as load errors. */
export default function TelegramError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error("[tg] route boundary caught:", error);
  }, [error]);

  return <Message icon={<TriangleAlert />} tone="err" title="Xatolik yuz berdi" text="Sahifani ochib bo'lmadi." onRetry={retry} />;
}
