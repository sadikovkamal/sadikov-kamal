"use client";

import { actionErrorMessage } from "@/components/action-error";
import { toast } from "@/components/toast";
import { useState, useTransition } from "react";
import { Hash, Library, Tags, Wrench, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FilterPopover, type FilterOption } from "./filters";
import { bulkUpdateProblemsAction } from "./_actions";
import { useSelection } from "./_selection-context";

/**
 * Bulk edit modal — applies one or more shared field updates across the
 * currently selected problems.
 *
 * Each field starts empty; only fields with at least one pick are sent
 * to the server. Source is single-select (a problem has exactly one
 * source); the FilterPopover's toggle semantics are wrapped so clicking
 * a new option replaces the current pick. Age categories and topics are
 * multi-select; the server replaces the existing junction rows on every
 * selected problem with the picked set (see bulkUpdateProblemsTx).
 *
 * The "O'zgartirish" button stays disabled until at least one field is
 * touched and there is no in-flight request.
 */
export function BulkEditDialog({
  open,
  onOpenChange,
  sourcesAvailable,
  ageCategoriesAvailable,
  topicsAvailable,
  methodsAvailable,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sourcesAvailable: FilterOption[];
  ageCategoriesAvailable: FilterOption[];
  topicsAvailable: FilterOption[];
  methodsAvailable: FilterOption[];
  onSuccess: () => void;
}) {
  // Selection comes from the layout-scoped context so we don't have to
  // thread `problemIds` from every call-site. On save we clear the
  // selection via the same hook — the parent's `onSuccess` only needs
  // to handle the data refresh.
  const { selected, clear } = useSelection();
  const problemIds = Array.from(selected);
  const [sourceId, setSourceId] = useState<string | undefined>(undefined);
  const [ageCategoryIds, setAgeCategoryIds] = useState<string[]>([]);
  const [topicIds, setTopicIds] = useState<string[]>([]);
  const [methodIds, setMethodIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function reset() {
    setSourceId(undefined);
    setAgeCategoryIds([]);
    setTopicIds([]);
    setMethodIds([]);
    setError(null);
  }

  function close() {
    if (isPending) return;
    reset();
    onOpenChange(false);
  }

  // Wrap FilterPopover's toggle into single-select for the source field.
  // FilterPopover returns the new selection array after a click; for our
  // purposes "the newest pick" replaces the current one, and clicking
  // the already-selected source clears it.
  function handleSourceChange(newIds: string[]) {
    const prev = sourceId ? [sourceId] : [];
    const added = newIds.find((id) => !prev.includes(id));
    setSourceId(added ?? undefined);
  }

  const hasAnyChange =
    sourceId !== undefined ||
    ageCategoryIds.length > 0 ||
    topicIds.length > 0 ||
    methodIds.length > 0;

  function onSubmit() {
    if (!hasAnyChange) return;
    setError(null);
    const payload: {
      ids: string[];
      sourceId?: string;
      ageCategoryIds?: string[];
      topicIds?: string[];
      methodIds?: string[];
    } = { ids: problemIds };
    if (sourceId) payload.sourceId = sourceId;
    if (ageCategoryIds.length > 0) payload.ageCategoryIds = ageCategoryIds;
    if (topicIds.length > 0) payload.topicIds = topicIds;
    if (methodIds.length > 0) payload.methodIds = methodIds;

    startTransition(async () => {
      let res;
      try {
        res = await bulkUpdateProblemsAction(payload);
      } catch (e) {
        setError(actionErrorMessage(e));
        return;
      }
      if (res && "error" in res) {
        setError(res.error);
        return;
      }
      toast(`${problemIds.length} ta masala yangilandi`);
      reset();
      onOpenChange(false);
      // The bulk-edit targets still exist; we just clear the ticks so
      // the toolbar collapses and the user starts the next operation
      // from a clean slate (matches the pre-context behaviour).
      clear();
      onSuccess();
    });
  }

  const changedCount =
    (sourceId !== undefined ? 1 : 0) +
    (ageCategoryIds.length > 0 ? 1 : 0) +
    (topicIds.length > 0 ? 1 : 0) +
    (methodIds.length > 0 ? 1 : 0);

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) close();
        else onOpenChange(o);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            <span className="mono tnum">{problemIds.length}</span> ta masalani
            tahrirlash
          </DialogTitle>
          <DialogDescription>
            Faqat o&apos;zgartirgan maydonlaringiz qo&apos;llanadi. Bo&apos;sh
            qoldirilganlari tegmaydi.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <Field
            label="Manba"
            changed={sourceId !== undefined}
            hint="Tanlangan barcha masalalar uchun manba almashtiriladi."
            picked={pickedNames(sourcesAvailable, sourceId ? [sourceId] : [])}
            onRemove={() => setSourceId(undefined)}
          >
            <FilterPopover
              label="Manba tanlang"
              icon={<Library className="size-3.5" aria-hidden />}
              count={sourceId ? 1 : 0}
              options={sourcesAvailable}
              selected={sourceId ? [sourceId] : []}
              onChange={handleSourceChange}
              mode="leaf-only"
            />
          </Field>

          <Field
            label="Yosh toifasi"
            changed={ageCategoryIds.length > 0}
            hint="Mavjud yosh toifalari ushbu ro'yxat bilan almashtiriladi."
            picked={pickedNames(ageCategoriesAvailable, ageCategoryIds)}
            onRemove={(id) =>
              setAgeCategoryIds((ids) => ids.filter((x) => x !== id))
            }
          >
            <FilterPopover
              label="Yosh toifasi tanlang"
              icon={<Hash className="size-3.5" aria-hidden />}
              count={ageCategoryIds.length}
              options={ageCategoriesAvailable}
              selected={ageCategoryIds}
              onChange={setAgeCategoryIds}
            />
          </Field>

          <Field
            label="Mavzular"
            changed={topicIds.length > 0}
            hint="Mavjud mavzular ushbu ro'yxat bilan almashtiriladi."
            picked={pickedNames(topicsAvailable, topicIds)}
            onRemove={(id) => setTopicIds((ids) => ids.filter((x) => x !== id))}
          >
            <FilterPopover
              label="Mavzu tanlang"
              icon={<Tags className="size-3.5" aria-hidden />}
              count={topicIds.length}
              options={topicsAvailable}
              selected={topicIds}
              onChange={setTopicIds}
              mode="leaf-only"
            />
          </Field>

          <Field
            label="Metodlar"
            changed={methodIds.length > 0}
            hint="Mavjud metodlar ushbu ro'yxat bilan almashtiriladi."
            picked={pickedNames(methodsAvailable, methodIds)}
            onRemove={(id) =>
              setMethodIds((ids) => ids.filter((x) => x !== id))
            }
          >
            <FilterPopover
              label="Metod tanlang"
              icon={<Wrench className="size-3.5" aria-hidden />}
              count={methodIds.length}
              options={methodsAvailable}
              selected={methodIds}
              onChange={setMethodIds}
              mode="leaf-only"
            />
          </Field>
        </div>

        {error && (
          <p role="alert" className="text-[13px] leading-relaxed text-err">
            {error}
          </p>
        )}

        <DialogFooter className="sm:items-center">
          <span className="subtle hidden text-[12.5px] sm:mr-auto sm:block">
            {changedCount > 0
              ? `${changedCount} maydon o'zgaradi`
              : "Hech narsa o'zgarmaydi"}
          </span>
          <Button variant="outline" onClick={close} disabled={isPending}>
            Bekor qilish
          </Button>
          <Button onClick={onSubmit} disabled={!hasAnyChange || isPending}>
            {isPending && <span className="spin" aria-hidden />}
            {isPending
              ? "Saqlanmoqda…"
              : `${problemIds.length} tasiga qo'llash`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function pickedNames(
  options: FilterOption[],
  ids: string[]
): Array<{ id: string; name: string }> {
  if (ids.length === 0) return [];
  const byId = new Map(options.map((o) => [o.id, o.name]));
  return ids.map((id) => ({ id, name: byId.get(id) ?? id }));
}

function Field({
  label,
  hint,
  changed,
  picked,
  onRemove,
  children,
}: {
  label: string;
  hint: string;
  changed: boolean;
  picked: Array<{ id: string; name: string }>;
  onRemove: (id: string) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="lbl">{label}</span>
        {changed ? (
          <span className="chip a text-[11px]">o&apos;zgaradi</span>
        ) : (
          <span className="subtle text-[11.5px]">o&apos;zgarmaydi</span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {children}
        {picked.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => onRemove(p.id)}
            aria-label={`${p.name} — olib tashlash`}
            className="chip relative max-w-[220px] cursor-pointer gap-1 hover:text-ink after:absolute after:-inset-y-2.5 after:inset-x-0 sm:after:hidden"
          >
            <span className="truncate">{p.name}</span>
            <X className="size-3 shrink-0 opacity-70" aria-hidden />
          </button>
        ))}
      </div>
      <p className="subtle text-[12px] leading-relaxed">{hint}</p>
    </div>
  );
}
