"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, FileSpreadsheet, Pencil, Plus } from "lucide-react";
import { EmptyState } from "@/components/grafit";
import { cn } from "@/lib/utils";
import { PageHeader } from "../_components/page-header";
import {
  AgeCategoryEditDialog,
  type AgeCategoryShape,
} from "./age-category-edit-dialog";
import type { AgeCategoryWithCount } from "@/lib/taxonomy/queries";
import { TaxonomyImportDialog } from "../_components/taxonomy-import-dialog";

/**
 * Age categories (board 41 · Yosh toifalari): a flat, finite list — one
 * row per category with its mono code and problem count. The row links
 * to the per-category topics page; the pencil (always visible, touch
 * friendly) opens the edit dialog.
 */
export function AgeCategoriesList({
  categories,
}: {
  categories: AgeCategoryWithCount[];
}) {
  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const editing =
    editingId !== null && editingId !== "new"
      ? categories.find((c) => c.id === editingId)
      : undefined;
  const max = Math.max(1, ...categories.map((c) => c.problemCount));

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Taksonomiya"
        title="Yosh toifasi"
        subtitle="Masalalarni auditoriya bo'yicha guruhlash."
        actions={
          <>
            <button
              type="button"
              className="btn sm max-sm:h-11 max-sm:flex-1"
              onClick={() => setImportOpen(true)}
            >
              <FileSpreadsheet aria-hidden />
              XLSX import
            </button>
            <button
              type="button"
              className="btn sm p max-sm:h-11 max-sm:flex-1"
              onClick={() => setEditingId("new")}
            >
              <Plus aria-hidden />
              Yangi toifa
            </button>
          </>
        }
      />

      <TaxonomyImportDialog kind="age_categories" open={importOpen} onOpenChange={setImportOpen} />

      {categories.length === 0 ? (
        <section className="card rise d1">
          <EmptyState
            glyph="∅"
            title="Yosh toifalari yo'q"
            actions={
              <button type="button" className="btn sm" onClick={() => setEditingId("new")}>
                <Plus aria-hidden />
                Birinchi toifa
              </button>
            }
          >
            Masalan: 5–6-sinf, 8-sinf, Talaba. Masalalar va testlar shu toifalarga biriktiriladi.
          </EmptyState>
        </section>
      ) : (
        <section className="card rise d1 max-w-3xl overflow-hidden" aria-label="Yosh toifalari">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
            <h2 className="text-[15px] font-semibold text-ink">Toifalar</h2>
            <span className="mono tnum text-[12px] text-ink3">{categories.length} ta toifa</span>
          </div>
          <ul className="flex flex-col gap-1.5 p-2 sm:p-3">
            {categories.map((c) => (
              <li
                key={c.id}
                className="group flex items-center gap-1 rounded-lg border border-line transition-colors hover:border-line2 hover:bg-s2"
              >
                <Link
                  href={`/admin/age-categories/${c.code}`}
                  aria-label={`${c.name} toifasidagi mavzularni ko'rish`}
                  className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-lg py-2 pl-3 text-ink no-underline! outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-acc-ink sm:min-h-11"
                >
                  <span className="mono w-[72px] shrink-0 text-[11.5px] text-ink3">{c.code}</span>
                  <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{c.name}</span>
                  <span className="bar hidden w-24 sm:block" aria-hidden>
                    <i style={{ width: `${Math.round((c.problemCount / max) * 100)}%` }} />
                  </span>
                  <span className="mono tnum w-12 shrink-0 text-right text-[12.5px] text-ink2">
                    {c.problemCount}
                  </span>
                  <ChevronRight
                    className="size-4 shrink-0 text-ink3 transition-transform group-hover:translate-x-0.5"
                    aria-hidden
                  />
                </Link>
                <button
                  type="button"
                  onClick={() => setEditingId(c.id)}
                  aria-label={`${c.name} toifasini tahrirlash`}
                  className={cn("btn sm g ic mr-1.5 shrink-0 max-sm:size-11", editingId === c.id && "bg-s3")}
                >
                  <Pencil aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {editingId !== null && (
        <AgeCategoryEditDialog
          mode={editingId === "new" ? "create" : "edit"}
          category={editing as AgeCategoryShape | undefined}
          onClose={() => setEditingId(null)}
        />
      )}
    </div>
  );
}
