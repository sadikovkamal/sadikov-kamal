"use client";

import { useState, useTransition } from "react";
import dynamic from "next/dynamic";
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  createSolutionAction,
  updateSolutionAction,
  deleteSolutionAction,
  reorderSolutionsAction,
  type SolutionActionResult,
} from "../_solution-actions";
import { isReadOnlyError, READ_ONLY_MESSAGE } from "@/lib/auth/read-only";

// Same lazy, client-only load as the problem form (MathLive/TipTap).
const ProblemBodyEditor = dynamic(
  () =>
    import("@/components/problem-body-editor").then(
      (m) => m.ProblemBodyEditor
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex min-h-[240px] items-center justify-center gap-2.5 rounded-[12px] border border-line bg-bg text-[13px] text-ink3">
        <span className="spin" aria-hidden />
        Muharrir yuklanmoqda…
      </div>
    ),
  }
);

interface EditorTarget {
  /** Problem P####### code (actions + revalidation). */
  code: string;
  /** R2 folder for inline images: `problems/<problem uuid>`. */
  uploadPrefix: string;
  r2PublicUrl: string;
}

/** "Yechim qo'shish" button + editor dialog. */
export function AddSolutionButton(props: EditorTarget) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="btn sm h-11 sm:h-[30px]"
        onClick={() => setOpen(true)}
      >
        <Plus aria-hidden />
        {"Yechim qo'shish"}
      </button>
      {open && (
        <SolutionEditorDialog
          {...props}
          title="Yangi yechim"
          initial=""
          save={(md) => createSolutionAction(props.code, md)}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/** Reorder / edit / delete controls in a solution card header. */
export function SolutionCardActions({
  solutionId,
  bodyMd,
  orderedIds,
  ...target
}: EditorTarget & {
  solutionId: string;
  bodyMd: string;
  /** All of the problem's solution ids in display order. */
  orderedIds: string[];
}) {
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const index = orderedIds.indexOf(solutionId);

  function run(action: () => Promise<SolutionActionResult>) {
    setError(null);
    startTransition(async () => {
      const res = await action();
      if (res?.error) setError(res.error);
      else setDeleting(false);
    });
  }

  function move(delta: -1 | 1) {
    const next = [...orderedIds];
    [next[index], next[index + delta]] = [next[index + delta]!, next[index]!];
    run(() => reorderSolutionsAction(target.code, next));
  }

  const iconBtn = "btn sm g ic h-11 w-11 sm:h-[30px] sm:w-[30px]";
  return (
    <div className="flex shrink-0 items-center gap-0.5">
      {error && (
        <span role="alert" className="mr-1 max-w-[180px] truncate text-[12px] text-err" title={error}>
          {error}
        </span>
      )}
      <button
        type="button"
        className={iconBtn}
        aria-label="Yuqoriga"
        disabled={isPending || index <= 0}
        onClick={() => move(-1)}
      >
        <ArrowUp aria-hidden />
      </button>
      <button
        type="button"
        className={iconBtn}
        aria-label="Pastga"
        disabled={isPending || index >= orderedIds.length - 1}
        onClick={() => move(1)}
      >
        <ArrowDown aria-hidden />
      </button>
      <button
        type="button"
        className="btn sm g h-11 min-w-11 px-2.5 sm:h-[30px] sm:min-w-0"
        aria-label="Tahrirlash"
        disabled={isPending}
        onClick={() => setEditing(true)}
      >
        <Pencil aria-hidden />
        <span className="hidden sm:inline">Tahrirlash</span>
      </button>
      <button
        type="button"
        className="btn sm g h-11 min-w-11 px-2.5 text-err hover:text-err sm:h-[30px] sm:min-w-0"
        aria-label="O'chirish"
        disabled={isPending}
        onClick={() => setDeleting(true)}
      >
        <Trash2 aria-hidden />
        <span className="hidden sm:inline">O&apos;chirish</span>
      </button>

      {editing && (
        <SolutionEditorDialog
          {...target}
          title={`${index + 1}-yechimni tahrirlash`}
          initial={bodyMd}
          save={(md) => updateSolutionAction(target.code, solutionId, md)}
          onClose={() => setEditing(false)}
        />
      )}

      <Dialog open={deleting} onOpenChange={setDeleting}>
        <DialogContent role="alertdialog" className="sm:max-w-md">
          <span
            className="flex size-10 items-center justify-center rounded-[10px] bg-err-soft text-err"
            aria-hidden
          >
            <Trash2 className="size-5" />
          </span>
          <DialogHeader>
            <DialogTitle>{`${index + 1}-yechimni o'chirasizmi?`}</DialogTitle>
            <DialogDescription>
              {"Bu amal qaytarib bo'lmaydi. Yechim matni va uning rasmlari o'chiriladi."}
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
              onClick={() => setDeleting(false)}
              disabled={isPending}
            >
              Bekor qilish
            </button>
            <button
              type="button"
              className="btn dd"
              disabled={isPending}
              onClick={() =>
                run(() => deleteSolutionAction(target.code, solutionId))
              }
            >
              {isPending && <span className="spin" aria-hidden />}
              {isPending ? "O'chirilmoqda…" : "Ha, o'chirish"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Editor dialog shared by add and edit; mounted only while open. */
function SolutionEditorDialog({
  title,
  initial,
  save,
  onClose,
  uploadPrefix,
  r2PublicUrl,
}: EditorTarget & {
  title: string;
  initial: string;
  save: (bodyMd: string) => Promise<SolutionActionResult>;
  onClose: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function onSave() {
    if (!value.trim()) {
      setError("Yechim matni bo'sh bo'lmasligi kerak");
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        const res = await save(value);
        if (res?.error) setError(res.error);
        else onClose();
      } catch (e) {
        setError(
          isReadOnlyError(e)
            ? READ_ONLY_MESSAGE
            : e instanceof Error
              ? e.message
              : "Saqlab bo'lmadi"
        );
      }
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !isPending && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <ProblemBodyEditor
          value={value}
          onChange={setValue}
          uploadPrefix={uploadPrefix}
          r2PublicUrl={r2PublicUrl}
          minHeight="240px"
        />
        <DialogFooter className="sm:items-center">
          {error && (
            <p role="alert" className="text-[13px] text-err sm:mr-auto">
              {error}
            </p>
          )}
          <Button variant="ghost" onClick={onClose} disabled={isPending}>
            Bekor qilish
          </Button>
          <Button onClick={onSave} disabled={isPending}>
            {isPending && <span className="spin" aria-hidden />}
            {isPending ? "Saqlanmoqda…" : "Saqlash"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
