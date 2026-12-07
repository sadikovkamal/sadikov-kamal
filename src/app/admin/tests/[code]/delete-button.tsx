"use client";

import { actionErrorMessage } from "@/components/action-error";
import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { deleteTestAction } from "../_actions";

export function DeleteTestButton({ code }: { code: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function onDelete() {
    setError(null);
    startTransition(async () => {
      // Redirects to the list on success.
      try {
        const res = await deleteTestAction(code);
        if (res?.error) setError(res.error);
      } catch (e) {
        setError(actionErrorMessage(e));
      }
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (isPending) return;
        setOpen(o);
      }}
    >
      <DialogTrigger
        render={
          <button type="button" className="btn sm d max-sm:h-11">
            <Trash2 aria-hidden />
            O&apos;chirish
          </button>
        }
      />
      <DialogContent role="alertdialog" className="sm:max-w-md" showCloseButton={!isPending}>
        <DialogHeader className="gap-3">
          <span
            className="flex size-10 items-center justify-center rounded-[10px] bg-err-soft text-err"
            aria-hidden
          >
            <Trash2 className="size-[18px]" />
          </span>
          <DialogTitle>Bu testni o&apos;chirasizmi?</DialogTitle>
          <DialogDescription>
            <span className="mono text-ink">{code}</span> — savol, variantlar va javoblar o&apos;chiriladi.
            Bu amalni qaytarib bo&apos;lmaydi.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-[13px] text-err">
            {error}
          </p>
        )}
        <DialogFooter>
          <button type="button" className="btn" onClick={() => setOpen(false)} disabled={isPending}>
            Bekor qilish
          </button>
          <button type="button" className="btn dd min-w-32" onClick={onDelete} disabled={isPending}>
            {isPending && <span className="spin border-white/35 border-t-white" aria-hidden />}
            {isPending ? "O'chirilmoqda" : "O'chirish"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
