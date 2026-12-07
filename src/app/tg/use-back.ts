"use client";

import { useCallback, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useTelegram, useTelegramBackButton } from "./telegram-provider";

type Router = ReturnType<typeof useRouter>;

/**
 * Browser back, or `fallback` when there is nothing to go back to: a bot
 * button deep-links straight to /tg/s/<id> or /tg/t/<id>, where
 * router.back() would do nothing and leave the user stuck.
 */
export function goBack(router: Router, fallback = "/tg") {
  if (window.history.length > 1) router.back();
  else router.replace(fallback);
}

/**
 * Telegram's native back button = browser back (list → course → step).
 * `confirmLeave`: text to confirm with while a draft would be lost.
 */
export function useBack(fallback = "/tg", confirmLeave: string | null = null) {
  const router = useRouter();
  const { confirm } = useTelegram();
  const latest = useRef({ fallback, confirmLeave });
  useEffect(() => {
    latest.current = { fallback, confirmLeave };
  });
  const back = useCallback(() => {
    const { fallback, confirmLeave } = latest.current;
    if (!confirmLeave) return goBack(router, fallback);
    void confirm(confirmLeave).then((ok) => ok && goBack(router, fallback));
  }, [router, confirm]);
  useTelegramBackButton(back);
  return back;
}
