"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { memo, useState, useTransition } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Globe,
  Lock,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  Settings2,
  Printer,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { cn, formatDate } from "@/lib/utils";
import { Code, EmptyState, StatusChip, TableScroll } from "@/components/grafit";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "@/components/toast";
import { actionErrorMessage } from "@/components/action-error";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { bulkDeleteProblemsAction } from "./_actions";
import { BulkEditDialog } from "./bulk-edit-dialog";
import { useSelection } from "./_selection-context";
import { VisibilitySwitch } from "../_components/visibility";
import { setVisibilityAction } from "../_actions/visibility";
import { BULK_OP_LIMIT, PRINT_LIMIT } from "./_constants";
import { PAGE_SIZE_OPTIONS } from "./_url-state";
import type { FilterOption } from "./filters";
import type { ProblemListResult } from "@/lib/problems/queries";

// The print dialog (dnd-kit, preview, DOCX download) is only needed after
// the user clicks "Chop etish": keep it out of the list's initial bundle.
const PrintDialog = dynamic(
  () => import("./print-dialog").then((m) => m.PrintDialog),
  { ssr: false },
);

export interface ProblemsListProps {
  rows: ProblemListResult["rows"];
  total: number;
  page: number;
  pageSize: number;
  /** Same dictionaries the filter bar gets — reused inside the bulk-edit
   *  dialog so admins pick from the identical pickers. */
  sourcesAvailable: FilterOption[];
  ageCategoriesAvailable: FilterOption[];
  topicsAvailable: FilterOption[];
  methodsAvailable: FilterOption[];
}

/**
 * Grafit problems list.
 *
 *   - ≥641px: `.tbl` table — checkbox · mono code · statement preview with
 *     taxonomy chips · source · date · solution status · row actions.
 *     Selected rows use `tr.sel` + a 2px accent edge.
 *   - ≤640px: the same rows as stacked cards (States board, 390px).
 *   - A floating `.pane` toolbar carries the bulk actions while anything
 *     is selected; on phones it sits above the bottom tab-bar.
 */
export function ProblemsList({
  rows,
  total,
  page,
  pageSize,
  sourcesAvailable,
  ageCategoriesAvailable,
  topicsAvailable,
  methodsAvailable,
}: ProblemsListProps) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [isPending, startTransition] = useTransition();
  // Selection lives in a layout-scoped React context (backed by
  // localStorage) so it survives filter URL changes, route navigation
  // away to a detail page, and full page reloads. See
  // `_selection-context.tsx` + `layout.tsx`.
  const { selected, selectMany, deselectMany, toggle, clear } = useSelection();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  // Mounted on first open, then kept so the close animation still plays.
  const [printMounted, setPrintMounted] = useState(false);
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  function gotoPage(n: number) {
    const next = new URLSearchParams(params.toString());
    if (n <= 1) next.delete("page");
    else next.set("page", String(n));
    startTransition(() => {
      const qs = next.toString();
      router.push(qs ? `${pathname}?${qs}` : pathname);
    });
  }

  function changePageSize(size: number) {
    const next = new URLSearchParams(params.toString());
    if (size === 25) next.delete("pageSize");
    else next.set("pageSize", String(size));
    // Recompute the page so the user keeps roughly the same item in view
    // after the size change — otherwise jumping from 25 → 200 on page 10
    // would land them past the end of the result set.
    const firstItemIndex = (page - 1) * pageSize;
    const newPage = Math.max(1, Math.floor(firstItemIndex / size) + 1);
    if (newPage <= 1) next.delete("page");
    else next.set("page", String(newPage));
    // A display preference, not a destination — keep it out of history.
    startTransition(() => {
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname);
    });
  }

  // The select-all checkbox toggles the current page only. With cross-page
  // selection now persisted in context, "all" means "every row visible
  // right now" — un-checking deselects only those visible rows, leaving
  // previously selected rows on other pages untouched.
  function toggleAll(checked: boolean) {
    const pageIds = rows.map((r) => r.id);
    if (checked) selectMany(pageIds);
    else deselectMany(pageIds);
  }

  async function bulkDelete() {
    setIsDeleting(true);
    setDeleteError(null);
    try {
      const result = await bulkDeleteProblemsAction(Array.from(selected));
      if ("error" in result) {
        setDeleteError(result.error);
        return;
      }
      // Drop just the deleted IDs from the selection — anything ticked
      // on other pages that wasn't part of this delete stays selected.
      deselectMany(result.deletedIds);
      setConfirmOpen(false);
      toast(`${result.deletedIds.length} ta masala o'chirildi`);
    } catch (e) {
      setDeleteError(actionErrorMessage(e, "O'chirib bo'lmadi"));
    } finally {
      setIsDeleting(false);
    }
  }

  function setVisibility(isPublic: boolean) {
    const ids = Array.from(selected);
    startTransition(async () => {
      try {
        const res = await setVisibilityAction({ kind: "problem", ids, isPublic });
        if ("error" in res) return toast(res.error, "error");
        deselectMany(ids);
        toast(`${res.changed} ta masala ${isPublic ? "public" : "private"} qilindi`);
      } catch (e) {
        toast(actionErrorMessage(e, "Saqlab bo'lmadi"), "error");
      }
    });
  }

  const allSelectedOnPage =
    rows.length > 0 && rows.every((r) => selected.has(r.id));
  // Hard cap shared with the server schemas. The "Hammasini tanlash"
  // checkbox only selects the current page (≤ pageSize), so reaching
  // this limit takes deliberate cross-page clicking — but we still
  // gate the bulk action buttons to keep the contract honest.
  const overBulkLimit = selected.size > BULK_OP_LIMIT;
  // Print has a stricter cap because the .docx pipeline is the
  // most expensive bulk action (R2 fetches + MathJax + docx
  // serialisation) and we have to stay inside the Worker CPU limit.
  // See `_constants.ts` for the full rationale.
  const overPrintLimit = selected.size > PRINT_LIMIT;
  // Codes of selected rows visible on this page — listed in the delete
  // confirmation (cross-page picks are summarised as a count).
  const selectedCodesOnPage = rows
    .filter((r) => selected.has(r.id))
    .map((r) => r.code);

  const hasFilters = ["q", "source", "ageCategory", "topic", "method", "solutions", "level", "visibility"].some(
    (k) => params.has(k)
  );

  if (rows.length === 0) {
    return (
      <div className="card">
        <EmptyState
          glyph="∅"
          title={hasFilters ? "Hech narsa topilmadi" : "Hali masala yo'q"}
          actions={
            hasFilters ? (
              <Link href={pathname} className="btn h-11 sm:h-9">
                Filtrlarni tozalash
              </Link>
            ) : (
              <Link href="/admin/problems/new" className="btn p h-11 sm:h-9">
                <Plus aria-hidden />
                Masala yozish
              </Link>
            )
          }
        >
          {hasFilters
            ? "Bu filtrlarga mos masala yo'q. Qidiruv yoki filtrlarni o'zgartiring."
            : "Birinchi masalani yozing — u shu ro'yxatda paydo bo'ladi."}
        </EmptyState>
      </div>
    );
  }

  const bulkTitle = overBulkLimit
    ? `Bir vaqtda eng ko'pi bilan ${BULK_OP_LIMIT} ta masala`
    : undefined;
  const firstIndex = (page - 1) * pageSize + 1;
  const lastIndex = Math.min(page * pageSize, total);

  return (
    <div
      className={cn(
        "flex flex-col gap-3 transition-opacity",
        isPending && "opacity-60"
      )}
      aria-busy={isPending}
    >
      {/* ≤640: select-all row above the cards (the table header owns it
          on wider screens). */}
      <label className="flex min-h-11 items-center gap-3 px-1 text-[13px] text-ink2 select-none sm:hidden">
        <Checkbox
          checked={allSelectedOnPage}
          onCheckedChange={(v) => toggleAll(v === true)}
          aria-label="Sahifadagi hammasini tanlash"
        />
        <span>
          {selected.size > 0
            ? `${selected.size} ta tanlangan`
            : "Sahifadagi hammasini tanlash"}
        </span>
      </label>

      {/* ≥641: table */}
      <div className="card hidden overflow-hidden sm:block">
        <TableScroll>
          <table className="tbl">
            <thead>
              <tr>
                <th className="w-10 pr-0!">
                  <Checkbox
                    checked={allSelectedOnPage}
                              onCheckedChange={(v) => toggleAll(v === true)}
                    aria-label="Sahifadagi hammasini tanlash"
                  />
                </th>
                <th className="w-[104px]">Kod</th>
                <th>Shart</th>
                <th className="hidden lg:table-cell">Manba</th>
                <th className="hidden xl:table-cell">Qo&apos;shilgan</th>
                <th className="text-right">Yechim</th>
                <th className="w-[72px] text-center!">Public</th>
                <th className="w-[76px]">
                  <span className="sr-only">Amallar</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <ProblemRow
                  key={r.id}
                  row={r}
                  selected={selected.has(r.id)}
                  onToggle={toggle}
                />
              ))}
            </tbody>
          </table>
        </TableScroll>
      </div>

      {/* ≤640: cards */}
      <ul className="flex flex-col gap-2 sm:hidden">
        {rows.map((r) => (
          <ProblemCard
            key={r.id}
            row={r}
            selected={selected.has(r.id)}
            onToggle={toggle}
          />
        ))}
      </ul>

      {/* Pagination */}
      <nav
        aria-label="Sahifalar"
        className="flex flex-col gap-3 pt-1 text-[12.5px] text-ink3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-start">
          <span className="tnum">
            <span className="mono">
              {firstIndex}–{lastIndex}
            </span>{" "}
            / <span className="mono text-ink">{total}</span> ta
          </span>
          <PageSizeSelector
            value={pageSize}
            onChange={changePageSize}
            disabled={isPending}
          />
        </div>
        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-1.5">
            <button
              type="button"
              className="btn ic h-11 w-11 sm:h-[30px] sm:w-[30px]"
              onClick={() => gotoPage(page - 1)}
              disabled={page <= 1 || isPending}
              aria-label="Oldingi sahifa"
            >
              <ChevronLeft aria-hidden />
            </button>
            <PageInput
              page={page}
              totalPages={totalPages}
              disabled={isPending}
              onGo={gotoPage}
            />
            <button
              type="button"
              className="btn ic h-11 w-11 sm:h-[30px] sm:w-[30px]"
              onClick={() => gotoPage(page + 1)}
              disabled={page >= totalPages || isPending}
              aria-label="Keyingi sahifa"
            >
              <ChevronRight aria-hidden />
            </button>
          </div>
        )}
      </nav>

      {/* Floating bulk-action bar. Sticky to the viewport bottom while the
          list scrolls; on phones it clears the 56px tab-bar + safe area. */}
      {selected.size > 0 && (
        <div className="pointer-events-none sticky bottom-[calc(56px+env(safe-area-inset-bottom)+8px)] z-30 flex justify-center sm:bottom-5">
          <div
            role="toolbar"
            aria-label="Tanlanganlar bilan"
            className="pane rise pointer-events-auto flex max-w-full flex-col gap-1.5 p-1.5"
          >
            {(overBulkLimit || overPrintLimit) && (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-lg bg-warn-soft px-2.5 py-1.5 text-[12px] text-warn"
              >
                <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
                {overBulkLimit ? (
                  <span>
                    Maks {BULK_OP_LIMIT} ta. Avval kamida{" "}
                    {selected.size - BULK_OP_LIMIT} ta masalani tanlovdan olib
                    tashlang.
                  </span>
                ) : (
                  <span>
                    Chop etish uchun maks {PRINT_LIMIT} ta.{" "}
                    {selected.size - PRINT_LIMIT} ta masalani tanlovdan olib
                    tashlang.
                  </span>
                )}
              </p>
            )}
            <div className="flex items-center gap-1">
              <span className="px-2 text-[13px] font-medium whitespace-nowrap text-ink sm:pl-2.5">
                <span className="mono tnum">{selected.size}</span> ta
                <span className="hidden sm:inline"> tanlandi</span>
              </span>
              <span className="mx-1 h-5 w-px bg-line2" aria-hidden />
              <button
                type="button"
                className="btn sm g h-11 min-w-11 px-2.5 sm:h-[30px] sm:min-w-0"
                onClick={() => setBulkEditOpen(true)}
                disabled={isPending || overBulkLimit}
                title={bulkTitle}
                aria-label="Ommaviy tahrir"
              >
                <Settings2 aria-hidden />
                <span className="hidden md:inline">Ommaviy tahrir</span>
              </button>
              {([true, false] as const).map((isPublic) => (
                <button
                  key={String(isPublic)}
                  type="button"
                  className="btn sm g h-11 min-w-11 px-2.5 sm:h-[30px] sm:min-w-0"
                  onClick={() => setVisibility(isPublic)}
                  disabled={isPending || overBulkLimit}
                  title={bulkTitle}
                  aria-label={isPublic ? "Public qilish" : "Private qilish"}
                >
                  {isPublic ? <Globe aria-hidden /> : <Lock aria-hidden />}
                  <span className="hidden lg:inline">{isPublic ? "Public" : "Private"}</span>
                </button>
              ))}
              <button
                type="button"
                className="btn sm g h-11 min-w-11 px-2.5 sm:h-[30px] sm:min-w-0"
                onClick={() => {
                  setPrintMounted(true);
                  setPrintOpen(true);
                }}
                disabled={isPending || overPrintLimit}
                title={
                  overBulkLimit
                    ? bulkTitle
                    : overPrintLimit
                      ? `Chop etish uchun bir vaqtda eng ko'pi bilan ${PRINT_LIMIT} ta masala`
                      : undefined
                }
                aria-label="Word'ga chop etish"
              >
                <Printer aria-hidden />
                <span className="hidden md:inline">Word&apos;ga chop etish</span>
              </button>
              <button
                type="button"
                className="btn sm g h-11 min-w-11 px-2.5 text-err hover:text-err sm:h-[30px] sm:min-w-0"
                onClick={() => setConfirmOpen(true)}
                disabled={isPending || overBulkLimit}
                title={bulkTitle}
                aria-label="Tanlanganlarni o'chirish"
              >
                <Trash2 aria-hidden />
                <span className="hidden md:inline">O&apos;chirish</span>
              </button>
              <button
                type="button"
                className="btn sm g ic h-11 w-11 sm:h-[30px] sm:w-[30px]"
                onClick={() => clear()}
                aria-label="Tanlovni bekor qilish"
              >
                <X aria-hidden />
              </button>
            </div>
          </div>
        </div>
      )}

      {printMounted && <PrintDialog open={printOpen} onOpenChange={setPrintOpen} />}

      <BulkEditDialog
        open={bulkEditOpen}
        onOpenChange={setBulkEditOpen}
        sourcesAvailable={sourcesAvailable}
        ageCategoriesAvailable={ageCategoriesAvailable}
        topicsAvailable={topicsAvailable}
        methodsAvailable={methodsAvailable}
        onSuccess={() => {
          // Refresh server data so the list reflects the bulk update
          // without a full reload. The dialog clears its own selection
          // via the context (see bulk-edit-dialog.tsx).
          router.refresh();
        }}
      />

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent role="alertdialog" className="sm:max-w-md">
          <span
            className="flex size-10 items-center justify-center rounded-[10px] bg-err-soft text-err"
            aria-hidden
          >
            <Trash2 className="size-5" />
          </span>
          <DialogHeader>
            <DialogTitle>
              {selected.size} ta masalani o&apos;chirasizmi?
            </DialogTitle>
            <DialogDescription>
              Bu amal qaytarib bo&apos;lmaydi. Tanlangan masalalar va ularning
              mavzu/yosh toifasi aloqalari o&apos;chiriladi.
            </DialogDescription>
          </DialogHeader>
          {selectedCodesOnPage.length > 0 && (
            <ul className="mono flex max-h-32 flex-col gap-1 overflow-y-auto rounded-lg border border-line bg-bg px-3 py-2.5 text-[12.5px] text-acc-ink">
              {selectedCodesOnPage.map((c) => (
                <li key={c}>{c}</li>
              ))}
              {selected.size > selectedCodesOnPage.length && (
                <li className="subtle">
                  + yana {selected.size - selectedCodesOnPage.length} ta
                  (boshqa sahifalarda)
                </li>
              )}
            </ul>
          )}
          {deleteError && (
            <p role="alert" className="text-[13px] text-err">
              {deleteError}
            </p>
          )}
          <DialogFooter>
            <button
              type="button"
              className="btn"
              onClick={() => setConfirmOpen(false)}
              disabled={isDeleting}
            >
              Bekor qilish
            </button>
            <button
              type="button"
              className="btn dd"
              onClick={bulkDelete}
              disabled={isDeleting}
            >
              {isDeleting && <span className="spin" aria-hidden />}
              {isDeleting ? "O'chirilmoqda…" : "Ha, o'chirish"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* -------------------------- Row / card -------------------------------- */

type Row = ProblemListResult["rows"][number];

function SolutionCell({ row }: { row: Row }) {
  return row.hasSolutions ? (
    <StatusChip tone="ok">bor</StatusChip>
  ) : (
    <StatusChip tone="neutral">yo&apos;q</StatusChip>
  );
}

/** Taxonomy chips (topics · methods · ages) — each drills into a filter. */
function TaxonomyChips({ row, max = 4 }: { row: Row; max?: number }) {
  const items: Array<{ key: string; href: string; label: string; title: string; kind: "t" | "m" | "a" }> = [
    ...row.topics.map((t) => ({
      key: `t-${t.id}`,
      href: `/admin/problems?topic=${t.code}`,
      label: t.name,
      title: `Faqat ${t.name} mavzusi`,
      kind: "t" as const,
    })),
    ...row.methods.map((m) => ({
      key: `m-${m.id}`,
      href: `/admin/problems?method=${m.code}`,
      label: m.name,
      title: `Faqat ${m.name} metodi`,
      kind: "m" as const,
    })),
    ...row.ageCategories.map((c) => ({
      key: `a-${c.id}`,
      href: `/admin/problems?ageCategory=${c.code}`,
      label: c.name,
      title: `Faqat ${c.name}`,
      kind: "a" as const,
    })),
  ];
  if (items.length === 0 && row.courseCount === 0) return null;
  const shown = items.slice(0, max);
  const rest = items.length - shown.length;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {shown.map((it) => (
        <Link
          key={it.key}
          href={it.href}
          title={it.title}
          className={cn(
            "chip max-w-[200px] hover:text-ink",
            it.kind === "a" && "o",
            it.kind === "m" && "gap-1"
          )}
        >
          {it.kind === "m" && <Wrench className="size-3 shrink-0 opacity-70" aria-hidden />}
          <span className="truncate">{it.label}</span>
        </Link>
      ))}
      {rest > 0 && <span className="subtle text-[12px]">+{rest}</span>}
      {row.courseCount > 0 && (
        <span className="chip i">
          <span className="dot" aria-hidden />
          {row.courseCount} ta kursda
        </span>
      )}
    </div>
  );
}

function Preview({ row, className }: { row: Row; className?: string }) {
  // `bodyPreview` is server-rendered HTML (KaTeX for math, escaped text
  // otherwise) — safe to drop in via dangerouslySetInnerHTML.
  return row.bodyPreview ? (
    <p
      className={cn("text-ink [&_.katex]:text-[0.95em]", className)}
      dangerouslySetInnerHTML={{ __html: row.bodyPreview }}
    />
  ) : (
    <p className={cn("subtle italic", className)}>(bo&apos;sh)</p>
  );
}

// Memoized: ticking one checkbox changes `selected` for that row only, so
// the other (up to 200) rows — each with KaTeX HTML — skip re-rendering.
// `onToggle` is the context's stable callback, not a per-row closure.
const ProblemRow = memo(function ProblemRow({
  row,
  selected,
  onToggle,
}: {
  row: Row;
  selected: boolean;
  onToggle: (id: string) => void;
}) {
  return (
    <tr
      className={cn(
        "group",
        selected && "sel shadow-[inset_2px_0_0_var(--g-acc)] hover:bg-acc-soft"
      )}
    >
      <td className="pr-0!">
        <Checkbox
          checked={selected}
          onCheckedChange={() => onToggle(row.id)}
          aria-label={`${row.code} tanlash`}
        />
      </td>
      <td>
        <Code href={`/admin/problems/${row.code}`}>{row.code}</Code>
      </td>
      <td className="max-w-0 min-w-[240px]">
        {/* Detail URL uses the human P####### code, not the UUID. */}
        <Link
          href={`/admin/problems/${row.code}`}
          className="block rounded-sm text-ink no-underline! hover:text-acc-ink"
        >
          <Preview row={row} className="line-clamp-2 text-[13.5px] leading-[1.55]" />
        </Link>
        <div className="mt-1.5 empty:hidden">
          <TaxonomyChips row={row} />
        </div>
      </td>
      <td className="hidden max-w-[200px] lg:table-cell">
        {row.sourceCode ? (
          <Link
            href={`/admin/problems?source=${row.sourceCode}`}
            title={`Faqat ${row.sourceName} manbasi`}
            className="muted block truncate hover:text-ink"
          >
            {row.sourceName}
          </Link>
        ) : (
          <span className="subtle italic">ko&apos;rsatilmagan</span>
        )}
      </td>
      <td className="mono subtle tnum hidden text-[12px] whitespace-nowrap xl:table-cell">
        {formatDate(row.createdAt)}
      </td>
      <td className="text-right">
        <SolutionCell row={row} />
      </td>
      <td className="text-center">
        <VisibilitySwitch kind="problem" id={row.id} code={row.code} isPublic={row.isPublic} />
      </td>
      <td className="pl-0!">
        <div className="flex items-center justify-end gap-0.5 opacity-60 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <Link
            href={`/admin/problems/${row.code}/edit`}
            className="btn sm g ic"
            aria-label={`${row.code} tahrirlash`}
          >
            <Pencil aria-hidden />
          </Link>
          <Link
            href={`/admin/problems/${row.code}`}
            className="btn sm g ic"
            aria-label={`${row.code} ochish`}
          >
            <ArrowUpRight aria-hidden />
          </Link>
        </div>
      </td>
    </tr>
  );
});

const ProblemCard = memo(function ProblemCard({
  row,
  selected,
  onToggle,
}: {
  row: Row;
  selected: boolean;
  onToggle: (id: string) => void;
}) {
  return (
    <li
      className={cn(
        "card flex flex-col gap-2 p-3 transition-colors",
        selected && "border-acc bg-acc-soft"
      )}
    >
      <div className="flex items-center gap-2">
        {/* 44px touch target: the label forwards taps to the checkbox */}
        <label className="-my-2.5 -ml-2.5 flex size-11 shrink-0 cursor-pointer items-center justify-center">
          <Checkbox
            checked={selected}
            onCheckedChange={() => onToggle(row.id)}
            aria-label={`${row.code} tanlash`}
          />
        </label>
        <Code href={`/admin/problems/${row.code}`} className="text-[12.5px]">
          {row.code}
        </Code>
        <span className="ml-auto flex items-center gap-1">
          <SolutionCell row={row} />
          <VisibilitySwitch kind="problem" id={row.id} code={row.code} isPublic={row.isPublic} />
        </span>
      </div>
      <Link
        href={`/admin/problems/${row.code}`}
        className="block min-w-0 text-ink no-underline!"
      >
        <Preview row={row} className="line-clamp-3 text-[14px] leading-[1.55]" />
      </Link>
      <p className="subtle flex min-w-0 items-center gap-1.5 text-[12px]">
        <span className="min-w-0 truncate">
          {row.sourceName || "Manba ko'rsatilmagan"}
        </span>
        <span aria-hidden>·</span>
        <span className="mono tnum shrink-0">{formatDate(row.createdAt)}</span>
      </p>
      <TaxonomyChips row={row} max={3} />
    </li>
  );
});


/* -------------------------- Page size selector ------------------------ */

/**
 * Native-<select> sized to match the prev/next buttons. Picked over a
 * shadcn Select because the choices are short, fixed, and don't need
 * search/icons/typeahead — the native control is one element, fully
 * keyboard accessible, and respects platform conventions.
 */
function PageSizeSelector({
  value,
  onChange,
  disabled,
}: {
  value: number;
  onChange: (size: number) => void;
  disabled?: boolean;
}) {
  return (
    <label className="inline-flex items-center gap-2 tnum">
      <span>Sahifada</span>
      <select
        value={value}
        onChange={(e) => onChange(Number.parseInt(e.target.value, 10))}
        disabled={disabled}
        aria-label="Sahifada ko'rinadigan masalalar soni"
        className="inp mono h-11 w-[84px] cursor-pointer pl-3 text-base sm:h-[30px] sm:w-[72px] sm:text-[12.5px]"
      >
        {PAGE_SIZE_OPTIONS.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </label>
  );
}

/* -------------------------- Page input -------------------------------- */

/**
 * Editable "N / total" indicator. Typing into the input updates local
 * state without navigating; Enter (or blur) commits — values are clamped
 * to [1, totalPages]. When the URL-driven `page` prop changes elsewhere
 * (prev/next clicks, filter changes), the local input snaps back to it.
 */
function PageInput({
  page,
  totalPages,
  disabled,
  onGo,
}: {
  page: number;
  totalPages: number;
  disabled?: boolean;
  onGo: (n: number) => void;
}) {
  const [raw, setRaw] = useState(String(page));
  // Sync local input whenever the source of truth (URL → prop) changes.
  // Adjusting state during render (instead of useEffect + setState) is
  // React's recommended pattern for "reset internal state when a prop
  // changes" — it avoids the cascading-render cost of an effect and
  // lets the input stay focused across page changes (a key={page}
  // approach would remount and steal focus).
  // See: https://react.dev/learn/you-might-not-need-an-effect#adjusting-some-state-when-a-prop-changes
  const [prevPage, setPrevPage] = useState(page);
  // Enter commits and the navigation then disables the input, which blurs
  // it and would commit again before `page` catches up — remember the
  // target that is already on its way.
  const [pending, setPending] = useState<number | null>(null);
  if (page !== prevPage) {
    setPrevPage(page);
    setRaw(String(page));
    setPending(null);
  }

  function commit() {
    const n = Number.parseInt(raw, 10);
    if (!Number.isFinite(n)) {
      setRaw(String(page));
      return;
    }
    const clamped = Math.min(totalPages, Math.max(1, n));
    if (clamped !== page) {
      if (pending === clamped) return;
      setPending(clamped);
      onGo(clamped);
    } else {
      // Clean up any leading-zeros or stray chars the user typed.
      setRaw(String(clamped));
    }
  }

  // Width grows with the digit count so 3-digit totals still fit
  // without truncating, but 1- or 2-digit pages stay compact.
  const width = Math.max(2, String(totalPages).length) + 1; // +1 for caret breathing room

  return (
    <div className="flex items-center gap-1.5 px-1 tnum">
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        value={raw}
        onChange={(e) => setRaw(e.target.value.replace(/[^0-9]/g, ""))}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            setRaw(String(page));
            (e.target as HTMLInputElement).blur();
          }
        }}
        disabled={disabled}
        aria-label={`Sahifa raqami (1 dan ${totalPages} gacha)`}
        className="inp mono h-11 px-1 text-center text-base sm:h-[30px] sm:text-[12.5px]"
        style={{ width: `${width + 2}ch`, minWidth: "2.75rem" }}
      />
      <span className="mono">/ {totalPages}</span>
    </div>
  );
}
