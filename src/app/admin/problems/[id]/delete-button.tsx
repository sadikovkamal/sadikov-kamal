"use client";

import { useState, useTransition } from "react";
import { Ban } from "lucide-react";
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
    startTransition(async () => {
      // Redirects to the list on success; e.g. a problem used in a course is refused.
      const res = await deleteProblemAction(code);
      if (res?.error) setError(res.error);
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="destructive">{"O'chirish"}</Button>} />
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <span aria-hidden className="mb-2 flex size-11 items-center justify-center rounded-xl bg-danger-soft text-destructive">
            <Ban className="size-5" />
          </span>
          <DialogTitle>{`${code} o'chirilsinmi?`}</DialogTitle>
          <DialogDescription>
            {"Bu amal qaytarib bo'lmaydi. Masala yozuvi, uning yechimlari va mavzu/sinf aloqalari o'chiriladi."}
          </DialogDescription>
        </DialogHeader>
        {error && <p className="text-sm text-destructive">{error}</p>}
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
