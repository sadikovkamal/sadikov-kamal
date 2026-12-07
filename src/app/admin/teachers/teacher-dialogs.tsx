"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Ban, Check, CheckCircle2, Copy, Eye, KeyRound, Pencil, Plus, RotateCcw } from "lucide-react";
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
import { useConfirm } from "@/components/confirm-dialog";
import { toast } from "@/components/toast";
import { actionErrorMessage } from "@/components/action-error";
import {
  createTeacherAction,
  updateTeacherAction,
  resetTeacherPasswordAction,
  setTeacherDisabledAction,
  startViewAsAction,
} from "./_actions";

export interface TeacherShape {
  id: string;
  fullName: string;
  email: string;
  telegramId: number | null;
  disabled: boolean;
}

export function CreateTeacherButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" className="h-11 flex-1 sm:h-[30px] sm:flex-none" onClick={() => setOpen(true)}>
        <Plus data-icon="inline-start" />
        O&apos;qituvchi qo&apos;shish
      </Button>
      {open && <TeacherDialog onClose={() => setOpen(false)} />}
    </>
  );
}

export function TeacherRowActions({
  teacher,
  isSelf,
}: {
  teacher: TeacherShape;
  isSelf: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [linkPath, setLinkPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const { confirm, confirmDialog } = useConfirm();

  function run(
    fn: () => Promise<{ error: string } | { success: true; path?: string } | void>,
    success?: string
  ) {
    setError(null);
    startTransition(async () => {
      try {
        const res = await fn();
        if (res && "error" in res) setError(res.error);
        else {
          if (res && "path" in res && res.path) setLinkPath(res.path);
          if (success) toast(success);
        }
      } catch (e) {
        setError(actionErrorMessage(e));
      }
    });
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-1">
      {confirmDialog}
      {error && (
        <span role="alert" className="mr-auto text-[12px] text-err md:mr-2">
          {error}
        </span>
      )}
      {!teacher.disabled && (
        <Button
          variant="outline"
          size="sm"
          className="h-11 flex-1 md:h-[30px] md:flex-none"
          disabled={isPending}
          onClick={() => run(() => startViewAsAction(teacher.id))}
          title="Faqat ko'rish rejimida ochish"
        >
          <Eye data-icon="inline-start" />
          Ko&apos;rish rejimi
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        className="size-11 md:size-[30px]"
        disabled={isPending}
        onClick={() => setEditing(true)}
        aria-label={`${teacher.fullName}ni tahrirlash`}
        title="Tahrirlash"
      >
        <Pencil />
      </Button>
      {!teacher.disabled && (
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-11 md:size-[30px]"
          disabled={isPending}
          onClick={() => run(() => resetTeacherPasswordAction(teacher.id))}
          aria-label={`${teacher.fullName}: parolni tiklash havolasi`}
          title="Parolni tiklash havolasi"
        >
          <KeyRound />
        </Button>
      )}
      {!isSelf &&
        (teacher.disabled ? (
          <Button
            variant="outline"
            size="sm"
            className="h-11 flex-1 md:h-[30px] md:flex-none"
            disabled={isPending}
            onClick={() => run(() => setTeacherDisabledAction(teacher.id, false), "Faollashtirildi")}
          >
            <RotateCcw data-icon="inline-start" />
            Faollashtirish
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-11 text-ink3 hover:bg-err-soft hover:text-err md:size-[30px]"
            disabled={isPending}
            onClick={async () => {
              const ok = await confirm({
                title: `${teacher.fullName} bloklansinmi?`,
                description: "U tizimdan chiqariladi.",
                confirmLabel: "Bloklash",
              });
              if (!ok) return;
              run(() => setTeacherDisabledAction(teacher.id, true), "Bloklandi");
            }}
            aria-label={`${teacher.fullName}ni bloklash`}
            title="Bloklash"
          >
            <Ban />
          </Button>
        ))}
      {editing && <TeacherDialog teacher={teacher} onClose={() => setEditing(false)} />}
      {linkPath && (
        <LinkDialog
          title="Parolni tiklash havolasi"
          subtitle={teacher.fullName}
          path={linkPath}
          onClose={() => setLinkPath(null)}
        />
      )}
    </div>
  );
}

function TeacherDialog({
  teacher,
  onClose,
}: {
  teacher?: TeacherShape;
  onClose: () => void;
}) {
  const [fullName, setFullName] = useState(teacher?.fullName ?? "");
  const [email, setEmail] = useState(teacher?.email ?? "");
  const [telegramId, setTelegramId] = useState(
    teacher?.telegramId != null ? String(teacher.telegramId) : ""
  );
  const [error, setError] = useState<string | null>(null);
  const [linkPath, setLinkPath] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const canSave = !isPending && fullName.trim() !== "" && email.trim() !== "";

  function onSave() {
    if (isPending || !fullName.trim() || !email.trim()) return;
    setError(null);
    const payload = { fullName, email, telegramId };
    startTransition(async () => {
      try {
        if (teacher) {
          const res = await updateTeacherAction(teacher.id, payload);
          if ("error" in res) setError(res.error);
          else {
            toast("Saqlandi");
            onClose();
          }
        } else {
          const res = await createTeacherAction(payload);
          if ("error" in res) setError(res.error);
          else setLinkPath(res.path);
        }
      } catch (e) {
        setError(actionErrorMessage(e));
      }
    });
  }

  if (linkPath) {
    return (
      <LinkDialog
        success
        title={`${fullName.trim()} qo'shildi`}
        subtitle={email.trim()}
        path={linkPath}
        onClose={onClose}
      />
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{teacher ? "O'qituvchini tahrirlash" : "Yangi o'qituvchi"}</DialogTitle>
          {!teacher && (
            <DialogDescription>
              Saqlangach parol o&apos;rnatish havolasi ko&apos;rsatiladi — uni o&apos;qituvchiga yuborasiz.
            </DialogDescription>
          )}
        </DialogHeader>
        <form
          id="teacher-form"
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSave) onSave();
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="teacher-name">To&apos;liq ism</Label>
            <Input
              id="teacher-name"
              autoComplete="off"
              className="h-11 sm:h-9"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Masalan: Dilnoza Karimova"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="teacher-email">Email</Label>
            <Input
              id="teacher-email"
              type="email"
              autoComplete="off"
              className="h-11 sm:h-9"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="ism@maktab.uz"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="teacher-tg">
              Telegram ID <span className="font-normal text-ink3">(ixtiyoriy)</span>
            </Label>
            <Input
              id="teacher-tg"
              inputMode="numeric"
              autoComplete="off"
              className="mono h-11 sm:h-9"
              value={telegramId}
              onChange={(e) => setTelegramId(e.target.value)}
              placeholder="Masalan: 123456789"
            />
            <span className="subtle text-[12px]">Telegram Mini App orqali kirish uchun.</span>
          </div>
          {error && (
            <p role="alert" className="rounded-lg bg-err-soft px-3 py-2 text-[13px] text-err">
              {error}
            </p>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isPending}>
            Bekor qilish
          </Button>
          <Button type="submit" form="teacher-form" disabled={!canSave}>
            {isPending && <span className="spin" aria-hidden />}
            {isPending ? "Saqlanmoqda…" : teacher ? "Saqlash" : "Qo'shish"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Shows the one-time link once, with a copy button (Grafit board F). */
function LinkDialog({
  title,
  subtitle,
  path,
  success = false,
  onClose,
}: {
  title: string;
  subtitle?: string;
  path: string;
  success?: boolean;
  onClose: () => void;
}) {
  const url = `${window.location.origin}${path}`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(t);
  }, [copied]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <span
            className={cn(
              "flex size-10 items-center justify-center rounded-[10px]",
              success ? "bg-ok-soft text-ok" : "bg-acc-soft text-acc-ink"
            )}
            aria-hidden
          >
            {success ? <CheckCircle2 className="size-5" /> : <KeyRound className="size-5" />}
          </span>
          <DialogTitle>{title}</DialogTitle>
          {subtitle && <p className="mono subtle text-[12.5px]">{subtitle}</p>}
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <p className="muted text-[13.5px]">
            Havolani o&apos;qituvchiga yuboring. U 24 soat amal qiladi va faqat bir marta ishlaydi.
            Bu oyna yopilgach havola qayta ko&apos;rsatilmaydi.
          </p>
          <div
            className={cn(
              "flex flex-col gap-2 rounded-lg border p-1.5 sm:flex-row sm:items-center",
              copied
                ? "border-[color-mix(in_oklab,var(--g-ok)_45%,transparent)] bg-ok-soft"
                : "border-line2 bg-bg"
            )}
          >
            <input
              ref={inputRef}
              readOnly
              value={url}
              aria-label="Bir martalik havola"
              onFocus={(e) => e.target.select()}
              className="mono h-11 min-w-0 flex-1 truncate bg-transparent px-2 text-base text-ink outline-none sm:h-8 sm:text-[12.5px]"
            />
            <Button
              type="button"
              variant="outline"
              className={cn("h-11 sm:h-8", copied && "text-ok hover:text-ok")}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(url);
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
          </div>
          {success && (
            <p className="subtle flex flex-wrap items-center gap-1.5 text-[12px]">
              Holat:
              <span className="chip w">
                <span className="dot" aria-hidden />
                Parol kutilmoqda
              </span>
            </p>
          )}
        </div>
        <DialogFooter>
          <Button onClick={onClose}>Tayyor</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
