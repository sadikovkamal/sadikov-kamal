"use client";

import { Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SlugField } from "@/components/slug-field";
import {
  createAgeCategoryAction,
  updateAgeCategoryAction,
  deleteAgeCategoryAction,
} from "./_actions";
import { toast } from "@/components/toast";
import { actionErrorMessage } from "@/components/action-error";

export interface AgeCategoryShape {
  id: string;
  code: string;
  name: string;
  description: string | null;
  slug?: string | null;
}

export function AgeCategoryEditDialog({
  mode,
  category,
  onClose,
  onRequestDelete,
}: {
  mode: "create" | "edit";
  category?: AgeCategoryShape;
  onClose: () => void;
  /** Admins: open the delete dialog with the exact counts instead of the inline confirm. */
  onRequestDelete?: () => void;
}) {
  const [name, setName] = useState(category?.name ?? "");
  const [description, setDescription] = useState(category?.description ?? "");
  const [slug, setSlug] = useState(category?.slug ?? "");
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isPending, startTransition] = useTransition();

  function onSave(e?: React.FormEvent) {
    e?.preventDefault();
    if (isPending || name.trim().length === 0) return;
    setError(null);
    const payload = {
      name: name.trim(),
      description: description.trim() || null,
      slug: slug.trim(),
    };
    startTransition(async () => {
      try {
        const res =
          mode === "create"
            ? await createAgeCategoryAction(payload)
            : await updateAgeCategoryAction(category!.id, payload);
        if ("error" in res) setError(res.error);
        else {
          toast("Yosh toifasi saqlandi");
          onClose();
        }
      } catch (e) {
        setError(actionErrorMessage(e));
      }
    });
  }

  function onDelete() {
    if (!category) return;
    setError(null);
    startTransition(async () => {
      try {
        const res = await deleteAgeCategoryAction(category.id);
        if ("error" in res) setError(res.error);
        else {
          toast("Yosh toifasi o'chirildi");
          onClose();
        }
      } catch (e) {
        setError(actionErrorMessage(e));
      }
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !isPending && onClose()}>
      <DialogContent className="sm:max-w-md" showCloseButton={!isPending}>
        <form onSubmit={onSave} className="contents" aria-busy={isPending}>
          <DialogHeader>
            <DialogTitle>
              {mode === "create" ? "Yangi yosh toifasi" : "Yosh toifasini tahrirlash"}
            </DialogTitle>
            {mode === "edit" && category && (
              <p className="mono text-[12px] text-ink3">{category.code}</p>
            )}
          </DialogHeader>
          <fieldset disabled={isPending} className="flex min-w-0 flex-col gap-3.5 disabled:opacity-60">
            {error && (
              <p
                role="alert"
                className="flex gap-2.5 rounded-lg border border-err/30 bg-err-soft px-3 py-2.5 text-[13px] text-err"
              >
                <b aria-hidden>!</b>
                <span>{error}</span>
              </p>
            )}
            <div className="lbl">
              <label htmlFor="age-cat-name">Nomi</label>
              <Input
                id="age-cat-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Masalan: Talaba, 8-sinf, Professional"
                autoFocus={mode === "create"}
                aria-invalid={!!error || undefined}
                className={error ? "shake h-11 sm:h-9" : "h-11 sm:h-9"}
              />
            </div>
            <SlugField id="age-cat-slug" value={slug} onChange={setSlug} placeholder="Masalan: 9sinf" />
            <div className="lbl">
              <label htmlFor="age-cat-desc">
                Ta&apos;rifi <span className="font-normal text-ink3">· ixtiyoriy</span>
              </label>
              <Textarea
                id="age-cat-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
              />
            </div>
          </fieldset>
          <DialogFooter>
            {mode === "edit" &&
              (confirmDelete ? (
                <span className="flex items-center gap-2 sm:mr-auto">
                  <button
                    type="button"
                    className="btn dd max-sm:h-11 max-sm:flex-1"
                    onClick={onDelete}
                    disabled={isPending}
                  >
                    Ha, o&apos;chirish
                  </button>
                  <button
                    type="button"
                    className="btn g max-sm:h-11"
                    onClick={() => setConfirmDelete(false)}
                    disabled={isPending}
                  >
                    Yo&apos;q
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  className="btn d sm:mr-auto"
                  onClick={() => (onRequestDelete ? onRequestDelete() : setConfirmDelete(true))}
                  disabled={isPending}
                >
                  <Trash2 aria-hidden />
                  O&apos;chirish
                </button>
              ))}
            <button type="button" className="btn" onClick={onClose} disabled={isPending}>
              Bekor qilish
            </button>
            <button
              type="submit"
              className="btn p min-w-28"
              disabled={isPending || name.trim().length === 0}
            >
              {isPending && <span className="spin border-white/35 border-t-white" aria-hidden />}
              {isPending ? "Saqlanmoqda" : mode === "create" ? "Yaratish" : "Saqlash"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
