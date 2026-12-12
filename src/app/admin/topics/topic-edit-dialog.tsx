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
import { SlugField } from "@/components/slug-field";
import {
  createTopicAction,
  updateTopicAction,
  deleteTopicAction,
} from "./_actions";
import { toast } from "@/components/toast";
import { actionErrorMessage } from "@/components/action-error";

export interface TopicShape {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
  description: string | null;
  slug?: string | null;
}

export function TopicEditDialog({
  mode,
  topic,
  allTopics,
  onClose,
  onRequestDelete,
}: {
  mode: "create" | "edit";
  topic?: TopicShape;
  allTopics: TopicShape[];
  onClose: () => void;
  /** Admins: open the full delete dialog (lift / branch) instead of the inline confirm. */
  onRequestDelete?: () => void;
}) {
  const [name, setName] = useState(topic?.name ?? "");
  const [parentId, setParentId] = useState<string | null>(
    topic?.parentId ?? null
  );
  const [description, setDescription] = useState(topic?.description ?? "");
  const [slug, setSlug] = useState(topic?.slug ?? "");
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isPending, startTransition] = useTransition();

  // Block cycles: when editing, hide the topic itself and every descendant
  // from the parent picker. Without this, an admin could parent Algebra
  // under one of its own grandchildren and orphan the whole subtree.
  const blockedIds = useMemo(() => {
    if (!topic) return new Set<string>();
    const childrenByParent = new Map<string, string[]>();
    for (const t of allTopics) {
      if (t.parentId) {
        const arr = childrenByParent.get(t.parentId) ?? [];
        arr.push(t.id);
        childrenByParent.set(t.parentId, arr);
      }
    }
    const blocked = new Set<string>([topic.id]);
    const queue = [topic.id];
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
  }, [allTopics, topic]);

  // Hand the picker only the eligible options. The picker builds its own
  // tree, so we can pass a flat filtered list — no pre-flattening here.
  const parentOptions = useMemo(
    () =>
      allTopics
        .filter((t) => !blockedIds.has(t.id))
        .map((t) => ({ id: t.id, name: t.name, parentId: t.parentId })),
    [allTopics, blockedIds]
  );

  function onSave(e?: React.FormEvent) {
    e?.preventDefault();
    if (isPending || name.trim().length === 0) return;
    setError(null);
    const payload = {
      name: name.trim(),
      parentId,
      description: description.trim() || null,
      slug: slug.trim(),
    };
    startTransition(async () => {
      try {
        const res =
          mode === "create"
            ? await createTopicAction(payload)
            : await updateTopicAction(topic!.id, payload);
        if ("error" in res) {
          setError(res.error);
        } else {
          toast("Mavzu saqlandi");
          onClose();
        }
      } catch (e) {
        setError(actionErrorMessage(e));
      }
    });
  }

  function onDelete() {
    if (!topic) return;
    setError(null);
    startTransition(async () => {
      try {
        const res = await deleteTopicAction(topic.id);
        if ("error" in res) {
          setError(res.error);
        } else {
          toast("Mavzu o'chirildi");
          onClose();
        }
      } catch (e) {
        setError(actionErrorMessage(e));
      }
    });
  }

  // "Algebra › Tengsizliklar ›" — where the mavzu will sit in the tree.
  const parentTrail = useMemo(() => {
    const byId = new Map(allTopics.map((x) => [x.id, x]));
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
  }, [allTopics, parentId]);

  return (
    <Dialog open onOpenChange={(open) => !open && !isPending && onClose()}>
      <DialogContent className="sm:max-w-md" showCloseButton={!isPending}>
        <form onSubmit={onSave} className="contents" aria-busy={isPending}>
          <DialogHeader>
            <DialogTitle>{mode === "create" ? "Yangi mavzu" : "Mavzuni tahrirlash"}</DialogTitle>
            {mode === "edit" && topic && (
              <p className="mono text-[12px] text-ink3">{topic.code}</p>
            )}
          </DialogHeader>
          <fieldset disabled={isPending} className="flex min-w-0 flex-col gap-3.5 disabled:opacity-60">
            <div className="lbl">
              <label htmlFor="topic-name">Nomi</label>
              <Input
                id="topic-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Masalan: Tengsizliklar"
                autoFocus={mode === "create"}
                className="h-11 sm:h-9"
              />
            </div>
            <div className="lbl">
              <label htmlFor="topic-parent">Ota mavzu</label>
              <NestedParentPicker
                id="topic-parent"
                options={parentOptions}
                value={parentId}
                onChange={setParentId}
                noneLabel="Asosiy mavzu"
                searchPlaceholder="Mavzu qidirish…"
              />
            </div>
            <SlugField id="topic-slug" value={slug} onChange={setSlug} placeholder="Masalan: N1.5" />
            <div className="lbl">
              <label htmlFor="topic-desc">Ta&apos;rifi</label>
              <Textarea
                id="topic-desc"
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
