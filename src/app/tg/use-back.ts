"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { useTelegramBackButton } from "./telegram-provider";

/** Telegram's native back button = browser back (list → course → step). */
export function useBack() {
  const router = useRouter();
  const back = useCallback(() => router.back(), [router]);
  useTelegramBackButton(back);
}
