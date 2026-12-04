"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ChevronRight,
  Info,
  Library,
  Pencil,
  Plus,
  X,
  ZoomIn,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SourceEditDialog, type SourceShape } from "./source-edit-dialog";
import { SourceLogo } from "./source-logo";
import type { SourceWithCount } from "@/lib/taxonomy/queries";

/**
 * Card-grid explorer for the sources taxonomy. One folder at a time:
 *
 *   /admin/sources                → root sources
 *   /admin/sources?parent=<code>  → children of that parent (S######)
 *
 * Each card has three affordances:
 *   - Whole-card click: navigate into a parent, or open the info
 *     dialog for a leaf.
 *   - Info button: open the metadata + description dialog without
 *     navigating.
 *   - Edit pencil: open the edit dialog.
 *   - Logo hover (when a real image is set): zoom-in overlay; click
 *     opens a lightbox at the source resolution.
 */
export function SourcesExplorer({
  sources,
}: {
  sources: SourceWithCount[];
}) {
  const router = useRouter();
  const params = useSearchParams();
  // The `parent` query param carries the public source code (S######),
  // not the internal UUID — that keeps URLs human-readable and stable
  // even if the underlying row is recreated. We translate to the UUID
  // internally via `byCode`.
  const parentCode = params.get("parent");

  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const [infoId, setInfoId] = useState<string | null>(null);
  const [lightboxId, setLightboxId] = useState<string | null>(null);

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

  return (
    <div className="space-y-4">
      {/* Breadcrumb (only when inside a parent) */}
      {breadcrumb.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="ghost"
            size="sm"
            nativeButton={false}
            render={
              <Link
                href={(() => {
                  // Walk one level up the chain, resolving the UUID
                  // parentId back to the parent's public code so the
                  // URL stays code-keyed.
                  const parent = current?.parentId
                    ? byId.get(current.parentId)
                    : null;
                  return parent
                    ? `/admin/sources?parent=${parent.code}`
                    : "/admin/sources";
                })()}
              >
                <ArrowLeft data-icon="inline-start" />
                Orqaga
              </Link>
            }
          />
          <nav
            aria-label="Breadcrumb"
            className="flex items-center gap-1 text-xs text-muted-foreground"
          >
            <Link
              href="/admin/sources"
              className="hover:text-foreground transition-colors"
            >
              Manbalar
            </Link>
            {breadcrumb.map((node, i) => {
              const isLast = i === breadcrumb.length - 1;
              return (
                <span key={node.id} className="flex items-center gap-1">
                  <ChevronRight className="size-3" aria-hidden />
                  {isLast ? (
                    <span className="text-foreground/80 font-medium">
                      {node.name}
                    </span>
                  ) : (
                    <Link
                      href={`/admin/sources?parent=${node.code}`}
                      className="hover:text-foreground transition-colors"
                    >
                      {node.name}
                    </Link>
                  )}
                </span>
              );
            })}
          </nav>
        </div>
      )}

      {/* Action bar */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-xs text-muted-foreground tabular-nums">
          {visibleChildren.length} ta manba
          {current && (
            <>
              {" "}
              <span className="text-muted-foreground/60">
                · {current.name} ichida
              </span>
            </>
          )}
        </p>
        <Button size="sm" onClick={() => setEditingId("new")}>
          <Plus data-icon="inline-start" />
          Yangi manba
        </Button>
      </div>

      {/* Card grid */}
      {visibleChildren.length === 0 ? (
        <EmptyState insideName={current?.name ?? null} />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
          {visibleChildren.map((s) => {
            const isParent = (childCountById.get(s.id) ?? 0) > 0;
            return (
              <SourceCard
                key={s.id}
                source={s}
                childCount={childCountById.get(s.id) ?? 0}
                // Parent → drill down into ?parent=<code> (stays in the
                // explorer). Leaf → jump to the per-source topics page
                // where the user picks a (source × topic) filter.
                onOpen={() =>
                  isParent
                    ? navigateInto(s.code)
                    : router.push(`/admin/sources/${s.code}`)
                }
                onEdit={() => setEditingId(s.id)}
                onInfo={() => setInfoId(s.id)}
                onZoom={() => setLightboxId(s.id)}
              />
            );
          })}
          <button
            type="button"
            onClick={() => setEditingId("new")}
            className="flex min-h-[180px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-foreground/20 text-sm text-muted-foreground transition-colors hover:border-primary/50 hover:bg-accent-brand-soft/40 hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <span className="flex size-10 items-center justify-center rounded-xl bg-muted" aria-hidden>
              <Plus className="size-5" />
            </span>
            {current ? "Ichki manba" : "Yangi manba"}
          </button>
        </div>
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
}: {
  source: SourceWithCount;
  childCount: number;
  onOpen: () => void;
  onEdit: () => void;
  onInfo: () => void;
  onZoom: () => void;
}) {
  const hasChildren = childCount > 0;
  const hasLogo = !!source.logoPublicUrl;

  // `problemCount` is now a rollup (own + descendants), so it's the
  // right thing to show on every card. For parents, surface the
  // sub-section count alongside so the "click to drill in" affordance
  // still has a number behind it.
  const metaLabel = hasChildren
    ? `${source.problemCount} ta masala · ${childCount} ta bo'lim`
    : `${source.problemCount} ta masala`;

  return (
    <div
      className={cn(
        "group relative flex min-h-[148px] flex-col rounded-2xl bg-card p-4 shadow-sm ring-1 ring-foreground/10 transition-all hover:-translate-y-0.5 hover:shadow-md hover:ring-foreground/25",
        // A parent reads as a stack: a second sheet peeks out below.
        hasChildren &&
          "after:absolute after:inset-x-3 after:-bottom-1.5 after:-z-10 after:h-4 after:rounded-b-2xl after:bg-card after:ring-1 after:ring-foreground/10"
      )}
    >
      {/* Whole-card click target: parents open the sub-sources, leaves
          go to the per-source topics page. Buttons sit above it. */}
      <button
        type="button"
        onClick={onOpen}
        className="absolute inset-0 rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-brand)]"
        aria-label={hasChildren ? `${source.name}ni ochish` : `${source.name} bo'yicha mavzularni ko'rish`}
      />

      <div className="pointer-events-none relative flex items-start justify-between gap-2">
        <div className="pointer-events-auto relative shrink-0">
          <SourceLogo name={source.name} publicUrl={source.logoPublicUrl} size="md" />
          {hasLogo && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onZoom();
              }}
              aria-label={`${source.name} logosini kattalashtirish`}
              className="absolute inset-0 flex items-center justify-center rounded-lg bg-foreground/50 text-white opacity-0 transition-opacity hover:opacity-100 focus:outline-none focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-[var(--accent-brand)]"
            >
              <ZoomIn className="size-4" aria-hidden />
            </button>
          )}
        </div>
        <div className="pointer-events-auto relative z-10 flex gap-1 opacity-70 transition-opacity group-hover:opacity-100">
          <CardIconButton
            onClick={(e) => {
              e.stopPropagation();
              onInfo();
            }}
            icon={<Info className="size-3" aria-hidden />}
            label={`${source.name} haqida ma'lumot`}
          />
          <CardIconButton
            onClick={(e) => {
              e.stopPropagation();
              onEdit();
            }}
            icon={<Pencil className="size-3" aria-hidden />}
            label={`${source.name}ni tahrirlash`}
          />
        </div>
      </div>

      <div className="pointer-events-none relative mt-auto space-y-1 pt-4">
        <p className="text-[15px] leading-snug font-semibold break-words">{source.name}</p>
        <p className="text-xs text-muted-foreground tabular-nums">{metaLabel}</p>
        <div className="flex items-center justify-between gap-2 pt-1">
          <code className="rounded bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] leading-none text-muted-foreground tabular-nums">
            {source.code}
          </code>
          {hasChildren && (
            <span className="flex items-center gap-0.5 text-xs font-medium text-accent-brand">
              Ochish <ChevronRight className="size-3.5" aria-hidden />
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function CardIconButton({
  onClick,
  icon,
  label,
}: {
  onClick: (e: React.MouseEvent) => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        "size-6 inline-flex items-center justify-center rounded-md cursor-pointer",
        "text-muted-foreground bg-card/80 backdrop-blur ring-1 ring-foreground/10",
        "hover:text-foreground hover:bg-card hover:ring-foreground/25 transition-colors"
      )}
    >
      {icon}
    </button>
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
          <DialogTitle className="flex items-center gap-2">
            <span className="truncate">{source.name}</span>
            <code className="font-mono text-xs tabular-nums text-muted-foreground bg-muted px-1.5 py-0.5 rounded shrink-0">
              {source.code}
            </code>
          </DialogTitle>
          <DialogDescription>
            {isLeaf
              ? `${source.problemCount} ta masala`
              : `${source.problemCount} ta masala · ${childCount} ta bo'lim`}
            {parent && (
              <>
                {" · "}
                <span>
                  {"Parent: "}
                  {parent.name}
                </span>
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        {/* Logo preview — only when a real image is set. Sourced from
            the same R2 URL the explorer uses; max height keeps tall
            book covers from blowing the dialog out. */}
        {source.logoPublicUrl && (
          <div className="relative w-full h-48 rounded-lg ring-1 ring-foreground/10 bg-muted/40 overflow-hidden">
            <Image
              src={source.logoPublicUrl}
              alt={`${source.name} logosi`}
              fill
              sizes="(max-width: 768px) 100vw, 400px"
              className="object-contain"
            />
          </div>
        )}

        {source.description ? (
          <div className="rounded-lg ring-1 ring-foreground/10 bg-muted/30 px-3 py-2.5">
            <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
              {source.description}
            </p>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground italic">
            Qo&apos;shimcha ma&apos;lumot kiritilmagan.
          </p>
        )}

        <div className="flex items-center justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Yopish
          </Button>
          <Button onClick={onEdit}>
            <Pencil data-icon="inline-start" />
            Tahrirlash
          </Button>
        </div>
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
          "w-screen h-[100dvh] max-w-none sm:max-w-none",
          "top-0 left-0 translate-x-0 translate-y-0",
          "p-0 gap-0 rounded-none ring-0 bg-foreground/95"
        )}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>{name} logosi</DialogTitle>
        </DialogHeader>
        <button
          type="button"
          onClick={onClose}
          aria-label="Yopish"
          className="absolute top-4 right-4 z-10 size-10 inline-flex items-center justify-center rounded-full text-white bg-foreground/40 hover:bg-foreground/60 transition-colors"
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

function EmptyState({ insideName }: { insideName: string | null }) {
  return (
    <div className="rounded-2xl ring-1 ring-foreground/10 bg-card shadow-sm px-6 py-12 text-center space-y-2">
      <Library
        className="size-7 mx-auto text-muted-foreground"
        aria-hidden
        strokeWidth={1.5}
      />
      <div className="space-y-0.5">
        <p className="text-sm font-medium">
          {insideName
            ? `${insideName} ichida hech qanday manba yo'q`
            : "Manbalar topilmadi"}
        </p>
        <p className="text-xs text-muted-foreground">
          {"Yuqoridagi tugma orqali birinchi manbani qo'shing."}
        </p>
      </div>
    </div>
  );
}
