"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ChevronRight, FileSpreadsheet, Info, Pencil, Plus, Trash2, X, ZoomIn } from "lucide-react";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/grafit";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PageHeader } from "../_components/page-header";
import { SourceEditDialog, type SourceShape } from "./source-edit-dialog";
import { TaxonomyImportDialog } from "../_components/taxonomy-import-dialog";
import { SourceLogo } from "./source-logo";
import type { SourceWithCount } from "@/lib/taxonomy/queries";
import {
  SelectCheckbox,
  SelectionBar,
  TAXONOMY_WORDS,
  TaxonomyDeleteAllDialog,
  TaxonomyDeleteDialog,
} from "../_components/taxonomy-delete";

/**
 * Card-grid explorer for the sources taxonomy (board 41 · Manbalar). One
 * folder at a time:
 *
 *   /admin/sources                → root sources
 *   /admin/sources?parent=<code>  → children of that parent (S######)
 *
 * Each card has these affordances:
 *   - Whole-card click: navigate into a parent, or open the per-source
 *     topics page for a leaf.
 *   - Info button: metadata + description dialog without navigating.
 *   - Edit pencil: open the edit dialog.
 *   - Logo (when a real image is set): zoom button opens a lightbox.
 * The info/edit buttons are always visible (no hover on touch).
 */
export function SourcesExplorer({
  sources,
  canManage = false,
}: {
  sources: SourceWithCount[];
  /** Admin: checkboxes, bulk / branch delete, "Hammasini o'chirish". */
  canManage?: boolean;
}) {
  const router = useRouter();
  const params = useSearchParams();
  // The `parent` query param carries the public source code (S######),
  // not the internal UUID — that keeps URLs human-readable and stable
  // even if the underlying row is recreated. We translate to the UUID
  // internally via `byCode`.
  const parentCode = params.get("parent");

  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [infoId, setInfoId] = useState<string | null>(null);
  const [lightboxId, setLightboxId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState<{ ids: string[]; title: string } | null>(null);
  const [deletingAll, setDeletingAll] = useState(false);
  // Selections survive moving between folders; drop deleted ones.
  const liveSelected = useMemo(() => {
    const ids = new Set(sources.map((s) => s.id));
    return new Set([...selected].filter((id) => ids.has(id)));
  }, [selected, sources]);
  function toggleSelect(id: string, on: boolean) {
    const next = new Set(liveSelected);
    if (on) next.add(id);
    else next.delete(id);
    setSelected(next);
  }

  const byId = useMemo(() => {
    const map = new Map<string, SourceWithCount>();
    for (const s of sources) map.set(s.id, s);
    return map;
  }, [sources]);

  const byCode = useMemo(() => {
    const map = new Map<string, SourceWithCount>();
    for (const s of sources) map.set(s.code, s);
    return map;
  }, [sources]);

  const childCountById = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of sources) {
      if (s.parentId) {
        map.set(s.parentId, (map.get(s.parentId) ?? 0) + 1);
      }
    }
    return map;
  }, [sources]);

  const current = parentCode ? (byCode.get(parentCode) ?? null) : null;
  const currentId = current?.id ?? null;
  const visibleChildren = sources.filter((s) =>
    currentId ? s.parentId === currentId : s.parentId === null
  );

  const breadcrumb = useMemo(() => {
    const chain: SourceWithCount[] = [];
    let node = current;
    while (node) {
      chain.unshift(node);
      node = node.parentId ? (byId.get(node.parentId) ?? null) : null;
    }
    return chain;
  }, [current, byId]);

  function navigateInto(code: string) {
    router.push(`/admin/sources?parent=${code}`);
  }

  const editingSource =
    editingId !== null && editingId !== "new"
      ? sources.find((s) => s.id === editingId)
      : undefined;
  const infoSource = infoId ? byId.get(infoId) ?? null : null;
  const lightboxSource = lightboxId ? byId.get(lightboxId) ?? null : null;
  const parentOfInfo = infoSource?.parentId
    ? byId.get(infoSource.parentId) ?? null
    : null;

  const upHref = (() => {
    // One level up the chain, resolving the UUID parentId back to the
    // parent's public code so the URL stays code-keyed.
    const parent = current?.parentId ? byId.get(current.parentId) : null;
    return parent ? `/admin/sources?parent=${parent.code}` : "/admin/sources";
  })();

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow={current ? undefined : "Taksonomiya"}
        crumbs={
          current
            ? [
                { label: "Manbalar", href: "/admin/sources" },
                ...breadcrumb.map((node, i) =>
                  i === breadcrumb.length - 1
                    ? { label: node.name }
                    : { label: node.name, href: `/admin/sources?parent=${node.code}` }
                ),
              ]
            : undefined
        }
        title={current ? current.name : "Manbalar"}
        subtitle={current ? undefined : "Olimpiadalar, kitoblar va kurslar."}
        meta={
          current ? (
            <>
              <span className="mono acc text-[12.5px]">{current.code}</span>
              <span className="text-[12.5px] text-ink3">
                {visibleChildren.length} bo&apos;lim · {current.problemCount} masala
              </span>
            </>
          ) : undefined
        }
        actions={
          <>
            {current && (
              <>
                <Link href={upHref} className="btn sm g max-sm:h-11">
                  <ArrowLeft aria-hidden />
                  Orqaga
                </Link>
                <button
                  type="button"
                  className="btn sm max-sm:h-11"
                  onClick={() => setInfoId(current.id)}
                >
                  <Info aria-hidden />
                  Ma&apos;lumot
                </button>
              </>
            )}
            {!current && canManage && sources.length > 0 && (
              <button
                type="button"
                className="btn sm d max-sm:h-11 max-sm:flex-1"
                onClick={() => setDeletingAll(true)}
              >
                <Trash2 aria-hidden />
                Hammasini o&apos;chirish
              </button>
            )}
            {!current && (
              <button
                type="button"
                className="btn sm max-sm:h-11 max-sm:flex-1"
                onClick={() => setImportOpen(true)}
              >
                <FileSpreadsheet aria-hidden />
                XLSX import
              </button>
            )}
            <button
              type="button"
              className="btn sm p max-sm:h-11 max-sm:flex-1"
              onClick={() => setEditingId("new")}
            >
              <Plus aria-hidden />
              {current ? "Ichki manba" : "Yangi manba"}
            </button>
          </>
        }
      />

      <TaxonomyImportDialog kind="sources" open={importOpen} onOpenChange={setImportOpen} />

      {canManage && (
        <SelectionBar
          count={liveSelected.size}
          noun="manba"
          onDelete={() => setDeleting({ ids: [...liveSelected], title: `${liveSelected.size} ta belgilangan manba` })}
          onClear={() => setSelected(new Set())}
        />
      )}

      {visibleChildren.length === 0 ? (
        <section className="card rise d1">
          <EmptyState
            glyph="∅"
            title={current ? `${current.name} ichida manba yo'q` : "Manbalar topilmadi"}
            actions={
              <button type="button" className="btn sm" onClick={() => setEditingId("new")}>
                <Plus aria-hidden />
                {current ? "Ichki manba" : "Birinchi manba"}
              </button>
            }
          >
            Olimpiada, kitob yoki kursni manba sifatida qo&apos;shing.
          </EmptyState>
        </section>
      ) : (
        <section className="rise d1 flex flex-col gap-3" aria-label="Manbalar">
          <div className="flex items-center gap-2">
            {canManage && (
              <label className="flex min-h-11 items-center gap-2 text-[12.5px] text-ink2 sm:min-h-0">
                <SelectCheckbox
                  label="Shu bo'limdagi hammasini belgilash"
                  checked={visibleChildren.every((s) => liveSelected.has(s.id))}
                  indeterminate={visibleChildren.some((s) => liveSelected.has(s.id))}
                  onChange={(on) => {
                    const next = new Set(liveSelected);
                    for (const s of visibleChildren) {
                      if (on) next.add(s.id);
                      else next.delete(s.id);
                    }
                    setSelected(next);
                  }}
                />
                Hammasini belgilash
              </label>
            )}
            <p className="mono tnum ml-auto text-[12px] text-ink3">
              {visibleChildren.length} ta manba
              {current && <> · {current.name} ichida</>}
            </p>
          </div>
          <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {visibleChildren.map((s) => {
              const isParent = (childCountById.get(s.id) ?? 0) > 0;
              return (
                <SourceCard
                  key={s.id}
                  source={s}
                  childCount={childCountById.get(s.id) ?? 0}
                  // Parent → drill down into ?parent=<code> (stays in the
                  // explorer). Leaf → the per-source topics page.
                  onOpen={() =>
                    isParent ? navigateInto(s.code) : router.push(`/admin/sources/${s.code}`)
                  }
                  onEdit={() => setEditingId(s.id)}
                  onInfo={() => setInfoId(s.id)}
                  onZoom={() => setLightboxId(s.id)}
                  checked={canManage ? liveSelected.has(s.id) : undefined}
                  onCheck={(on) => toggleSelect(s.id, on)}
                />
              );
            })}
            <li>
              <button
                type="button"
                onClick={() => setEditingId("new")}
                className="flex h-full min-h-[66px] w-full items-center justify-center gap-2 rounded-[12px] border border-dashed border-line2 text-[13px] text-ink3 transition-colors hover:border-ink3 hover:bg-s2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc-ink"
              >
                <Plus className="size-4" aria-hidden />
                {current ? "Ichki manba" : "Yangi manba"}
              </button>
            </li>
          </ul>
        </section>
      )}

      {editingId !== null && (
        <SourceEditDialog
          mode={editingId === "new" ? "create" : "edit"}
          source={editingSource as SourceShape | undefined}
          allSources={sources}
          // Dialog talks to the server using internal UUIDs (FK column),
          // so translate the URL's `?parent=<code>` back to the parent's
          // UUID before handing it off.
          defaultParentId={editingId === "new" ? currentId : null}
          onClose={() => setEditingId(null)}
          onRequestDelete={
            canManage && editingSource
              ? () => {
                  setEditingId(null);
                  setDeleting({ ids: [editingSource.id], title: `«${editingSource.name}»` });
                }
              : undefined
          }
        />
      )}

      {deleting && (
        <TaxonomyDeleteDialog
          words={TAXONOMY_WORDS.sources}
          ids={deleting.ids}
          title={deleting.title}
          onClose={() => setDeleting(null)}
          onDone={() => {
            setSelected(new Set());
            // The folder being viewed may be gone: back to the top.
            if (currentId && deleting.ids.includes(currentId)) router.push("/admin/sources");
          }}
        />
      )}
      {deletingAll && (
        <TaxonomyDeleteAllDialog
          words={TAXONOMY_WORDS.sources}
          onClose={() => setDeletingAll(false)}
          onDone={() => setSelected(new Set())}
        />
      )}

      {infoSource && (
        <SourceInfoDialog
          source={infoSource}
          parent={parentOfInfo}
          childCount={childCountById.get(infoSource.id) ?? 0}
          onClose={() => setInfoId(null)}
          onEdit={() => {
            setInfoId(null);
            setEditingId(infoSource.id);
          }}
        />
      )}

      {lightboxSource?.logoPublicUrl && (
        <LogoLightbox
          name={lightboxSource.name}
          url={lightboxSource.logoPublicUrl}
          onClose={() => setLightboxId(null)}
        />
      )}
    </div>
  );
}

function SourceCard({
  source,
  childCount,
  onOpen,
  onEdit,
  onInfo,
  onZoom,
  checked,
  onCheck,
}: {
  source: SourceWithCount;
  childCount: number;
  onOpen: () => void;
  onEdit: () => void;
  onInfo: () => void;
  onZoom: () => void;
  /** Undefined: no checkbox. */
  checked?: boolean;
  onCheck: (on: boolean) => void;
}) {
  const hasChildren = childCount > 0;
  const hasLogo = !!source.logoPublicUrl;
  // `problemCount` is a rollup (own + descendants); parents also show
  // their sub-section count so "click to drill in" has a number behind it.
  const metaLabel = hasChildren
    ? `${childCount} bo'lim · ${source.problemCount} masala`
    : `${source.problemCount} masala`;

  return (
    <li className="card lift group relative flex min-h-[66px] items-center gap-3 bg-bg p-3">
      {/* Whole-card click target — first in DOM so the action buttons
          (z-10) stay clickable above it. */}
      <button
        type="button"
        onClick={onOpen}
        className="absolute inset-0 cursor-pointer rounded-[12px] outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc-ink"
        aria-label={
          hasChildren ? `${source.name}ni ochish` : `${source.name} bo'yicha mavzularni ko'rish`
        }
      />

      {checked !== undefined && (
        <label className="relative z-10 -my-2 -ml-1 flex size-10 shrink-0 cursor-pointer items-center justify-center">
          <SelectCheckbox label={`${source.name} — belgilash`} checked={checked} onChange={onCheck} />
        </label>
      )}

      <div className="relative shrink-0">
        <SourceLogo name={source.name} publicUrl={source.logoPublicUrl} size="md" />
        {hasLogo && (
          <button
            type="button"
            onClick={onZoom}
            aria-label={`${source.name} logosini kattalashtirish`}
            className="absolute inset-0 z-10 flex items-center justify-center rounded-lg bg-[var(--g-scrim)] text-ink opacity-0 transition-opacity hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-acc-ink"
          >
            <ZoomIn className="size-4" aria-hidden />
          </button>
        )}
      </div>

      <div className="pointer-events-none relative flex min-w-0 flex-1 flex-col gap-1">
        <p className="text-[13.5px] leading-snug font-semibold break-words text-ink">{source.name}</p>
        <p className="flex min-w-0 items-center gap-1.5 text-[12px] text-ink3">
          <span className="mono shrink-0">{source.code}</span>
          <span aria-hidden>·</span>
          <span className="truncate" title={metaLabel}>
            {metaLabel}
          </span>
        </p>
      </div>

      <div className="relative z-10 flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          onClick={onInfo}
          aria-label={`${source.name} haqida ma'lumot`}
          title="Ma'lumot"
          className="btn sm g ic max-sm:size-10"
        >
          <Info aria-hidden />
        </button>
        <button
          type="button"
          onClick={onEdit}
          aria-label={`${source.name}ni tahrirlash`}
          title="Tahrirlash"
          className="btn sm g ic max-sm:size-10"
        >
          <Pencil aria-hidden />
        </button>
        <ChevronRight
          className={cn(
            "pointer-events-none size-4 shrink-0 text-ink3 transition-transform group-hover:translate-x-0.5",
            !hasChildren && "opacity-0"
          )}
          aria-hidden
        />
      </div>
    </li>
  );
}

function SourceInfoDialog({
  source,
  parent,
  childCount,
  onClose,
  onEdit,
}: {
  source: SourceWithCount;
  parent: SourceWithCount | null;
  childCount: number;
  onClose: () => void;
  onEdit: () => void;
}) {
  const isLeaf = childCount === 0;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-3 pr-8">
            <SourceLogo name={source.name} publicUrl={source.logoPublicUrl} size="md" />
            <div className="min-w-0">
              <DialogTitle className="truncate pr-0">{source.name}</DialogTitle>
              <p className="mono text-[12px] text-ink3">{source.code}</p>
            </div>
          </div>
          <DialogDescription>
            {isLeaf
              ? `${source.problemCount} ta masala`
              : `${source.problemCount} ta masala · ${childCount} ta bo'lim`}
            {parent && <> · Ota manba: {parent.name}</>}
          </DialogDescription>
        </DialogHeader>

        {/* Logo preview — only when a real image is set. Max height keeps
            tall book covers from blowing the dialog out. */}
        {source.logoPublicUrl && (
          <div className="relative h-48 w-full overflow-hidden rounded-lg border border-line bg-s2">
            <Image
              src={source.logoPublicUrl}
              alt={`${source.name} logosi`}
              fill
              sizes="(max-width: 768px) 100vw, 400px"
              className="object-contain p-2"
            />
          </div>
        )}

        {source.description ? (
          <p className="rounded-lg border border-line bg-bg px-3 py-2.5 text-[14px] leading-relaxed break-words whitespace-pre-wrap text-ink">
            {source.description}
          </p>
        ) : (
          <p className="text-[12.5px] text-ink3">Qo&apos;shimcha ma&apos;lumot kiritilmagan.</p>
        )}

        <DialogFooter>
          <button type="button" className="btn" onClick={onClose}>
            Yopish
          </button>
          <button type="button" className="btn p" onClick={onEdit}>
            <Pencil aria-hidden />
            Tahrirlash
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LogoLightbox({
  name,
  url,
  onClose,
}: {
  name: string;
  url: string;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      {/* Fullscreen viewer — overrides DialogContent's default
          max-w-sm sizing by passing a fresh size set. p-0 and
          rounded-none drop the padding/corners so the image breathes
          edge-to-edge against a dim background. */}
      <DialogContent
        showCloseButton={false}
        className={cn(
          "inset-0 h-[100dvh] max-h-none w-screen max-w-none sm:inset-0 sm:max-h-none sm:max-w-none",
          "sm:top-0 sm:left-0 sm:translate-x-0 sm:translate-y-0",
          "gap-0 rounded-none border-0 bg-bg/95 p-0 sm:rounded-none"
        )}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>{name} logosi</DialogTitle>
        </DialogHeader>
        <button
          type="button"
          onClick={onClose}
          aria-label="Yopish"
          className="btn lg ic absolute top-4 right-4 z-10"
        >
          <X className="size-5" />
        </button>
        <div className="relative w-full h-full">
          <Image
            src={url}
            alt={`${name} logosi`}
            fill
            sizes="100vw"
            className="object-contain"
            priority
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
