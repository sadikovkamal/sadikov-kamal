"use client";

import { useConfirm } from "@/components/confirm-dialog";
import { useState, useTransition } from "react";
import { Check, Copy, Eye, KeyRound, Pencil, Plus } from "lucide-react";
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
      <Button size="sm" onClick={() => setOpen(true)}>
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
  const [confirmDialog, ask] = useConfirm();

  function run(fn: () => Promise<{ error: string } | { success: true; path?: string } | void>) {
    setError(null);
    startTransition(async () => {
      const res = await fn();
      if (res && "error" in res) setError(res.error);
      else if (res && "path" in res && res.path) setLinkPath(res.path);
    });
  }

  return (
    <div className="flex items-center justify-end gap-1">
      {error && <span className="text-xs text-destructive mr-2">{error}</span>}
      {!teacher.disabled && (
        <Button
          variant="ghost"
          size="sm"
          disabled={isPending}
          onClick={() => run(() => startViewAsAction(teacher.id))}
          title="Faqat ko'rish rejimida ochish"
        >
          <Eye data-icon="inline-start" />
          Ko&apos;rish
        </Button>
      )}
      <Button
        variant="ghost"
        size="sm"
        disabled={isPending}
        onClick={() => setEditing(true)}
        aria-label={`${teacher.fullName}ni tahrirlash`}
      >
        <Pencil />
      </Button>
      {!teacher.disabled && (
        <Button
          variant="ghost"
          size="sm"
          disabled={isPending}
          onClick={() => run(() => resetTeacherPasswordAction(teacher.id))}
          title="Parolni tiklash havolasi"
        >
          <KeyRound data-icon="inline-start" />
          Parolni tiklash
        </Button>
      )}
      {!isSelf && (
        <Button
          variant={teacher.disabled ? "outline" : "ghost"}
          size="sm"
          disabled={isPending}
          onClick={async () => {
            if (
              !teacher.disabled &&
              !(await ask({
                title: `${teacher.fullName} bloklansinmi?`,
                description: "U tizimdan chiqariladi va qayta kira olmaydi. Masalalari va kurslari saqlanadi.",
                confirmLabel: "Bloklash",
              }))
            ) {
              return;
            }
            run(() => setTeacherDisabledAction(teacher.id, !teacher.disabled));
          }}
        >
          {teacher.disabled ? "Faollashtirish" : "Bloklash"}
        </Button>
      )}
      {confirmDialog}
      {editing && (
        <TeacherDialog teacher={teacher} onClose={() => setEditing(false)} />
      )}
      {linkPath && (
        <LinkDialog
          title="Parolni tiklash havolasi"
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

  function onSave() {
    setError(null);
    const payload = { fullName, email, telegramId };
    startTransition(async () => {
      if (teacher) {
        const res = await updateTeacherAction(teacher.id, payload);
        if ("error" in res) setError(res.error);
        else onClose();
      } else {
        const res = await createTeacherAction(payload);
        if ("error" in res) setError(res.error);
        else setLinkPath(res.path);
      }
    });
  }

  if (linkPath) {
    return (
      <LinkDialog
        title="O'qituvchi qo'shildi"
        path={linkPath}
        onClose={onClose}
      />
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {teacher ? "O'qituvchini tahrirlash" : "Yangi o'qituvchi"}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="teacher-name">Ism-familiya</Label>
            <Input
              id="teacher-name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="teacher-email">Email</Label>
            <Input
              id="teacher-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="teacher-tg">Telegram ID (ixtiyoriy)</Label>
            <Input
              id="teacher-tg"
              inputMode="numeric"
              value={telegramId}
              onChange={(e) => setTelegramId(e.target.value)}
              placeholder="Masalan: 123456789"
            />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isPending}>
            Bekor qilish
          </Button>
          <Button
            onClick={onSave}
            disabled={isPending || !fullName.trim() || !email.trim()}
          >
            {isPending ? "Saqlanmoqda…" : "Saqlash"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Shows the one-time link once, with a copy button. */
function LinkDialog({
  title,
  path,
  onClose,
}: {
  title: string;
  path: string;
  onClose: () => void;
}) {
  const url = `${window.location.origin}${path}`;
  const [copied, setCopied] = useState(false);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <p className="text-muted-foreground">
            Havolani o&apos;qituvchiga yuboring. U 48 soat amal qiladi va faqat
            bir marta ishlaydi. Bu oyna yopilgach havola qayta ko&apos;rsatilmaydi.
          </p>
          <div className="flex gap-2">
            <Input readOnly value={url} onFocus={(e) => e.target.select()} />
            <Button
              variant="outline"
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
          </div>
        </div>
        <DialogFooter>
          <Button onClick={onClose}>Yopish</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
