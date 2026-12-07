"use client";

import { useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Layers,
  Search,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

/**
 * Single-select parent picker for nested taxonomies (topics, methods).
 *
 * The original implementation used a flat `<Select>` that listed every
 * node depth-first with indentation — fine for a flat list of ~10
 * entries, painful once the tree grows to ~175 nested topics. This
 * picker mirrors the filter popover instead: a chevron-driven tree
 * that starts fully collapsed, with an optional search that
 * auto-expands ancestors of matches.
 *
 * Single-select semantics: clicking a row sets it as the parent and
 * closes the popover. A dedicated "Asosiy …" row at the top clears the
 * parent (root). Caller controls which ids appear via `options` — to
 * block self-parenting and descendants (cycle prevention), filter them
 * out before passing in.
 */
export interface NestedParentPickerOption {
  id: string;
  name: string;
  parentId: string | null;
}

interface TreeNode {
  option: NestedParentPickerOption;
  children: TreeNode[];
}

function buildTree(options: NestedParentPickerOption[]): TreeNode[] {
  const ids = new Set(options.map((o) => o.id));
  const byParent = new Map<string | null, NestedParentPickerOption[]>();
  for (const o of options) {
    // If parentId points at a node that was filtered out (e.g. the
    // current edit target), reparent to root so the orphan still
    // shows up in the picker.
    const key = o.parentId && ids.has(o.parentId) ? o.parentId : null;
    const arr = byParent.get(key) ?? [];
    arr.push(o);
    byParent.set(key, arr);
  }
  for (const arr of byParent.values()) {
    arr.sort((a, b) => a.name.localeCompare(b.name));
  }
  function build(parentId: string | null): TreeNode[] {
    const kids = byParent.get(parentId) ?? [];
    return kids.map((option) => ({ option, children: build(option.id) }));
  }
  return build(null);
}

function collectParentIds(nodes: TreeNode[]): string[] {
  const out: string[] = [];
  function walk(ns: TreeNode[]) {
    for (const n of ns) {
      if (n.children.length > 0) {
        out.push(n.option.id);
        walk(n.children);
      }
    }
  }
  walk(nodes);
  return out;
}

export function NestedParentPicker({
  id,
  options,
  value,
  onChange,
  noneLabel,
  searchPlaceholder = "Qidirish…",
}: {
  /** Optional id for the trigger button — pairs with a parent <Label htmlFor>. */
  id?: string;
  options: NestedParentPickerOption[];
  /** Selected id, or null when the parent is "root". */
  value: string | null;
  onChange: (id: string | null) => void;
  /** Label for the "root / no parent" choice (e.g. "Asosiy mavzu"). */
  noneLabel: string;
  searchPlaceholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const tree = useMemo(() => buildTree(options), [options]);
  const allParentIds = useMemo(() => collectParentIds(tree), [tree]);

  // Default to fully collapsed. The whole point of this picker over the
  // previous flat Select is that the admin starts with a scannable list
  // of roots and drills down only into the branch they care about.
  const [collapsed, setCollapsed] = useState<Set<string>>(
    () => new Set(allParentIds)
  );

  const searchLower = search.trim().toLowerCase();
  const visible = useMemo(() => {
    if (!searchLower) {
      return {
        allow: null as Set<string> | null,
        expandedExtra: new Set<string>(),
      };
    }
    const allow = new Set<string>();
    const expandedExtra = new Set<string>();
    function walk(node: TreeNode, ancestors: string[]) {
      const matches = node.option.name.toLowerCase().includes(searchLower);
      if (matches) {
        allow.add(node.option.id);
        for (const a of ancestors) {
          allow.add(a);
          expandedExtra.add(a);
        }
      }
      for (const child of node.children) {
        walk(child, [...ancestors, node.option.id]);
      }
    }
    for (const root of tree) walk(root, []);
    return { allow, expandedExtra };
  }, [searchLower, tree]);

  function toggleCollapse(targetId: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(targetId)) next.delete(targetId);
      else next.add(targetId);
      return next;
    });
  }

  function pick(targetId: string | null) {
    onChange(targetId);
    setOpen(false);
    setSearch("");
  }

  const selectedName = value
    ? (options.find((o) => o.id === value)?.name ?? null)
    : null;
  // Ancestor names of the selection ("Algebra / Tengsizliklar"), so the
  // trigger shows where in the tree the parent sits.
  const selectedTrail = useMemo(() => {
    if (!value) return [] as string[];
    const byId = new Map(options.map((o) => [o.id, o]));
    const trail: string[] = [];
    let cur = byId.get(value)?.parentId ?? null;
    let guard = 0;
    while (cur && guard++ < 32) {
      const o = byId.get(cur);
      if (!o) break;
      trail.unshift(o.name);
      cur = o.parentId;
    }
    return trail;
  }, [options, value]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            id={id}
            className="inp flex h-11 items-center gap-2 text-left text-base hover:border-ink3 aria-expanded:border-acc aria-expanded:shadow-[0_0_0_3px_var(--g-acc-soft)] sm:h-9 md:text-[13.5px]"
          >
            {selectedName ? (
              <span className="flex min-w-0 flex-1 items-center gap-1">
                {selectedTrail.length > 0 && (
                  <span className="max-w-[55%] shrink-0 truncate text-ink3">
                    {selectedTrail.join(" / ")} /
                  </span>
                )}
                <span className="truncate text-ink">{selectedName}</span>
              </span>
            ) : (
              <span className="flex min-w-0 flex-1 items-center gap-2 text-ink2">
                <Layers className="size-3.5 shrink-0 text-ink3" aria-hidden />
                <span className="truncate">{noneLabel}</span>
              </span>
            )}
            <ChevronsUpDown className="size-4 shrink-0 text-ink3" aria-hidden />
          </button>
        }
      />
      <PopoverContent
        className="w-(--anchor-width) max-w-[calc(100vw-2rem)] min-w-64 gap-0 overflow-hidden p-0"
        align="start"
      >
        {/* Search — flat string-match across all node names, with
            ancestor auto-expansion so a deep match doesn't hide behind
            a collapsed parent. */}
        <label className="flex items-center gap-2 border-b border-line px-3">
          <Search className="size-3.5 shrink-0 text-ink3" aria-hidden />
          <span className="sr-only">{searchPlaceholder}</span>
          <input
            type="text"
            aria-label={searchPlaceholder}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={searchPlaceholder}
            className="h-11 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink3 sm:h-10 md:text-[13.5px]"
          />
        </label>

        <div className="max-h-[min(320px,50dvh)] overflow-auto overscroll-contain p-1">
          {/* Root / "no parent" choice — always rendered first so the
              admin can clear a previously-set parent in one click. */}
          <button
            type="button"
            onClick={() => pick(null)}
            aria-pressed={value === null}
            className={cn(
              "flex min-h-11 w-full items-center gap-2 rounded-[7px] px-2 text-left text-[13.5px] transition-colors sm:min-h-9",
              value === null ? "bg-acc-soft font-medium text-acc-ink" : "text-ink2 hover:bg-s2 hover:text-ink"
            )}
          >
            <span className="size-5 shrink-0" aria-hidden />
            <Layers className="size-3.5 shrink-0 text-ink3" aria-hidden />
            <span className="flex-1">{noneLabel}</span>
            {value === null && <Check className="size-3.5 shrink-0 text-acc-ink" aria-hidden />}
          </button>

          {tree.length === 0 ? (
            <p className="px-3 py-6 text-center text-[12.5px] text-ink3">
              {searchLower ? "Topilmadi" : "Bo'sh"}
            </p>
          ) : (
            <TreeRows
              nodes={tree}
              depth={0}
              collapsed={collapsed}
              expandedExtra={visible.expandedExtra}
              allow={visible.allow}
              selectedId={value}
              onToggleCollapse={toggleCollapse}
              onPick={pick}
            />
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function TreeRows({
  nodes,
  depth,
  collapsed,
  expandedExtra,
  allow,
  selectedId,
  onToggleCollapse,
  onPick,
}: {
  nodes: TreeNode[];
  depth: number;
  collapsed: Set<string>;
  /** Ancestor ids that should be force-expanded because a descendant matched a search. */
  expandedExtra: Set<string>;
  /** When non-null, only ids in this set may render. */
  allow: Set<string> | null;
  selectedId: string | null;
  onToggleCollapse: (id: string) => void;
  onPick: (id: string) => void;
}): React.ReactNode {
  return (
    <>
      {nodes.map((node) => {
        if (allow && !allow.has(node.option.id)) return null;
        const hasChildren = node.children.length > 0;
        const isCollapsed =
          collapsed.has(node.option.id) &&
          !expandedExtra.has(node.option.id);
        const isSelected = selectedId === node.option.id;
        const Chevron = isCollapsed ? ChevronRight : ChevronDown;

        return (
          <div key={node.option.id}>
            <div
              className={cn(
                "flex items-center gap-1 rounded-[7px] pr-2 text-[13.5px] transition-colors",
                isSelected ? "bg-acc-soft" : "hover:bg-s2"
              )}
              style={{ paddingLeft: `${Math.min(depth, 6) * 14 + 4}px` }}
            >
              {hasChildren ? (
                <button
                  type="button"
                  onClick={(e) => {
                    // Chevron is its own click target — clicking it must
                    // expand/collapse without also selecting the node.
                    e.stopPropagation();
                    onToggleCollapse(node.option.id);
                  }}
                  className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-ink3 hover:bg-s3 hover:text-ink sm:size-7"
                  aria-label={`${node.option.name} — ${isCollapsed ? "ochish" : "yopish"}`}
                  aria-expanded={!isCollapsed}
                >
                  <Chevron className="size-3.5" aria-hidden />
                </button>
              ) : (
                <span className="inline-flex size-9 shrink-0 items-center justify-center sm:size-7" aria-hidden>
                  <span className="dot text-line2" />
                </span>
              )}
              <button
                type="button"
                onClick={() => onPick(node.option.id)}
                className={cn(
                  "flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 text-left sm:min-h-9",
                  isSelected ? "font-medium text-acc-ink" : depth === 0 ? "font-medium text-ink" : "text-ink2 hover:text-ink"
                )}
                aria-pressed={isSelected}
              >
                <span className="flex-1 truncate">{node.option.name}</span>
                {isSelected && <Check className="size-3.5 shrink-0 text-acc-ink" aria-hidden />}
              </button>
            </div>

            {hasChildren && !isCollapsed && (
              <TreeRows
                nodes={node.children}
                depth={depth + 1}
                collapsed={collapsed}
                expandedExtra={expandedExtra}
                allow={allow}
                selectedId={selectedId}
                onToggleCollapse={onToggleCollapse}
                onPick={onPick}
              />
            )}
          </div>
        );
      })}
    </>
  );
}
