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
import { deleteProblemAction } from "@/app/admin/problems/_actions";

export function DeleteProblemButton({ code }: { code: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function onDelete() {
    setError(null);
    startTransition(async () => {
      // Redirects to the list on success; e.g. a problem used in a course is refused.
      try {
        const res = await deleteProblemAction(code);
        if (res?.error) setError(res.error);
      } catch (e) {
        setError(actionErrorMessage(e));
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <button type="button" className="btn d h-11 sm:h-9">
            <Trash2 aria-hidden />
            {"O'chirish"}
          </button>
        }
      />
      <DialogContent role="alertdialog" className="sm:max-w-md">
        <span
          className="flex size-10 items-center justify-center rounded-[10px] bg-err-soft text-err"
          aria-hidden
        >
          <Trash2 className="size-5" />
        </span>
        <DialogHeader>
          <DialogTitle>
            <span className="mono">{code}</span> masalasini o&apos;chirasizmi?
          </DialogTitle>
          <DialogDescription>
            {"Bu amal qaytarib bo'lmaydi. Masala yozuvi, uning yechimlari va mavzu/sinf aloqalari o'chiriladi."}
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-[13px] text-err">
            {error}
          </p>
        )}
        <DialogFooter>
          <button
            type="button"
            className="btn"
            onClick={() => setOpen(false)}
            disabled={isPending}
          >
            Bekor qilish
          </button>
          <button
            type="button"
            className="btn dd"
            onClick={onDelete}
            disabled={isPending}
          >
            {isPending && <span className="spin" aria-hidden />}
            {isPending ? "O'chirilmoqda…" : "Ha, o'chirish"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
