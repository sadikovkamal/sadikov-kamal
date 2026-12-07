"use client";

import { useMemo, useState } from "react";
import {
  Check,
  ChevronRight,
  ChevronsUpDown,
  Library,
  Search,
} from "lucide-react";
import Image from "next/image";
import { cn } from "@/lib/utils";
import { parentIdSet } from "@/lib/taxonomy/hierarchy";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

/**
 * Same data shape as the /admin/sources page passes around — id, code,
 * name, parentId, and the pre-resolved logo URL.
 */
export interface SourcePickerNode {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
  logoPublicUrl: string | null;
}

interface FlatNode extends SourcePickerNode {
  depth: number;
  hasChildren: boolean;
}

/**
 * Single-select picker rendered as a collapsible nested tree. Mirrors
 * the topic picker UX so the form feels consistent across taxonomies:
 *
 *   1. Trigger shows the selected source (logo + name).
 *   2. Popover opens with all top-level sources visible.
 *   3. Chevron toggles a parent open/closed without selecting it.
 *   4. Clicking the row body selects that source (closes popover).
 *   5. Search collapses the tree to a flat list of matches.
 *
 * Default collapsed — admins drill into the branch they care about
 * instead of scrolling past everyone else's. Selecting an already-
 * selected node opens with that node's ancestors auto-expanded so the
 * current pick is visible.
 */
export function SourcePicker({
  id,
  available,
  value,
  onChange,
}: {
  /** Id for the trigger button — pairs with a <Label htmlFor>. */
  id?: string;
  available: SourcePickerNode[];
  value: string | null;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const byId = useMemo(() => {
    const map = new Map<string, SourcePickerNode>();
    for (const s of available) map.set(s.id, s);
    return map;
  }, [available]);

  const ancestorChain = useMemo(() => {
    if (!value) return [] as string[];
    const out: string[] = [];
    let cur = byId.get(value);
    while (cur?.parentId) {
      const parent = byId.get(cur.parentId);
      if (!parent) break;
      out.push(parent.id);
      cur = parent;
    }
    return out;
  }, [value, byId]);

  // Pre-expand the selected node's ancestor chain so an admin who
  // re-opens the picker sees their current pick in context.
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(ancestorChain)
  );

  const visible = useMemo<FlatNode[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return flattenTree(available, expanded);
    return available
      .filter((s) => s.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((s) => ({ ...s, depth: 0, hasChildren: false }));
  }, [available, expanded, query]);

  function toggleExpand(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const parentSet = useMemo(
    () =>
      parentIdSet(
        available.map((s) => ({ id: s.id, parentId: s.parentId }))
      ),
    [available]
  );

  function pick(id: string) {
    if (parentSet.has(id)) return;
    onChange(id);
    setOpen(false);
    // Defer cleanup so the close animation doesn't flicker.
    setTimeout(() => {
      setQuery("");
    }, 150);
  }

  const selected =
    value && byId.get(value) && !parentSet.has(value)
      ? byId.get(value)!
      : null;
  const hasNesting = available.some((s) => s.parentId);
  // Root-first ancestor names for the "A › B › C" path on the trigger.
  const selectedPath = selected
    ? [...ancestorChain]
        .reverse()
        .map((id) => byId.get(id)?.name)
        .filter((n): n is string => Boolean(n))
    : [];

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setQuery("");
      }}
    >
      <PopoverTrigger
        render={
          <button
            id={id}
            type="button"
            className={cn(
              "flex min-h-11 w-full items-center gap-2.5 rounded-[8px] border bg-bg px-2.5 py-1.5 text-left transition-[border-color,box-shadow] outline-none hover:border-ink3 focus-visible:border-acc focus-visible:shadow-[0_0_0_3px_var(--g-acc-soft)] md:min-h-9 md:py-1",
              open
                ? "border-acc shadow-[0_0_0_3px_var(--g-acc-soft)]"
                : "border-line2"
            )}
          >
            {selected ? (
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <PickerLogo
                  name={selected.name}
                  publicUrl={selected.logoPublicUrl}
                  size="sm"
                />
                <span className="min-w-0 flex-1 truncate text-[13.5px] md:text-[13px]">
                  {selectedPath.map((n, i) => (
                    <span key={i} className="text-ink3">
                      {n}
                      <span aria-hidden className="mx-1">
                        ›
                      </span>
                    </span>
                  ))}
                  <span className="font-medium text-ink">{selected.name}</span>
                </span>
                <span className="mono hidden shrink-0 text-[11px] text-ink3 sm:inline">
                  {selected.code}
                </span>
              </span>
            ) : (
              <span className="flex-1 text-[13.5px] text-ink3 md:text-[13px]">
                Manbani tanlang…
              </span>
            )}
            <ChevronsUpDown className="size-4 shrink-0 text-ink3" aria-hidden />
          </button>
        }
      />
      <PopoverContent
        className="w-[min(max(var(--anchor-width),320px),calc(100vw-16px))] gap-0 overflow-hidden p-0"
        align="start"
        sideOffset={8}
      >
        {/* Search */}
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Search className="size-4 shrink-0 text-ink3" aria-hidden />
          <input
            type="text"
            aria-label="Manba qidirish"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Manba qidirish…"
            className="h-11 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink3 md:h-10 md:text-sm"
          />
        </div>

        {/* Expand/collapse helpers — only show in tree mode */}
        {hasNesting && !query && (
          <div className="flex items-center justify-end gap-1 border-b border-line px-1.5 py-1">
            <button
              type="button"
              onClick={() =>
                setExpanded(
                  new Set(
                    available
                      .filter((s) => s.parentId !== null)
                      .map((s) => s.parentId!)
                  )
                )
              }
              className="btn sm g h-8 px-2 text-[12px] max-md:h-10"
            >
              Hammasini ochish
            </button>
            <button
              type="button"
              onClick={() => setExpanded(new Set())}
              className="btn sm g h-8 px-2 text-[12px] max-md:h-10"
            >
              Yopish
            </button>
          </div>
        )}

        {/* Tree rows */}
        <div className="max-h-[min(360px,calc(var(--available-height,60vh)-110px))] overflow-auto overscroll-contain p-1.5">
          {visible.length === 0 ? (
            <p className="subtle px-3 py-6 text-center text-[13px]">
              Topilmadi
            </p>
          ) : (
            visible.map((node) => {
              const isSelected = value === node.id;
              const isExpanded = expanded.has(node.id);
              const isGroup = parentSet.has(node.id);
              return (
                <div
                  key={node.id}
                  className={cn(
                    "group flex min-h-11 items-center gap-1 rounded-[6px] pr-2 text-[13.5px] transition-colors md:min-h-9 md:text-[13px]",
                    isSelected ? "bg-acc-soft" : "hover:bg-s2"
                  )}
                  style={{ paddingLeft: `${4 + node.depth * 18}px` }}
                >
                  {/* Expand chevron */}
                  {node.hasChildren ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleExpand(node.id);
                      }}
                      className="inline-flex size-8 shrink-0 items-center justify-center rounded-[6px] text-ink3 hover:bg-s3 hover:text-ink md:size-6"
                      aria-label={isExpanded ? `${node.name}ni yopish` : `${node.name}ni ochish`}
                      aria-expanded={isExpanded}
                    >
                      <ChevronRight
                        className={cn(
                          "size-3.5 transition-transform",
                          isExpanded && "rotate-90"
                        )}
                        aria-hidden
                      />
                    </button>
                  ) : (
                    <span className="size-8 shrink-0 md:size-6" aria-hidden />
                  )}

                  {/* Row body — picks this source (groups expand instead) */}
                  <button
                    type="button"
                    onClick={() =>
                      isGroup ? toggleExpand(node.id) : pick(node.id)
                    }
                    aria-pressed={isGroup ? undefined : isSelected}
                    title={
                      isGroup
                        ? "Faqat ichki manba tanlanadi — bu guruh"
                        : undefined
                    }
                    className={cn(
                      "flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-[4px] text-left outline-none focus-visible:outline-2 focus-visible:outline-acc-ink md:min-h-9",
                      isGroup ? "text-ink2" : "text-ink"
                    )}
                  >
                    <PickerLogo
                      name={node.name}
                      publicUrl={node.logoPublicUrl}
                      size="sm"
                    />
                    <span
                      className={cn(
                        "min-w-0 flex-1 truncate",
                        isSelected && "font-medium text-acc-ink",
                        isGroup && "font-medium"
                      )}
                    >
                      {node.name}
                    </span>
                    {node.hasChildren && (
                      <span className="mono shrink-0 text-[10.5px] text-ink3">
                        guruh
                      </span>
                    )}
                    {isSelected && (
                      <Check
                        className="size-3.5 shrink-0 text-acc-ink"
                        aria-hidden
                        strokeWidth={2.5}
                      />
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function flattenTree(
  items: SourcePickerNode[],
  expanded: ReadonlySet<string>
): FlatNode[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const childrenOf = new Map<string | null, SourcePickerNode[]>();
  for (const it of items) {
    const key =
      it.parentId && byId.has(it.parentId) ? it.parentId : null;
    const arr = childrenOf.get(key) ?? [];
    arr.push(it);
    childrenOf.set(key, arr);
  }
  for (const arr of childrenOf.values()) {
    arr.sort((a, b) => a.code.localeCompare(b.code));
  }
  const out: FlatNode[] = [];
  function walk(parentId: string | null, depth: number) {
    const kids = childrenOf.get(parentId) ?? [];
    for (const k of kids) {
      const hasChildren = (childrenOf.get(k.id)?.length ?? 0) > 0;
      out.push({ ...k, depth, hasChildren });
      if (hasChildren && expanded.has(k.id)) {
        walk(k.id, depth + 1);
      }
    }
  }
  walk(null, 0);
  return out;
}

/**
 * Logo with an icon fallback. Smaller variant used inside tree rows.
 */
function PickerLogo({
  name,
  publicUrl,
  size = "md",
}: {
  name: string;
  publicUrl: string | null;
  size?: "sm" | "md";
}) {
  const sizeClass = size === "sm" ? "size-6" : "size-8";
  const sizesAttr = size === "sm" ? "24px" : "32px";
  const iconSize = size === "sm" ? "size-3" : "size-4";
  if (publicUrl) {
    return (
      <div
        className={cn(
          "relative shrink-0 overflow-hidden rounded-[6px] border border-line bg-logo p-0.5",
          sizeClass
        )}
      >
        <Image
          src={publicUrl}
          alt={`${name} logo`}
          fill
          sizes={sizesAttr}
          className="object-contain"
        />
      </div>
    );
  }
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center rounded-[6px]",
        "bg-acc-soft text-acc-ink",
        sizeClass
      )}
      aria-hidden
    >
      <Library className={iconSize} strokeWidth={1.75} />
    </div>
  );
}
