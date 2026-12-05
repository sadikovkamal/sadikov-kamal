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
      <div className="rounded-xl ring-1 ring-foreground/10 bg-card p-4 min-h-[240px] text-muted-foreground text-sm">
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
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Plus data-icon="inline-start" />
        {"Yechim qo'shish"}
      </Button>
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

  return (
    <div className="flex items-center gap-1 shrink-0">
      {error && <span role="alert" className="text-xs text-destructive mr-1">{error}</span>}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Yuqoriga"
        disabled={isPending || index <= 0}
        onClick={() => move(-1)}
      >
        <ArrowUp />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Pastga"
        disabled={isPending || index >= orderedIds.length - 1}
        onClick={() => move(1)}
      >
        <ArrowDown />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Tahrirlash"
        disabled={isPending}
        onClick={() => setEditing(true)}
      >
        <Pencil />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="O'chirish"
        disabled={isPending}
        onClick={() => setDeleting(true)}
      >
        <Trash2 />
      </Button>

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
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{"Bu yechimni o'chirasizmi?"}</DialogTitle>
            <DialogDescription>
              {"Bu amal qaytarib bo'lmaydi. Yechim matni va uning rasmlari o'chiriladi."}
            </DialogDescription>
          </DialogHeader>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleting(false)}
              disabled={isPending}
            >
              Bekor qilish
            </Button>
            <Button
              variant="destructive"
              disabled={isPending}
              onClick={() =>
                run(() => deleteSolutionAction(target.code, solutionId))
              }
            >
              {isPending ? "O'chirilmoqda…" : "O'chirish"}
            </Button>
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
      <DialogContent className="sm:max-w-3xl max-h-[90dvh] overflow-y-auto">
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
        <DialogFooter className="items-center">
          {error && (
            <p role="alert" className="text-sm text-destructive mr-auto">{error}</p>
          )}
          <Button variant="ghost" onClick={onClose} disabled={isPending}>
            Bekor qilish
          </Button>
          <Button onClick={onSave} disabled={isPending}>
            {isPending ? "Saqlanmoqda…" : "Saqlash"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
