"use client";

import { useSyncExternalStore } from "react";
import { CircleAlert, CircleCheck } from "lucide-react";
import { cn } from "@/lib/utils";

export type ToastKind = "success" | "error";

interface ToastItem {
  id: number;
  message: string;
  kind: ToastKind;
}

const SUCCESS_MS = 3000;
const ERROR_MS = 6000;
const EMPTY: ToastItem[] = [];

let items: ToastItem[] = EMPTY;
let nextId = 1;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function dismiss(id: number) {
  items = items.filter((t) => t.id !== id);
  emit();
}

/**
 * Show a short message in the corner. Callable from anywhere on the
 * client (event handlers, transitions); needs one `<Toaster />` mounted.
 */
export function toast(message: string, kind: ToastKind = "success"): void {
  if (typeof window === "undefined") return;
  const id = nextId++;
  // Keep the stack short — older messages make room.
  items = [...items.slice(-2), { id, message, kind }];
  emit();
  window.setTimeout(() => dismiss(id), kind === "error" ? ERROR_MS : SUCCESS_MS);
}

/** Live region that renders the toasts. Mount once per layout. */
export function Toaster() {
  const list = useSyncExternalStore(
    subscribe,
    () => items,
    () => EMPTY
  );

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-[70] flex flex-col items-center gap-2 px-4 sm:inset-x-auto sm:right-4 sm:bottom-4 sm:items-end"
    >
      {/* Two regions: success is polite, errors interrupt. */}
      <div role="status" aria-live="polite" className="contents">
        {list
          .filter((t) => t.kind === "success")
          .map((t) => (
            <ToastCard key={t.id} item={t} />
          ))}
      </div>
      <div role="alert" aria-live="assertive" className="contents">
        {list
          .filter((t) => t.kind === "error")
          .map((t) => (
            <ToastCard key={t.id} item={t} />
          ))}
      </div>
    </div>
  );
}

function ToastCard({ item }: { item: ToastItem }) {
  const Icon = item.kind === "error" ? CircleAlert : CircleCheck;
  return (
    <button
      type="button"
      onClick={() => dismiss(item.id)}
      className={cn(
        "pointer-events-auto flex max-w-sm items-start gap-2 pane popin px-3 py-2.5 text-left text-[13.5px] text-ink"
      )}
    >
      <Icon
        className={cn(
          "mt-0.5 size-4 shrink-0",
          item.kind === "error" ? "text-err" : "text-ok"
        )}
        aria-hidden
      />
      <span className="min-w-0 break-words">{item.message}</span>
    </button>
  );
}
