"use client";

import { useConfirm } from "@/components/confirm-dialog";
import { useState, useTransition } from "react";
import { Check, Copy, Link2, Pencil, Plus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  addStudentAction,
  createInviteAction,
  removeStudentAction,
  renameStudentAction,
  revokeInviteAction,
  type ActionResult,
} from "./_actions";

/** Run an action; keep the dialog open with the error, else call onDone. */
function useAction() {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  function run(fn: () => Promise<ActionResult>, onDone?: () => void) {
    setError(null);
    startTransition(async () => {
      const res = await fn();
      if ("error" in res) setError(res.error);
      else onDone?.();
    });
  }
  return { error, isPending, run };
}

export function AddStudentButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Plus data-icon="inline-start" />
        O&apos;quvchi qo&apos;shish
      </Button>
      {open && <StudentDialog onClose={() => setOpen(false)} />}
    </>
  );
}

export function StudentRowActions({ student }: { student: { id: string; fullName: string } }) {
  const [editing, setEditing] = useState(false);
  const { error, isPending, run } = useAction();
  const [confirmDialog, ask] = useConfirm();
  return (
    <div className="flex items-center justify-end gap-1">
      {confirmDialog}
      {error && <span className="text-xs text-destructive mr-2">{error}</span>}
      <Button
        variant="ghost"
        size="sm"
        disabled={isPending}
        onClick={() => setEditing(true)}
        aria-label={`${student.fullName}ni tahrirlash`}
      >
        <Pencil />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        disabled={isPending}
        onClick={async () => {
          const ok = await ask({
            title: `${student.fullName} guruhdan chiqarilsinmi?`,
            description: "U kurslaringizni ko'rmay qoladi. Topshiriqlar tarixi saqlanadi.",
            confirmLabel: "Chiqarish",
            tone: "warning",
          });
          if (ok) run(() => removeStudentAction(student.id));
        }}
      >
        Chiqarish
      </Button>
      {editing && <StudentDialog student={student} onClose={() => setEditing(false)} />}
    </div>
  );
}

function StudentDialog({
  student,
  onClose,
}: {
  student?: { id: string; fullName: string };
  onClose: () => void;
}) {
  const [fullName, setFullName] = useState(student?.fullName ?? "");
  const [telegramId, setTelegramId] = useState("");
  const { error, isPending, run } = useAction();

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{student ? "Ismni tahrirlash" : "Yangi o'quvchi"}</DialogTitle>
        </DialogHeader>
        <form
          id="student-form"
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () =>
                student
                  ? renameStudentAction(student.id, fullName)
                  : addStudentAction({ fullName, telegramId }),
              onClose
            );
          }}
        >
          <div className="space-y-1">
            <Label htmlFor="student-name">Ism-familiya</Label>
            <Input
              id="student-name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
          </div>
          {!student && (
            <div className="space-y-1">
              <Label htmlFor="student-tg">Telegram ID</Label>
              <Input
                id="student-tg"
                inputMode="numeric"
                value={telegramId}
                onChange={(e) => setTelegramId(e.target.value)}
                placeholder="Masalan: 123456789"
              />
              <p className="text-xs text-muted-foreground">
                O&apos;quvchi botni ochmagan bo&apos;lsa, unga xabar yetib bormaydi.
              </p>
            </div>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isPending}>
            Bekor qilish
          </Button>
          <Button
            type="submit"
            form="student-form"
            disabled={isPending || !fullName.trim() || (!student && !telegramId.trim())}
          >
            {isPending ? "Saqlanmoqda…" : "Saqlash"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Group invite, or a course invite when `courseId` is given. */
export function CreateInviteButton({ courseId }: { courseId?: string }) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState("7");
  const [maxUses, setMaxUses] = useState("30");
  const { error, isPending, run } = useAction();

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Link2 data-icon="inline-start" />
        Taklif havolasi
      </Button>
      {open && (
        <Dialog open onOpenChange={(o) => !o && setOpen(false)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{courseId ? "Kursga taklif havolasi" : "Taklif havolasi"}</DialogTitle>
            </DialogHeader>
            <form
              id="invite-form"
              className="grid grid-cols-2 gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                run(() => createInviteAction({ days, maxUses, courseId }), () => setOpen(false));
              }}
            >
              <div className="space-y-1">
                <Label htmlFor="invite-days">Amal qilish muddati (kun)</Label>
                <Input
                  id="invite-days"
                  type="number"
                  min={1}
                  max={90}
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="invite-uses">Necha marta ishlatish mumkin</Label>
                <Input
                  id="invite-uses"
                  type="number"
                  min={1}
                  max={500}
                  value={maxUses}
                  onChange={(e) => setMaxUses(e.target.value)}
                />
              </div>
              {error && <p className="col-span-2 text-sm text-destructive">{error}</p>}
            </form>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)} disabled={isPending}>
                Bekor qilish
              </Button>
              <Button type="submit" form="invite-form" disabled={isPending}>
                {isPending ? "Yaratilmoqda…" : "Yaratish"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

export function InviteRowActions({ id, url }: { id: string; url: string }) {
  const [copied, setCopied] = useState(false);
  const { error, isPending, run } = useAction();
  const [confirmDialog, ask] = useConfirm();
  return (
    <div className="flex flex-1 items-center gap-2 min-w-64">
      {confirmDialog}
      <Input readOnly value={url} onFocus={(e) => e.target.select()} className="font-mono text-xs" />
      <Button
        variant="outline"
        size="sm"
        onClick={async (e) => {
          const input = e.currentTarget.previousElementSibling as HTMLInputElement | null;
          try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
          } catch {
            // Clipboard blocked (permission / insecure context): select for Ctrl+C.
            input?.select();
          }
        }}
        aria-label="Havolani nusxalash"
      >
        {copied ? <Check /> : <Copy />}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        disabled={isPending}
        onClick={async () => {
          const ok = await ask({
            title: "Havola bekor qilinsinmi?",
            description: "U endi ishlamaydi. Havola orqali qo'shilgan o'quvchilar guruhda qoladi.",
            confirmLabel: "Bekor qilish",
          });
          if (ok) run(() => revokeInviteAction(id));
        }}
      >
        Bekor qilish
      </Button>
      {error && <span className="text-xs text-destructive">{error}</span>}
    </div>
  );
}
