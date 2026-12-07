"use client";

import { Trash2 } from "lucide-react";
import { useMemo, useState, useTransition } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NestedParentPicker } from "@/components/nested-parent-picker";
import {
  createMethodAction,
  updateMethodAction,
  deleteMethodAction,
} from "./_actions";
import { toast } from "@/components/toast";
import { actionErrorMessage } from "@/components/action-error";

export interface MethodShape {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
  description: string | null;
}

export function MethodEditDialog({
  mode,
  method,
  allMethods,
  onClose,
}: {
  mode: "create" | "edit";
  method?: MethodShape;
  allMethods: MethodShape[];
  onClose: () => void;
}) {
  const [name, setName] = useState(method?.name ?? "");
  const [parentId, setParentId] = useState<string | null>(
    method?.parentId ?? null
  );
  const [description, setDescription] = useState(method?.description ?? "");
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isPending, startTransition] = useTransition();

  // Block cycles: when editing, hide the method itself and every descendant
  // from the parent picker (same rule as topics).
  const blockedIds = useMemo(() => {
    if (!method) return new Set<string>();
    const childrenByParent = new Map<string, string[]>();
    for (const m of allMethods) {
      if (m.parentId) {
        const arr = childrenByParent.get(m.parentId) ?? [];
        arr.push(m.id);
        childrenByParent.set(m.parentId, arr);
      }
    }
    const blocked = new Set<string>([method.id]);
    const queue = [method.id];
    while (queue.length) {
      const next = queue.shift()!;
      for (const childId of childrenByParent.get(next) ?? []) {
        if (!blocked.has(childId)) {
          blocked.add(childId);
          queue.push(childId);
        }
      }
    }
    return blocked;
  }, [allMethods, method]);

  const parentOptions = useMemo(
    () =>
      allMethods
        .filter((m) => !blockedIds.has(m.id))
        .map((m) => ({ id: m.id, name: m.name, parentId: m.parentId })),
    [allMethods, blockedIds]
  );

  function onSave(e?: React.FormEvent) {
    e?.preventDefault();
    if (isPending || name.trim().length === 0) return;
    setError(null);
    const payload = {
      name: name.trim(),
      parentId,
      description: description.trim() || null,
    };
    startTransition(async () => {
      try {
        const res =
          mode === "create"
            ? await createMethodAction(payload)
            : await updateMethodAction(method!.id, payload);
        if ("error" in res) {
          setError(res.error);
        } else {
          toast("Metod saqlandi");
          onClose();
        }
      } catch (e) {
        setError(actionErrorMessage(e));
      }
    });
  }

  function onDelete() {
    if (!method) return;
    setError(null);
    startTransition(async () => {
      try {
        const res = await deleteMethodAction(method.id);
        if ("error" in res) {
          setError(res.error);
        } else {
          toast("Metod o'chirildi");
          onClose();
        }
      } catch (e) {
        setError(actionErrorMessage(e));
      }
    });
  }

  // "Algebra › Tengsizliklar ›" — where the metod will sit in the tree.
  const parentTrail = useMemo(() => {
    const byId = new Map(allMethods.map((x) => [x.id, x]));
    const out: string[] = [];
    let cur = parentId;
    let guard = 0;
    while (cur && guard++ < 32) {
      const x = byId.get(cur);
      if (!x) break;
      out.unshift(x.name);
      cur = x.parentId;
    }
    return out;
  }, [allMethods, parentId]);

  return (
    <Dialog open onOpenChange={(open) => !open && !isPending && onClose()}>
      <DialogContent className="sm:max-w-md" showCloseButton={!isPending}>
        <form onSubmit={onSave} className="contents" aria-busy={isPending}>
          <DialogHeader>
            <DialogTitle>{mode === "create" ? "Yangi metod" : "Metodni tahrirlash"}</DialogTitle>
            {mode === "edit" && method && (
              <p className="mono text-[12px] text-ink3">{method.code}</p>
            )}
          </DialogHeader>
          <fieldset disabled={isPending} className="flex min-w-0 flex-col gap-3.5 disabled:opacity-60">
            <div className="lbl">
              <label htmlFor="method-name">Nomi</label>
              <Input
                id="method-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Masalan: Matematik induksiya"
                autoFocus={mode === "create"}
                className="h-11 sm:h-9"
              />
            </div>
            <div className="lbl">
              <label htmlFor="method-parent">Ota metod</label>
              <NestedParentPicker
                id="method-parent"
                options={parentOptions}
                value={parentId}
                onChange={setParentId}
                noneLabel="Asosiy metod"
                searchPlaceholder="Metod qidirish…"
              />
            </div>
            <div className="lbl">
              <label htmlFor="method-desc">Ta&apos;rifi</label>
              <Textarea
                id="method-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
              />
            </div>
            {mode === "create" && (
              <div className="flex items-center gap-2 text-[12.5px]">
                <span className="lbl">Kod</span>
                <span className="text-ink3">avtomatik beriladi</span>
              </div>
            )}
            {name.trim() && (
              <p className="rounded-lg border border-dashed border-line2 px-3 py-2.5 text-[12.5px] text-ink2">
                Daraxtda ko&apos;rinishi:{" "}
                {parentTrail.length > 0 && (
                  <span className="text-ink3">{parentTrail.join(" › ")} › </span>
                )}
                <b className="font-semibold text-ink">{name.trim()}</b>
              </p>
            )}
            {error && (
              <p role="alert" className="rounded-lg border border-err/30 bg-err-soft px-3 py-2 text-[13px] text-err">
                {error}
              </p>
            )}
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
                  onClick={() => setConfirmDelete(true)}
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
