"use client";

import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useConfirm } from "@/components/confirm-dialog";

const OPTIONS = {
  title: "Saqlanmagan o'zgarishlar bor",
  description: "Sahifadan chiqsangiz, o'zgarishlar yo'qoladi.",
  confirmLabel: "Chiqish",
  cancelLabel: "Qolish",
} as const;

/**
 * Warns before unsaved work is lost: the browser's own prompt on
 * reload/close, and a confirm dialog on in-app link clicks (the App
 * Router has no navigation-blocking API, so links are intercepted in the
 * capture phase before next/link sees them, then followed with
 * router.push once the user agrees).
 *
 * Render `guardDialog` once in the component. `confirmLeave()` asks the
 * same question for the form's own "Bekor qilish" button; it resolves
 * true at once when nothing is dirty.
 */
export function useUnsavedGuard(dirty: boolean): {
  guardDialog: ReactNode;
  confirmLeave: () => Promise<boolean>;
} {
  const router = useRouter();
  const { confirm, confirmDialog } = useConfirm();
  const confirmRef = useRef(confirm);
  useEffect(() => {
    confirmRef.current = confirm;
  });

  useEffect(() => {
    if (!dirty) return;

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };

    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = (e.target as Element | null)?.closest?.("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      // Same page (hash or identical URL) loses nothing.
      if (
        url.pathname === window.location.pathname &&
        url.search === window.location.search
      ) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      void confirmRef.current(OPTIONS).then((ok) => {
        if (ok) router.push(url.pathname + url.search + url.hash);
      });
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty, router]);

  const confirmLeave = useCallback(
    () => (dirty ? confirmRef.current(OPTIONS) : Promise.resolve(true)),
    [dirty]
  );

  return { guardDialog: confirmDialog, confirmLeave };
}
