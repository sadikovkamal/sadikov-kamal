"use client";

/**
 * A styled replacement for window.confirm():
 *
 *   const [confirmDialog, ask] = useConfirm();
 *   if (!(await ask({ title: "…o'chirilsinmi?", tone: "danger" }))) return;
 *   …
 *   return <>{confirmDialog}…</>;
 */

import { useCallback, useRef, useState } from "react";
import { AlertTriangle, Ban } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export interface ConfirmOptions {
  title: string;
  description?: string;
  /** Label of the confirming button. */
  confirmLabel?: string;
  /** danger: red (deletes); warning: amber (archive, block, remove). */
  tone?: "danger" | "warning";
}

export function useConfirm(): [React.ReactNode, (opts: ConfirmOptions) => Promise<boolean>] {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const ask = useCallback((next: ConfirmOptions) => {
    resolver.current?.(false);
    setOpts(next);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const finish = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setOpts(null);
  };

  const tone = opts?.tone ?? "danger";
  const dialog = opts ? (
    <Dialog open onOpenChange={(o) => !o && finish(false)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <span
            aria-hidden
            className={cn(
              "mb-2 flex size-11 items-center justify-center rounded-xl",
              tone === "danger" ? "bg-danger-soft text-destructive" : "bg-warning-soft text-warning"
            )}
          >
            {tone === "danger" ? <Ban className="size-5" /> : <AlertTriangle className="size-5" />}
          </span>
          <DialogTitle>{opts.title}</DialogTitle>
          {opts.description && <DialogDescription>{opts.description}</DialogDescription>}
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={() => finish(false)}>
            Bekor qilish
          </Button>
          <Button
            autoFocus
            variant={tone === "danger" ? "destructive" : "default"}
            className={tone === "warning" ? "bg-gold-strong text-white hover:bg-gold-strong/90" : undefined}
            onClick={() => finish(true)}
          >
            {opts.confirmLabel ?? "Tasdiqlash"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ) : null;

  return [dialog, ask];
}
