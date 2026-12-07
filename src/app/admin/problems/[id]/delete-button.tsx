"use client";

import { actionErrorMessage } from "@/components/action-error";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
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
      <DialogTrigger render={<Button variant="destructive">{"O'chirish"}</Button>} />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{"Bu masalani o'chirasizmi?"}</DialogTitle>
          <DialogDescription>
            {"Bu amal qaytarib bo'lmaydi. Masala yozuvi, uning yechimlari va mavzu/sinf aloqalari o'chiriladi."}
          </DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={isPending}>
            Bekor qilish
          </Button>
          <Button variant="destructive" onClick={onDelete} disabled={isPending}>
            {isPending ? "O'chirilmoqda…" : "O'chirish"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
