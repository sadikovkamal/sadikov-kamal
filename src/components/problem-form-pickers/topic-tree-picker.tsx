"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Plus,
  Search,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { buildTopicTree, type TopicTreeNode } from "@/lib/taxonomy/topic-codes";
import { parentIdSet } from "@/lib/taxonomy/hierarchy";
import type { Topic } from "@/db/schema";

/**
 * Multi-select picker that mirrors /admin/topics: nested tree with
 * chevron expand/collapse, plus a checkbox per row. Rendered inside a
 * popover so the form stays compact when the picker isn't open.
 *
 * - Default collapsed so the first impression is the root taxonomy.
 * - Search filters by name (case-insensitive); matches auto-expand
 *   ancestors so the row stays visible.
 * - Selected topics are shown as removable chips inside the input-like
 *   field, followed by the popover trigger ("+ qo'shish").
 */
export function TopicTreePicker({
  id,
  available,
  value,
  onChange,
}: {
  /** Id for the trigger button — pairs with a <Label htmlFor>. */
  id?: string;
  available: Topic[];
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const tree = useMemo(() => buildTopicTree(available), [available]);

  // Parents (have children) can't hold a problem — render them
  // disabled and silently filter them out of `value` so stale drafts
  // don't keep the user stuck on a forbidden id.
  const parentSet = useMemo(
    () =>
      parentIdSet(
        available.map((t) => ({ id: t.id, parentId: t.parentId }))
      ),
    [available]
  );

  // Collapsed set — start with all parents collapsed.
  const allParentIds = useMemo(() => collectParentIds(tree), [tree]);
  const [collapsed, setCollapsed] = useState<Set<string>>(
    () => new Set(allParentIds)
  );

  // When searching, force-expand ancestors of every matching node so
  // results are visible even if their parent was collapsed.
  const searchLower = search.trim().toLowerCase();
  const visible = useMemo(() => {
    if (!searchLower) {
      return { allow: null as Set<string> | null, expandedExtra: new Set<string>() };
    }
    const allow = new Set<string>();
    const expandedExtra = new Set<string>();
    function walk(node: TopicTreeNode<Topic>, ancestors: string[]) {
      const matches = node.topic.name.toLowerCase().includes(searchLower);
      if (matches) {
        allow.add(node.topic.id);
        for (const a of ancestors) {
          allow.add(a);
          expandedExtra.add(a);
        }
      }
      for (const child of node.children) {
        walk(child, [...ancestors, node.topic.id]);
      }
    }
    for (const root of tree) walk(root, []);
    return { allow, expandedExtra };
  }, [searchLower, tree]);

  // A stale draft can still hold a parent id (the node gained children
  // later). It is not shown as selected, so drop it from the value too —
  // otherwise it would satisfy "at least one" validation and be submitted.
  useEffect(() => {
    if (value.some((v) => parentSet.has(v))) {
      onChange(value.filter((v) => !parentSet.has(v)));
    }
  }, [value, parentSet, onChange]);

  function toggleCollapse(id: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelect(id: string) {
    if (value.includes(id)) {
      // Always allow removal — so stale parent ids in `value` can be cleared.
      onChange(value.filter((v) => v !== id));
      return;
    }
    // Refuse to add a parent — leaf-only rule.
    if (parentSet.has(id)) return;
    onChange([...value, id]);
  }

  const selected = available.filter(
    (t) => value.includes(t.id) && !parentSet.has(t.id)
  );

  return (
    <div
      className={cn(
        "flex min-h-11 w-full flex-wrap items-center gap-1.5 rounded-[8px] border bg-bg px-1.5 py-1.5 transition-[border-color,box-shadow] md:min-h-9 md:py-1",
        open
          ? "border-acc shadow-[0_0_0_3px_var(--g-acc-soft)]"
          : "border-line2"
      )}
    >
      {/* Selected chips (removable) */}
      {selected.map((t) => (
        <span key={t.id} className="chip a h-7 gap-1 pr-0.5 md:h-6">
          <span className="max-w-[220px] truncate">{t.name}</span>
          <button
            type="button"
            aria-label={`${t.name} ni olib tashlash`}
            title="Olib tashlash"
            onClick={() => toggleSelect(t.id)}
            className="inline-flex size-6 items-center justify-center rounded-[4px] hover:bg-acc-soft md:size-5"
          >
            <X className="size-3" aria-hidden />
          </button>
        </span>
      ))}

      <Popover
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) setSearch("");
        }}
      >
        <PopoverTrigger
          render={
            <button
              id={id}
              type="button"
              className="flex min-h-8 min-w-[140px] flex-1 items-center justify-between gap-2 rounded-[6px] px-1.5 text-left text-[13px] text-ink3 outline-none hover:text-ink2 focus-visible:outline-2 focus-visible:outline-acc-ink md:min-h-7"
            >
              <span className="flex items-center gap-1.5">
                <Plus className="size-3.5" aria-hidden />
                {selected.length === 0 ? "Mavzularni tanlang…" : "qo'shish"}
              </span>
              <ChevronsUpDown className="size-3.5 shrink-0" aria-hidden />
            </button>
          }
        />
        <PopoverContent
          className="w-[min(400px,calc(100vw-16px))] gap-0 overflow-hidden p-0"
          align="start"
          sideOffset={8}
        >
          {/* Search bar */}
          <div className="flex items-center gap-2 border-b border-line px-3">
            <Search className="size-4 shrink-0 text-ink3" aria-hidden />
            <input
              type="text"
              aria-label="Mavzu qidirish"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Mavzu qidirish…"
              className="h-11 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink3 md:h-10 md:text-sm"
            />
          </div>

          {/* Tree */}
          <div
            role="group"
            aria-label="Mavzular"
            className="max-h-[min(360px,calc(var(--available-height,60vh)-110px))] overflow-auto overscroll-contain p-1.5"
          >
            {tree.length === 0 ? (
              <p className="subtle px-3 py-6 text-center text-[13px]">
                Mavzular topilmadi
              </p>
            ) : (
              <TreeRows
                nodes={tree}
                depth={0}
                collapsed={collapsed}
                expandedExtra={visible.expandedExtra}
                allow={visible.allow}
                selectedIds={value}
                parentSet={parentSet}
                onToggleCollapse={toggleCollapse}
                onToggleSelect={toggleSelect}
              />
            )}
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-line px-3 py-2">
            <p className="subtle text-[11.5px]">
              {"Faqat ichki mavzu tanlanadi — guruhlar ochiladi."}
            </p>
            <span className="mono shrink-0 text-[11px] text-ink3 tnum">
              {selected.length} ta
            </span>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

function TreeRows({
  nodes,
  depth,
  collapsed,
  expandedExtra,
  allow,
  selectedIds,
  parentSet,
  onToggleCollapse,
  onToggleSelect,
}: {
  nodes: TopicTreeNode<Topic>[];
  depth: number;
  collapsed: Set<string>;
  /** Ancestor IDs that should be temporarily expanded because of a search match. */
  expandedExtra: Set<string>;
  /** When set, only nodes whose IDs are in this set may render. */
  allow: Set<string> | null;
  selectedIds: string[];
  /** Parents — render disabled and ignore clicks on their row body. */
  parentSet: Set<string>;
  onToggleCollapse: (id: string) => void;
  onToggleSelect: (id: string) => void;
}): React.ReactNode {
  return (
    <>
      {nodes.map((node) => {
        if (allow && !allow.has(node.topic.id)) return null;
        const hasChildren = node.children.length > 0;
        const isCollapsed =
          collapsed.has(node.topic.id) && !expandedExtra.has(node.topic.id);
        const isSelected = selectedIds.includes(node.topic.id);
        const Chevron = isCollapsed ? ChevronRight : ChevronDown;

        return (
          <div key={node.topic.id}>
            <div
              role={parentSet.has(node.topic.id) ? undefined : "checkbox"}
              aria-checked={parentSet.has(node.topic.id) ? undefined : isSelected}
              tabIndex={parentSet.has(node.topic.id) ? undefined : 0}
              className={cn(
                "group flex min-h-11 items-center gap-2 rounded-[6px] pr-2 text-[13.5px] transition-colors md:min-h-8 md:text-[13px]",
                parentSet.has(node.topic.id)
                  ? "cursor-pointer text-ink2 hover:bg-s2"
                  : "cursor-pointer text-ink hover:bg-s2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-acc-ink",
                isSelected && "bg-acc-soft hover:bg-acc-soft"
              )}
              style={{ paddingLeft: `${depth * 18 + 4}px` }}
              aria-disabled={parentSet.has(node.topic.id) || undefined}
              aria-label={
                parentSet.has(node.topic.id) ? undefined : node.topic.name
              }
              title={
                parentSet.has(node.topic.id)
                  ? "Faqat ichki mavzu tanlanadi — bu guruh"
                  : undefined
              }
              onClick={() => {
                // Group rows can't be picked — clicking them expands instead.
                if (parentSet.has(node.topic.id)) {
                  if (hasChildren) onToggleCollapse(node.topic.id);
                  return;
                }
                onToggleSelect(node.topic.id);
              }}
              onKeyDown={(e) => {
                if (parentSet.has(node.topic.id)) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onToggleSelect(node.topic.id);
                }
              }}
            >
              {hasChildren ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleCollapse(node.topic.id);
                  }}
                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-[6px] text-ink3 hover:bg-s3 hover:text-ink md:size-6"
                  aria-label={
                    isCollapsed
                      ? `${node.topic.name}ni ochish`
                      : `${node.topic.name}ni yopish`
                  }
                  aria-expanded={!isCollapsed}
                >
                  <Chevron className="size-3.5" aria-hidden />
                </button>
              ) : (
                <span className="size-8 shrink-0 md:size-6" aria-hidden />
              )}

              {/* Checkbox-like indicator (leaf rows only) */}
              {!parentSet.has(node.topic.id) && (
                <span
                  className={cn(
                    "flex size-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors",
                    isSelected
                      ? "border-acc bg-acc text-white"
                      : "border-line2 bg-bg"
                  )}
                  aria-hidden
                >
                  {isSelected && <Check className="size-3" strokeWidth={3} />}
                </span>
              )}

              <span
                className={cn(
                  "min-w-0 flex-1 truncate",
                  isSelected && "font-medium text-acc-ink",
                  parentSet.has(node.topic.id) && "font-medium"
                )}
              >
                {node.topic.name}
              </span>
              {parentSet.has(node.topic.id) && (
                <span className="mono shrink-0 text-[10.5px] text-ink3">
                  guruh
                </span>
              )}
            </div>

            {hasChildren && !isCollapsed && (
              <TreeRows
                nodes={node.children}
                depth={depth + 1}
                collapsed={collapsed}
                expandedExtra={expandedExtra}
                allow={allow}
                selectedIds={selectedIds}
                parentSet={parentSet}
                onToggleCollapse={onToggleCollapse}
                onToggleSelect={onToggleSelect}
              />
            )}
          </div>
        );
      })}
    </>
  );
}

function collectParentIds(nodes: TopicTreeNode<Topic>[]): string[] {
  const ids: string[] = [];
  function walk(ns: TopicTreeNode<Topic>[]) {
    for (const n of ns) {
      if (n.children.length > 0) {
        ids.push(n.topic.id);
        walk(n.children);
      }
    }
  }
  walk(nodes);
  return ids;
}
