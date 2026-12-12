"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Trash2, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/toast";
import { actionErrorMessage } from "@/components/action-error";
import { cn } from "@/lib/utils";
import type { DeletePlan, TaxonomyKind } from "@/lib/taxonomy/delete";
import {
  deleteTaxonomyAction,
  previewTaxonomyDeleteAction,
  previewTaxonomyDeleteAllAction,
} from "./taxonomy-delete-actions";

/** Words of one taxonomy page, for the dialogs' text. */
export interface TaxonomyWords {
  kind: TaxonomyKind;
  /** "mavzu" */
  one: string;
  /** Typed to confirm "Hammasini o'chirish": the page's name, "mavzular". */
  allWord: string;
  /** Has a tree (topics, sources) — the two choices make sense. */
  nested: boolean;
}

/** Same words as DELETE_ALL_WORD in src/lib/taxonomy/delete.ts (server-only). */
export const TAXONOMY_WORDS: Record<TaxonomyKind, TaxonomyWords> = {
  topics: { kind: "topics", one: "mavzu", allWord: "mavzular", nested: true },
  sources: { kind: "sources", one: "manba", allWord: "manbalar", nested: true },
  age_categories: { kind: "age_categories", one: "yosh toifasi", allWord: "yosh toifalari", nested: false },
};

function resultText(p: DeletePlan): string {
  const parts = [`${p.nodes} ta tugun o'chirildi`, `${p.problems} ta masala bog'lanishi uzildi`];
  if (p.tests > 0) parts.push(`${p.tests} ta test bog'lanishi uzildi`);
  if (p.lifted > 0) parts.push(`${p.lifted} ta ichki tugun yuqoriga chiqdi`);
  return parts.join(", ");
}

function Links({ plan }: { plan: DeletePlan }) {
  if (plan.problems === 0 && plan.tests === 0) {
    return <>Bog&apos;langan masala yoki test yo&apos;q.</>;
  }
  return (
    <>
      <b className="text-ink">{plan.problems}</b> ta masala va <b className="text-ink">{plan.tests}</b> ta test
      bog&apos;lanishsiz qoladi (o&apos;zlari o&apos;chmaydi).
    </>
  );
}

/**
 * Delete one node or a selection. Two choices for trees: lift the
 * children (default) or take the whole branch; each shows its exact
 * counts, computed on the server for the current data.
 */
export function TaxonomyDeleteDialog({
  words,
  ids,
  title,
  onClose,
  onDone,
}: {
  words: TaxonomyWords;
  ids: string[];
  /** "«Algebra»" or "5 ta belgilangan mavzu". */
  title: string;
  onClose: () => void;
  onDone?: () => void;
}) {
  const [preview, setPreview] = useState<{ lift: DeletePlan; branch: DeletePlan } | null>(null);
  const [mode, setMode] = useState<"lift" | "branch">("lift");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const key = ids.join(",");

  useEffect(() => {
    let live = true;
    previewTaxonomyDeleteAction(words.kind, key.split(","))
      .then((r) => {
        if (!live) return;
        if ("error" in r) setError(r.error);
        else setPreview(r);
      })
      .catch((e) => live && setError(actionErrorMessage(e)));
    return () => {
      live = false;
    };
  }, [words.kind, key]);

  const many = ids.length > 1;
  const plan = preview ? (words.nested ? preview[mode] : preview.lift) : null;

  function confirm() {
    setError(null);
    startTransition(async () => {
      try {
        const r = await deleteTaxonomyAction({ kind: words.kind, mode: words.nested ? mode : "lift", ids });
        if ("error" in r) {
          setError(r.error);
          return;
        }
        toast(resultText(r.plan));
        onDone?.();
        onClose();
      } catch (e) {
        setError(actionErrorMessage(e));
      }
    });
  }

  const option = (value: "lift" | "branch", label: string, hint: React.ReactNode) => (
    <label
      className={cn(
        "flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 text-[13px]",
        mode === value ? "border-acc bg-acc-soft" : "border-line"
      )}
    >
      <input
        type="radio"
        name="taxonomy-delete-mode"
        className="mt-1"
        checked={mode === value}
        disabled={isPending}
        onChange={() => setMode(value)}
      />
      <span className="flex flex-col gap-0.5">
        <span className="font-medium text-ink">{label}</span>
        <span className="text-[12.5px] text-ink2">{hint}</span>
      </span>
    </label>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && !isPending && onClose()}>
      <DialogContent className="sm:max-w-lg" showCloseButton={!isPending}>
        <DialogHeader>
          <DialogTitle>O&apos;chirish: {title}</DialogTitle>
          <DialogDescription>Masala va testlar o&apos;chmaydi — faqat bu tugunlarga bog&apos;lanishi uziladi.</DialogDescription>
        </DialogHeader>

        {!preview && !error && (
          <p className="flex items-center gap-2 text-[13px] text-ink3" role="status">
            <span className="spin" aria-hidden /> Hisoblanmoqda…
          </p>
        )}

        {preview && words.nested && (
          <fieldset className="flex flex-col gap-2" disabled={isPending}>
            <legend className="sr-only">O&apos;chirish usuli</legend>
            {option(
              "lift",
              many ? "Faqat belgilanganlar (bolalari yuqoriga chiqadi)" : "Faqat shu tugun (bolalari yuqoriga chiqadi)",
              <>
                <b className="text-ink">{preview.lift.nodes}</b> ta {words.one} o&apos;chadi
                {preview.lift.lifted > 0 && (
                  <>
                    , <b className="text-ink">{preview.lift.lifted}</b> ta ichki {words.one} bir daraja yuqoriga chiqadi
                  </>
                )}
                . <Links plan={preview.lift} />
              </>
            )}
            {option(
              "branch",
              many ? "Belgilanganlar va ichidagi hammasi" : "Shu tugun va ichidagi hammasi",
              <>
                Jami <b className="text-ink">{preview.branch.nodes}</b> ta {words.one} o&apos;chadi
                {preview.branch.descendants > 0 && (
                  <>
                    {" "}
                    (shundan <b className="text-ink">{preview.branch.descendants}</b> tasi ichki)
                  </>
                )}
                . <Links plan={preview.branch} />
              </>
            )}
          </fieldset>
        )}

        {preview && !words.nested && plan && (
          <p className="rounded-lg border border-line px-3 py-2.5 text-[13px] text-ink2">
            <b className="text-ink">{plan.nodes}</b> ta {words.one} o&apos;chadi. <Links plan={plan} />
          </p>
        )}

        {error && (
          <p role="alert" className="rounded-lg border border-err/30 bg-err-soft px-3 py-2 text-[13px] text-err">
            {error}
          </p>
        )}

        <DialogFooter>
          <button type="button" className="btn" onClick={onClose} disabled={isPending}>
            Bekor qilish
          </button>
          <button type="button" className="btn dd min-w-28" onClick={confirm} disabled={isPending || !plan || plan.nodes === 0}>
            {isPending ? <span className="spin border-white/35 border-t-white" aria-hidden /> : <Trash2 aria-hidden />}
            {isPending ? "O'chirilmoqda" : `O'chirish${plan ? ` (${plan.nodes})` : ""}`}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** "Hammasini o'chirish": the admin types the page's name to confirm. */
export function TaxonomyDeleteAllDialog({
  words,
  onClose,
  onDone,
}: {
  words: TaxonomyWords;
  onClose: () => void;
  onDone?: () => void;
}) {
  const [plan, setPlan] = useState<DeletePlan | null>(null);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    let live = true;
    previewTaxonomyDeleteAllAction(words.kind)
      .then((r) => live && ("error" in r ? setError(r.error) : setPlan(r.plan)))
      .catch((e) => live && setError(actionErrorMessage(e)));
    return () => {
      live = false;
    };
  }, [words.kind]);

  const ok = typed.trim().toLowerCase() === words.allWord;

  function confirm() {
    setError(null);
    startTransition(async () => {
      try {
        const r = await deleteTaxonomyAction({ kind: words.kind, mode: "all", confirm: typed });
        if ("error" in r) {
          setError(r.error);
          return;
        }
        toast(resultText(r.plan));
        onDone?.();
        onClose();
      } catch (e) {
        setError(actionErrorMessage(e));
      }
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !isPending && onClose()}>
      <DialogContent className="sm:max-w-md" showCloseButton={!isPending}>
        <DialogHeader>
          <DialogTitle>Barcha {words.allWord}ni o&apos;chirish</DialogTitle>
          <DialogDescription>Bu amalni qaytarib bo&apos;lmaydi. Masala va testlar o&apos;chmaydi.</DialogDescription>
        </DialogHeader>
        {!plan && !error && (
          <p className="flex items-center gap-2 text-[13px] text-ink3" role="status">
            <span className="spin" aria-hidden /> Hisoblanmoqda…
          </p>
        )}
        {plan && (
          <p className="rounded-lg border border-err/30 bg-err-soft px-3 py-2.5 text-[13px] text-ink2">
            <b className="text-ink">{plan.nodes}</b> ta {words.one} o&apos;chadi. <Links plan={plan} />
          </p>
        )}
        <div className="lbl">
          <label htmlFor="taxonomy-delete-all-confirm">
            Tasdiqlash uchun <b className="text-ink">{words.allWord}</b> deb yozing
          </label>
          <Input
            id="taxonomy-delete-all-confirm"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            disabled={isPending}
            className="h-11 sm:h-9"
          />
        </div>
        {error && (
          <p role="alert" className="rounded-lg border border-err/30 bg-err-soft px-3 py-2 text-[13px] text-err">
            {error}
          </p>
        )}
        <DialogFooter>
          <button type="button" className="btn" onClick={onClose} disabled={isPending}>
            Bekor qilish
          </button>
          <button
            type="button"
            className="btn dd min-w-28"
            onClick={confirm}
            disabled={isPending || !ok || !plan || plan.nodes === 0}
          >
            {isPending ? <span className="spin border-white/35 border-t-white" aria-hidden /> : <Trash2 aria-hidden />}
            {isPending ? "O'chirilmoqda" : "Hammasini o'chirish"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Checkbox with an indeterminate state (some, not all, selected). */
export function SelectCheckbox({
  checked,
  indeterminate = false,
  onChange,
  label,
  className,
}: {
  checked: boolean;
  indeterminate?: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate && !checked;
  }, [indeterminate, checked]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      onClick={(e) => e.stopPropagation()}
      className={cn("size-4 shrink-0 cursor-pointer accent-[var(--g-acc)]", className)}
    />
  );
}

/** The bar shown while some nodes are selected. */
export function SelectionBar({
  count,
  noun,
  onDelete,
  onClear,
}: {
  count: number;
  noun: string;
  onDelete: () => void;
  onClear: () => void;
}) {
  if (count === 0) return null;
  return (
    <div
      className="sticky top-2 z-20 flex flex-wrap items-center gap-2 rounded-[12px] border border-line2 bg-s2 px-3 py-2 shadow-sm"
      role="region"
      aria-label="Belgilanganlar"
    >
      <span className="text-[13px] text-ink">
        <b className="mono tnum">{count}</b> ta {noun} belgilandi
      </span>
      <button type="button" className="btn sm dd ml-auto max-sm:h-11" onClick={onDelete}>
        <Trash2 aria-hidden />
        O&apos;chirish
      </button>
      <button type="button" className="btn sm g max-sm:h-11" onClick={onClear}>
        <X aria-hidden />
        Bekor qilish
      </button>
    </div>
  );
}
