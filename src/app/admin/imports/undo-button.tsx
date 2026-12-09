"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { planUndoAction, undoImportAction, type UndoPlanView } from "./_actions";

/**
 * Undo one import run: shows what goes (created rows nobody uses), what
 * needs a yes (rows only course steps without student activity use —
 * those steps go too), what always stays (student work, taxonomy nodes
 * something hangs on) and that updated rows are not reverted.
 */
export function UndoImportButton({ batchId, label }: { batchId: string; label: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState<UndoPlanView | null>(null);
  const [confirmLinked, setConfirmLinked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function openDialog() {
    setOpen(true);
    setPlan(null);
    setDone(null);
    setError(null);
    setConfirmLinked(false);
    start(async () => {
      const res = await planUndoAction(batchId);
      if ("error" in res) setError(res.error);
      else setPlan(res);
    });
  }

  function run() {
    start(async () => {
      const res = await undoImportAction(batchId, confirmLinked);
      if ("error" in res) {
        setError(res.error);
        return;
      }
      setDone(
        `${res.deleted} ta yozuv o'chirildi` +
          (res.stepsDeleted ? `, ${res.stepsDeleted} ta kurs qadami olib tashlandi` : "") +
          (res.kept ? `, ${res.kept} tasi qoldi` : "") +
          "."
      );
      router.refresh();
    });
  }

  const removable = plan?.linked.filter((l) => l.removable) ?? [];
  const blocked = plan?.linked.filter((l) => !l.removable) ?? [];
  const willDelete = (plan?.free ?? 0) + (confirmLinked ? removable.length : 0);

  return (
    <>
      <Button variant="outline" size="sm" onClick={openDialog}>
        <Undo2 data-icon="inline-start" />
        Bekor qilish
      </Button>
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent className="sm:max-w-lg" aria-busy={pending}>
          <DialogHeader>
            <p className="cap">{label}</p>
            <DialogTitle>Importni bekor qilish</DialogTitle>
            <DialogDescription>
              Faqat shu import yaratgan yozuvlar o&apos;chiriladi.
            </DialogDescription>
          </DialogHeader>

          {done ? (
            <p role="status" className="text-[13.5px] text-ok">{done}</p>
          ) : !plan ? (
            <p className="text-[13px] text-ink3">{pending ? "Tekshirilmoqda…" : error}</p>
          ) : (
            <div className="flex flex-col gap-3 text-[13px]">
              <p>
                Import yaratgan va hali turgan yozuvlar:{" "}
                <span className="mono text-ink">{plan.total}</span>. Hech narsa bog&apos;lanmagani:{" "}
                <span className="mono text-ink">{plan.free}</span> — ular darhol o&apos;chiriladi.
              </p>
              {plan.updatedNotReverted > 0 && (
                <p className="rounded-lg border border-warn/30 bg-warn-soft px-3 py-2 text-warn">
                  Bu import {plan.updatedNotReverted} ta mavjud yozuvni yangilagan. Yangilanishlar
                  qaytarilmaydi — ular joriy holatida qoladi.
                </p>
              )}
              {removable.length > 0 && (
                <div className="flex flex-col gap-1.5 rounded-lg border border-line px-3 py-2">
                  <p className="font-medium text-ink">
                    {removable.length} tasi kurslarda ishlatilgan (o&apos;quvchi faolligi yo&apos;q):
                  </p>
                  <ul className="max-h-32 overflow-auto text-[12.5px] text-ink2">
                    {removable.map((l) => (
                      <li key={l.id}>
                        <span className="mono">{l.code}</span> — {l.usedIn.join(", ")}
                      </li>
                    ))}
                  </ul>
                  <label className="flex items-start gap-2 text-[12.5px]">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={confirmLinked}
                      onChange={(e) => setConfirmLinked(e.target.checked)}
                    />
                    Ularni ham o&apos;chirish (kurslardagi tegishli qadamlar ham olib tashlanadi)
                  </label>
                </div>
              )}
              {blocked.length > 0 && (
                <div className="flex flex-col gap-1.5 rounded-lg border border-line px-3 py-2">
                  <p className="font-medium text-ink">{blocked.length} tasi o&apos;chirilmaydi:</p>
                  <ul className="max-h-32 overflow-auto text-[12.5px] text-ink2">
                    {blocked.map((l) => (
                      <li key={l.id}>
                        <span className="mono">{l.code}</span> — {l.usedIn.join(", ")}
                        {l.submissions > 0 && ` · ${l.submissions} ta o'quvchi javobi`}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {error && <p role="alert" className="text-err">{error}</p>}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              {done ? "Yopish" : "Bekor"}
            </Button>
            {plan && !done && (
              <Button variant="destructive" onClick={run} disabled={pending || willDelete === 0}>
                {pending && <span className="spin" aria-hidden />}
                {willDelete} ta yozuvni o&apos;chirish
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
