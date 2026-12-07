"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Info, Link2, Pencil, Plus, UserMinus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { useAction } from "@/components/use-action";
import { useConfirm } from "@/components/confirm-dialog";
import {
  addStudentAction,
  cancelStudentRequestAction,
  createInviteAction,
  removeStudentAction,
  renameStudentAction,
  revokeInviteAction,
} from "./_actions";

/** Inline form error, announced to screen readers. */
function FormError({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="rounded-lg bg-err-soft px-3 py-2 text-[13px] text-err">
      {children}
    </p>
  );
}

/** Copy-to-clipboard button: turns green for 1.6s, falls back to selecting the input. */
function CopyButton({
  text,
  inputRef,
  className,
}: {
  text: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(t);
  }, [copied]);
  return (
    <Button
      type="button"
      variant="outline"
      className={cn(
        "h-11 sm:h-9",
        copied && "border-[color-mix(in_oklab,var(--g-ok)_45%,transparent)] text-ok hover:text-ok",
        className
      )}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
        } catch {
          // Clipboard blocked (permission / insecure context): select for Ctrl+C.
          inputRef.current?.select();
        }
      }}
    >
      {copied ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}
      <span aria-live="polite">{copied ? "Nusxalandi" : "Nusxalash"}</span>
    </Button>
  );
}

export function AddStudentButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" className="h-11 flex-1 sm:h-[30px] sm:flex-none" onClick={() => setOpen(true)}>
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
  const { confirm, confirmDialog } = useConfirm();
  return (
    <div className="flex flex-wrap items-center justify-end gap-1">
      {error && (
        <span role="alert" className="mr-auto text-[12px] text-err sm:mr-2">
          {error}
        </span>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        className="size-11 sm:size-[30px]"
        disabled={isPending}
        onClick={() => setEditing(true)}
        aria-label={`${student.fullName}ni tahrirlash`}
        title="Ismni tahrirlash"
      >
        <Pencil />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="h-11 hover:text-err sm:h-[30px]"
        disabled={isPending}
        onClick={async () => {
          const ok = await confirm({
            title: `${student.fullName} guruhdan chiqarilsinmi?`,
            description: "Topshiriqlar tarixi saqlanadi.",
            confirmLabel: "Chiqarish",
          });
          if (!ok) return;
          run(() => removeStudentAction(student.id), null, "Guruhdan chiqarildi");
        }}
      >
        <UserMinus data-icon="inline-start" />
        {isPending ? "Chiqarilmoqda…" : "Chiqarish"}
      </Button>
      {confirmDialog}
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
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{student ? "Ismni tahrirlash" : "Yangi o'quvchi"}</DialogTitle>
          {!student && (
            <DialogDescription>
              Ism-familiyani siz kiritasiz — o&apos;quvchi uni o&apos;zgartira olmaydi.
            </DialogDescription>
          )}
        </DialogHeader>
        <form
          id="student-form"
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () =>
                student
                  ? renameStudentAction(student.id, fullName)
                  : addStudentAction({ fullName, telegramId }),
              onClose,
              student ? "Saqlandi" : "So'rov yuborildi — o'quvchi tasdiqlashi kutilmoqda"
            );
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="student-name">Ism-familiya</Label>
            <Input
              id="student-name"
              autoComplete="off"
              className="h-11 sm:h-9"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Masalan: Aziz Rahimov"
            />
          </div>
          {!student && (
            <>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="student-tg">Telegram ID</Label>
                <Input
                  id="student-tg"
                  inputMode="numeric"
                  autoComplete="off"
                  className="mono h-11 sm:h-9"
                  value={telegramId}
                  onChange={(e) => setTelegramId(e.target.value)}
                  placeholder="Masalan: 123456789"
                />
              </div>
              <div className="flex gap-2.5 rounded-lg border border-line px-3 py-2.5 text-[12.5px] text-ink2">
                <Info className="mt-px size-4 shrink-0 text-info" aria-hidden />
                <span>
                  O&apos;quvchiga tasdiqlash so&apos;rovi boradi: u ilovada rozi bo&apos;lgach
                  ro&apos;yxatga qo&apos;shiladi. Botni ochmagan bo&apos;lsa, xabar yetib bormaydi —
                  unga taklif havolasini yuboring.
                </span>
              </div>
            </>
          )}
          {error && <FormError>{error}</FormError>}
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
            {isPending && <span className="spin" aria-hidden />}
            {isPending ? "Saqlanmoqda…" : student ? "Saqlash" : "Qo'shish"}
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
      <Button
        size="sm"
        variant="outline"
        className="h-11 sm:h-[30px]"
        onClick={() => setOpen(true)}
      >
        <Link2 data-icon="inline-start" />
        Taklif havolasi
      </Button>
      {open && (
        <Dialog open onOpenChange={(o) => !o && setOpen(false)}>
          <DialogContent className="sm:max-w-[480px]">
            <DialogHeader>
              <DialogTitle>{courseId ? "Kursga taklif havolasi" : "Taklif havolasi"}</DialogTitle>
              <DialogDescription>
                {courseId
                  ? "Havolani ochgan o'quvchi guruhingizga qo'shiladi va shu kursga biriktiriladi."
                  : "Havolani ochgan o'quvchi ro'yxatingizga avtomatik qo'shiladi."}
              </DialogDescription>
            </DialogHeader>
            <form
              id="invite-form"
              className="grid grid-cols-1 gap-4 sm:grid-cols-2"
              onSubmit={(e) => {
                e.preventDefault();
                run(
                  () => createInviteAction({ days, maxUses, courseId }),
                  () => setOpen(false),
                  "Havola yaratildi"
                );
              }}
            >
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="invite-days">Amal qilish muddati (kun)</Label>
                <Input
                  id="invite-days"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={90}
                  className="mono h-11 sm:h-9"
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                />
                <span className="subtle text-[12px]">1–90 kun</span>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="invite-uses">Necha marta ishlatish mumkin</Label>
                <Input
                  id="invite-uses"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={500}
                  className="mono h-11 sm:h-9"
                  value={maxUses}
                  onChange={(e) => setMaxUses(e.target.value)}
                />
                <span className="subtle text-[12px]">1–500 marta</span>
              </div>
              {error && (
                <div className="sm:col-span-2">
                  <FormError>{error}</FormError>
                </div>
              )}
            </form>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)} disabled={isPending}>
                Bekor qilish
              </Button>
              <Button type="submit" form="invite-form" disabled={isPending}>
                {isPending && <span className="spin" aria-hidden />}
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
  const inputRef = useRef<HTMLInputElement>(null);
  const { error, isPending, run } = useAction();
  const { confirm, confirmDialog } = useConfirm();
  return (
    <div className="flex min-w-0 flex-1 basis-full flex-wrap items-center gap-2 sm:basis-auto">
      <Input
        ref={inputRef}
        readOnly
        value={url}
        aria-label="Taklif havolasi"
        onFocus={(e) => e.target.select()}
        className="mono h-11 min-w-0 basis-full text-base sm:h-9 sm:min-w-56 sm:flex-1 sm:basis-0 sm:text-[12.5px] md:text-[12.5px]"
      />
      <CopyButton text={url} inputRef={inputRef} className="flex-1 sm:flex-none" />
      <Button
        variant="ghost"
        className="h-11 flex-1 text-err hover:bg-err-soft hover:text-err sm:h-9 sm:flex-none"
        disabled={isPending}
        onClick={async () => {
          const ok = await confirm({
            title: "Havola bekor qilinsinmi?",
            description: "U endi ishlamaydi.",
            confirmLabel: "Ha, bekor qilish",
            cancelLabel: "Yopish",
          });
          if (ok) run(() => revokeInviteAction(id), null, "Havola bekor qilindi");
        }}
      >
        {isPending ? "Bekor qilinmoqda…" : "Bekor qilish"}
      </Button>
      {confirmDialog}
      {error && (
        <span role="alert" className="basis-full text-[12px] text-err">
          {error}
        </span>
      )}
    </div>
  );
}

/** Withdraw an unanswered add-by-ID request. */
export function RequestRowActions({ id, fullName }: { id: string; fullName: string }) {
  const { error, isPending, run } = useAction();
  const { confirm, confirmDialog } = useConfirm();
  return (
    <div className="flex items-center justify-end gap-2">
      {error && (
        <span role="alert" className="text-[12px] text-err">
          {error}
        </span>
      )}
      <Button
        variant="ghost"
        className="h-11 text-err hover:bg-err-soft hover:text-err sm:h-8"
        disabled={isPending}
        onClick={async () => {
          const ok = await confirm({
            title: `${fullName} uchun so'rov bekor qilinsinmi?`,
            confirmLabel: "Ha, bekor qilish",
            cancelLabel: "Yopish",
          });
          if (ok) run(() => cancelStudentRequestAction(id), null, "So'rov bekor qilindi");
        }}
      >
        {isPending ? "Bekor qilinmoqda…" : "Bekor qilish"}
      </Button>
      {confirmDialog}
    </div>
  );
}
