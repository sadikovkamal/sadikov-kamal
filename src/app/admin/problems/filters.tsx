"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import {
  ArrowDownAZ,
  ArrowUpAZ,
  CalendarArrowDown,
  CalendarArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Filter,
  Hash,
  Library,
  Search,
  Tags,
  Wrench,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { withDescendants } from "@/lib/taxonomy/hierarchy";
import type { ProblemListSort } from "@/lib/problems/queries";

export interface FilterOption {
  id: string;
  code: string;
  name: string;
  /** Parent id for nested taxonomies (sources, topics). null = root. */
  parentId?: string | null;
}

interface FlatNode extends FilterOption {
  depth: number;
  hasChildren: boolean;
}

/**
 * DFS-flatten a nested taxonomy into a list of `{...node, depth}` so the
 * popover can render it as an indented tree without recursion in JSX.
 *
 * Only descends into a parent if its id is in `expanded` — collapsed
 * subtrees stay hidden. `hasChildren` is attached to every node so the
 * row can decide whether to render an expand chevron.
 *
 * Orphans (parentId points to a missing node) surface at depth 0 so
 * they don't silently disappear from the picker.
 */
function flattenTree(
  items: FilterOption[],
  expanded: ReadonlySet<string>
): FlatNode[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const childrenOf = new Map<string | null, FilterOption[]>();
  for (const it of items) {
    const key =
      it.parentId && byId.has(it.parentId) ? it.parentId : null;
    const arr = childrenOf.get(key) ?? [];
    arr.push(it);
    childrenOf.set(key, arr);
  }
  for (const arr of childrenOf.values()) {
    arr.sort((a, b) =>
      (a.code || a.name).localeCompare(b.code || b.name)
    );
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
 * Collect the chain of ancestor ids for a node, so search results can
 * pre-expand the tree around any selected match.
 */
function ancestorIds(
  items: FilterOption[],
  id: string
): string[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const out: string[] = [];
  let cur = byId.get(id);
  while (cur?.parentId) {
    const parent = byId.get(cur.parentId);
    if (!parent) break;
    out.push(parent.id);
    cur = parent;
  }
  return out;
}

/**
 * The full filter bar above the problems list.
 *
 * URL is the source of truth. Each control reads its current value from
 * the URL and pushes a new query string on change — bookmarks and back-
 * navigation work for free.
 *
 *   q             → free-text search
 *   source        → CSV of source UUIDs
 *   ageCategory   → CSV of age category UUIDs
 *   topic         → CSV of topic UUIDs
 *   sortField     → createdAt | code
 *   sortDir       → asc | desc
 */
export function ProblemsFilterBar({
  sourcesAvailable,
  ageCategoriesAvailable,
  topicsAvailable,
  methodsAvailable,
  sort,
}: {
  sourcesAvailable: FilterOption[];
  ageCategoriesAvailable: FilterOption[];
  topicsAvailable: FilterOption[];
  methodsAvailable: FilterOption[];
  sort: ProblemListSort;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [, startTransition] = useTransition();

  const search = params.get("q") ?? "";
  // The filter pipeline carries codes from URL → state → popover →
  // back to URL. No UUID lives anywhere here.
  const sourceCodes = csv(params.get("source"));
  const ageCategoryCodes = csv(params.get("ageCategory"));
  const topicCodes = csv(params.get("topic"));
  const methodCodes = csv(params.get("method"));
  const solutions = params.get("solutions");
  const solutionsLabel =
    solutions === "yes" ? "Yechimi bor" : solutions === "no" ? "Yechimi yo'q" : null;

  const activeFilterCount =
    (search ? 1 : 0) +
    (solutionsLabel ? 1 : 0) +
    sourceCodes.length +
    ageCategoryCodes.length +
    topicCodes.length +
    methodCodes.length;

  // Code-keyed views of the dictionaries. The FilterPopover keys
  // everything by `option.id`; in this view, that id IS the code,
  // and `parentId` is the parent's code. This is the *only* place
  // we materialise codes — the rest of the bar just passes them.
  const sourceOptionsByCode = useMemo<FilterOption[]>(() => {
    const idToCode = new Map(sourcesAvailable.map((s) => [s.id, s.code]));
    return sourcesAvailable.map((s) => ({
      id: s.code,
      code: s.code,
      name: s.name,
      parentId: s.parentId ? (idToCode.get(s.parentId) ?? null) : null,
    }));
  }, [sourcesAvailable]);
  const ageOptionsByCode = useMemo<FilterOption[]>(
    () =>
      ageCategoriesAvailable.map((c) => ({
        id: c.code,
        code: c.code,
        name: c.name,
        parentId: null,
      })),
    [ageCategoriesAvailable]
  );
  const topicOptionsByCode = useMemo<FilterOption[]>(() => {
    const idToCode = new Map(topicsAvailable.map((t) => [t.id, t.code]));
    return topicsAvailable.map((t) => ({
      id: t.code,
      code: t.code,
      name: t.name,
      parentId: t.parentId ? (idToCode.get(t.parentId) ?? null) : null,
    }));
  }, [topicsAvailable]);
  const methodOptionsByCode = useMemo<FilterOption[]>(() => {
    const idToCode = new Map(methodsAvailable.map((m) => [m.id, m.code]));
    return methodsAvailable.map((m) => ({
      id: m.code,
      code: m.code,
      name: m.name,
      parentId: m.parentId ? (idToCode.get(m.parentId) ?? null) : null,
    }));
  }, [methodsAvailable]);

  const sourceByCode = useMemo(
    () => new Map(sourcesAvailable.map((s) => [s.code, s])),
    [sourcesAvailable]
  );
  const ageByCode = useMemo(
    () => new Map(ageCategoriesAvailable.map((c) => [c.code, c])),
    [ageCategoriesAvailable]
  );
  const topicByCode = useMemo(
    () => new Map(topicsAvailable.map((t) => [t.code, t])),
    [topicsAvailable]
  );
  const methodByCode = useMemo(
    () => new Map(methodsAvailable.map((m) => [m.code, m])),
    [methodsAvailable]
  );

  // Filters and search add one history entry per committed change (Back
  // undoes a filter); sort only re-orders the same result, so it replaces.
  function push(next: URLSearchParams, how: "push" | "replace" = "push") {
    next.delete("page"); // any filter change resets to page 1
    startTransition(() => {
      const qs = next.toString();
      router[how](qs ? `${pathname}?${qs}` : pathname);
    });
  }

  function setCsv(key: string, ids: string[]) {
    const next = new URLSearchParams(params.toString());
    if (ids.length === 0) next.delete(key);
    else next.set(key, ids.join(","));
    push(next);
  }

  function setSort(field: ProblemListSort["field"], direction: "asc" | "desc") {
    const next = new URLSearchParams(params.toString());
    next.set("sortField", field);
    next.set("sortDir", direction);
    push(next, "replace");
  }

  function clearAll() {
    const next = new URLSearchParams(params.toString());
    next.delete("q");
    next.delete("source");
    next.delete("ageCategory");
    next.delete("topic");
    next.delete("method");
    next.delete("solutions");
    push(next);
  }

  function setSolutions(value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set("solutions", value);
    else next.delete("solutions");
    push(next);
  }

  return (
    <div className="space-y-2">
      {/* Primary row: search + filter popovers + sort */}
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox
          initial={search}
          onCommit={(v) => {
            const next = new URLSearchParams(params.toString());
            if (v) next.set("q", v);
            else next.delete("q");
            push(next);
          }}
        />

        <FilterPopover
          label="Manba"
          icon={<Library className="size-3.5" aria-hidden />}
          count={sourceCodes.length}
          options={sourceOptionsByCode}
          selected={sourceCodes}
          onChange={(codes) => setCsv("source", codes)}
          commitOnClose
        />
        <FilterPopover
          label="Yosh toifasi"
          icon={<Hash className="size-3.5" aria-hidden />}
          count={ageCategoryCodes.length}
          options={ageOptionsByCode}
          selected={ageCategoryCodes}
          onChange={(codes) => setCsv("ageCategory", codes)}
          commitOnClose
        />
        <FilterPopover
          label="Mavzular"
          icon={<Tags className="size-3.5" aria-hidden />}
          count={topicCodes.length}
          options={topicOptionsByCode}
          selected={topicCodes}
          onChange={(codes) => setCsv("topic", codes)}
          commitOnClose
        />
        <FilterPopover
          label="Metodlar"
          icon={<Wrench className="size-3.5" aria-hidden />}
          count={methodCodes.length}
          options={methodOptionsByCode}
          selected={methodCodes}
          onChange={(codes) => setCsv("method", codes)}
          commitOnClose
        />
        <select
          aria-label="Yechim bo'yicha filtr"
          value={solutionsLabel ? solutions! : ""}
          onChange={(e) => setSolutions(e.target.value)}
          className="h-7 rounded-lg border border-input bg-background px-2 text-[0.8rem] outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <option value="">Yechim: barchasi</option>
          <option value="yes">Yechimi bor</option>
          <option value="no">Yechimi yo&apos;q</option>
        </select>

        <div className="ml-auto">
          <SortMenu sort={sort} onChange={setSort} />
        </div>
      </div>

      {/* Active filter chips */}
      {activeFilterCount > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider text-muted-foreground font-medium">
            <Filter className="size-3" aria-hidden />
            Filterlar
          </span>
          {search && (
            <ActiveChip
              label={`"${search}"`}
              onRemove={() => {
                const next = new URLSearchParams(params.toString());
                next.delete("q");
                push(next);
              }}
            />
          )}
          {sourceCodes.map((code) => {
            const s = sourceByCode.get(code);
            if (!s) return null;
            return (
              <ActiveChip
                key={`s-${code}`}
                label={s.name}
                kind="Manba"
                onRemove={() =>
                  setCsv(
                    "source",
                    sourceCodes.filter((x) => x !== code)
                  )
                }
              />
            );
          })}
          {ageCategoryCodes.map((code) => {
            const c = ageByCode.get(code);
            if (!c) return null;
            return (
              <ActiveChip
                key={`a-${code}`}
                label={c.name}
                kind="Yosh"
                onRemove={() =>
                  setCsv(
                    "ageCategory",
                    ageCategoryCodes.filter((x) => x !== code)
                  )
                }
              />
            );
          })}
          {topicCodes.map((code) => {
            const t = topicByCode.get(code);
            if (!t) return null;
            return (
              <ActiveChip
                key={`t-${code}`}
                label={t.name}
                kind="Mavzu"
                onRemove={() =>
                  setCsv("topic", topicCodes.filter((x) => x !== code))
                }
              />
            );
          })}
          {methodCodes.map((code) => {
            const m = methodByCode.get(code);
            if (!m) return null;
            return (
              <ActiveChip
                key={`m-${code}`}
                label={m.name}
                kind="Metod"
                onRemove={() =>
                  setCsv(
                    "method",
                    methodCodes.filter((x) => x !== code)
                  )
                }
              />
            );
          })}
          {solutionsLabel && (
            <ActiveChip label={solutionsLabel} onRemove={() => setSolutions("")} />
          )}
          <button
            type="button"
            onClick={clearAll}
            className="text-[11px] text-muted-foreground hover:text-foreground underline underline-offset-2 px-1"
          >
            Tozalash
          </button>
        </div>
      )}
    </div>
  );
}

/* -------------------------- Search ------------------------------------ */

function SearchBox({
  initial,
  onCommit,
}: {
  initial: string;
  onCommit: (v: string) => void;
}) {
  const [value, setValue] = useState(initial);
  // Re-seed the input when the URL's query changes from outside the box
  // (chip removed, "Tozalash", Back/Forward) — but not when it merely
  // catches up with what this box committed, so text typed while the
  // navigation was pending (and the focus) survives.
  const [seen, setSeen] = useState(initial);
  const [committed, setCommitted] = useState(initial);
  if (initial !== seen) {
    setSeen(initial);
    if (initial !== committed) {
      setCommitted(initial);
      setValue(initial);
    }
  }
  const commit = (v: string) => {
    setCommitted(v);
    onCommit(v);
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        commit(value.trim());
      }}
      className="relative flex-1 min-w-[200px] max-w-sm"
    >
      <Search
        className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none"
        aria-hidden
      />
      <Input
        type="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Masala matni bo'yicha qidirish…"
        className="pl-8 pr-8 h-8 text-[13px]"
        aria-label="Masala qidirish"
      />
      {value && (
        <button
          type="button"
          onClick={() => {
            setValue("");
            commit("");
          }}
          className="absolute right-2 top-1/2 -translate-y-1/2 size-4 inline-flex items-center justify-center rounded text-muted-foreground hover:text-foreground"
          aria-label="Tozalash"
        >
          <X className="size-3.5" />
        </button>
      )}
    </form>
  );
}

/* -------------------------- Filter popover ---------------------------- */

/**
 * Generic multi-select popover with case-insensitive search and (for
 * nested taxonomies like sources / topics) a chevron-driven tree. Exported
 * because the bulk-edit dialog reuses it with the same picker semantics
 * the filter bar uses, so admins see one consistent UI.
 */
export function FilterPopover({
  label,
  icon,
  count,
  options,
  selected: committed,
  onChange,
  mode = "filter",
  commitOnClose = false,
}: {
  label: string;
  icon: React.ReactNode;
  count: number;
  options: FilterOption[];
  selected: string[];
  onChange: (ids: string[]) => void;
  /**
   * `"filter"` (default) lets parents be picked — the listing query
   * expands them to descendants on the server. `"leaf-only"` is used
   * by the bulk-edit dialog: parent rows render as disabled and click
   * is a no-op, so admins can't bulk-assign problems to a parent.
   */
  mode?: "filter" | "leaf-only";
  /**
   * Collect ticks locally and report them once, when the popover closes.
   * The filter bar uses this so each click isn't its own navigation (and
   * history entry); the bulk-edit dialog keeps the immediate default.
   */
  commitOnClose?: boolean;
}) {
  const [open, setOpen] = useState(false);
  // Uncommitted selection while the popover is open (commitOnClose only).
  const [draft, setDraft] = useState<string[] | null>(null);
  const current = draft ?? committed;
  const change = (ids: string[]) => {
    if (commitOnClose) setDraft(ids);
    else onChange(ids);
  };
  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!commitOnClose) return;
    if (next) {
      setDraft(committed);
      return;
    }
    if (draft && !sameSet(draft, committed)) onChange(draft);
    setDraft(null);
  };
  const [query, setQuery] = useState("");
  // Default collapsed — only root nodes visible until the admin clicks
  // a chevron. We pre-expand the ancestor chain of every already-
  // selected item so the popover opens with selections in view.
  const [expanded, setExpanded] = useState<Set<string>>(() => {
    const init = new Set<string>();
    for (const id of committed) {
      for (const a of ancestorIds(options, id)) init.add(a);
    }
    return init;
  });

  // When idle: indented tree honouring `expanded`. When the user types,
  // switch to a flat list of matches — flat search beats partial-tree
  // search at this scale and avoids confusing UX when matches are in
  // collapsed subtrees.
  const visible = useMemo<FlatNode[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return flattenTree(options, expanded);
    // Build a "has any child" set from the full options so search hits
    // for parents still register as parents — otherwise leaf-only mode
    // would render parent matches as enabled.
    const hasAnyChild = new Set<string>();
    for (const o of options) {
      if (o.parentId) hasAnyChild.add(o.parentId);
    }
    return options
      .filter((o) => o.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((o) => ({ ...o, depth: 0, hasChildren: hasAnyChild.has(o.id) }));
  }, [options, query, expanded]);

  function toggleSelect(id: string) {
    // Cascade so ticking a parent visually checks every descendant
    // (and unticking it strips them again). Selection becomes the
    // explicit list of every code that should match. Backend still
    // expands parents to descendants too as a safety net, so older
    // URLs that only contain the parent code keep working.
    const subtree = withDescendants(
      [id],
      options.map((o) => ({ id: o.id, parentId: o.parentId ?? null }))
    );
    if (current.includes(id)) {
      const drop = new Set(subtree);
      change(current.filter((x) => !drop.has(x)));
    } else {
      const next = new Set(current);
      for (const x of subtree) next.add(x);
      change(Array.from(next));
    }
  }

  function toggleExpand(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function expandAll() {
    setExpanded(new Set(options.filter((o) => o.parentId !== null).map((o) => o.parentId!)));
  }
  function collapseAll() {
    setExpanded(new Set());
  }
  const hasNesting = options.some((o) => o.parentId);
  const shownCount = draft ? draft.length : count;

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={cn(
              "gap-1.5",
              shownCount > 0 &&
                "ring-1 ring-[var(--accent-brand)]/30 bg-[var(--accent-brand-soft)]/40"
            )}
          >
            <span className="inline-flex items-center gap-1.5">
              {icon}
              {label}
            </span>
            {shownCount > 0 && (
              <span className="inline-flex items-center justify-center min-w-4 h-4 rounded-full bg-[var(--accent-brand)] text-white text-[10px] font-medium tabular-nums px-1">
                {shownCount}
              </span>
            )}
            <ChevronDown className="size-3 opacity-60" aria-hidden />
          </Button>
        }
      />
      <PopoverContent
        align="start"
        // Wider than the default w-72 so nested topic/source names
        // ("Ferma kichik teoremasi. Davomi…") don't truncate at depth ≥ 2.
        // max-w cap keeps it within the viewport on narrow screens.
        className="w-96 max-w-[calc(100vw-2rem)] p-0"
      >
        {options.length > 8 && (
          <div className="relative border-b">
            <Search
              className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3 text-muted-foreground pointer-events-none"
              aria-hidden
            />
            <input
              type="text"
              aria-label={`${label}: qidirish`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Qidirish…"
              className="w-full bg-transparent pl-8 pr-2 py-2 text-xs outline-none placeholder:text-muted-foreground"
              autoFocus
            />
          </div>
        )}
        {hasNesting && !query && (
          <div className="flex items-center justify-end gap-2 border-b px-2 py-1 text-[10px] text-muted-foreground">
            <button
              type="button"
              onClick={expandAll}
              className="hover:text-foreground underline underline-offset-2"
            >
              Hammasini ochish
            </button>
            <span aria-hidden>·</span>
            <button
              type="button"
              onClick={collapseAll}
              className="hover:text-foreground underline underline-offset-2"
            >
              Yopish
            </button>
          </div>
        )}
        <div className="max-h-64 overflow-auto py-1">
          {visible.length === 0 ? (
            <p className="px-3 py-4 text-center text-xs text-muted-foreground">
              Topilmadi
            </p>
          ) : (
            visible.map((o) => {
              const isSelected = current.includes(o.id);
              const isExpanded = expanded.has(o.id);
              const indent = 6 + o.depth * 14;
              return (
                <div
                  key={o.id}
                  className={cn(
                    "group/row flex items-center gap-1 pr-2.5 text-sm hover:bg-muted/60 transition-colors",
                    isSelected && "bg-[var(--accent-brand-soft)]/60"
                  )}
                  style={{ paddingLeft: `${indent}px` }}
                >
                  {/* Expand chevron — only for parents in tree mode */}
                  {o.hasChildren ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleExpand(o.id);
                      }}
                      className="shrink-0 size-5 inline-flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-muted/80"
                      aria-label={
                        isExpanded ? `${o.name}ni yopish` : `${o.name}ni ochish`
                      }
                      aria-expanded={isExpanded}
                    >
                      <ChevronRight
                        className={cn(
                          "size-3.5 transition-transform",
                          isExpanded && "rotate-90"
                        )}
                      />
                    </button>
                  ) : (
                    <span className="shrink-0 size-5" aria-hidden />
                  )}

                  {/* Row body — toggles selection. In leaf-only mode
                      parents (rows with hasChildren) are disabled and
                      the click is a no-op. */}
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={isSelected}
                    onClick={() => {
                      if (mode === "leaf-only" && o.hasChildren) return;
                      toggleSelect(o.id);
                    }}
                    disabled={mode === "leaf-only" && o.hasChildren}
                    title={
                      mode === "leaf-only" && o.hasChildren
                        ? "Faqat ichki turkum tanlanadi — bu guruh"
                        : undefined
                    }
                    className={cn(
                      "flex-1 min-w-0 flex items-center gap-2 py-1.5 text-left",
                      mode === "leaf-only" &&
                        o.hasChildren &&
                        "cursor-default text-muted-foreground"
                    )}
                  >
                    <span
                      className={cn(
                        "shrink-0 size-4 rounded-[4px] border inline-flex items-center justify-center transition-colors",
                        isSelected
                          ? "bg-[var(--accent-brand)] border-[var(--accent-brand)] text-white"
                          : "border-foreground/20"
                      )}
                      aria-hidden
                    >
                      {isSelected && (
                        <Check
                          className="size-3"
                          strokeWidth={2.5}
                          aria-hidden
                        />
                      )}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{o.name}</span>
                    {o.hasChildren && (
                      <span className="text-[10px] text-muted-foreground tabular-nums shrink-0">
                        guruh
                      </span>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>
        {current.length > 0 && (
          <div className="flex items-center justify-between border-t px-2 py-1.5 text-[11px]">
            <span className="text-muted-foreground tabular-nums">
              {current.length} ta tanlangan
            </span>
            <button
              type="button"
              onClick={() => change([])}
              className="text-muted-foreground hover:text-foreground underline underline-offset-2"
            >
              Tozalash
            </button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/* -------------------------- Sort menu --------------------------------- */

const SORT_OPTIONS: Array<{
  field: ProblemListSort["field"];
  direction: "asc" | "desc";
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    field: "createdAt",
    direction: "desc",
    label: "Yangi qo'shilgan",
    icon: CalendarArrowDown,
  },
  {
    field: "createdAt",
    direction: "asc",
    label: "Eski qo'shilgan",
    icon: CalendarArrowUp,
  },
  { field: "code", direction: "desc", label: "Kod (Z → A)", icon: ArrowDownAZ },
  { field: "code", direction: "asc", label: "Kod (A → Z)", icon: ArrowUpAZ },
];

function SortMenu({
  sort,
  onChange,
}: {
  sort: ProblemListSort;
  onChange: (field: ProblemListSort["field"], dir: "asc" | "desc") => void;
}) {
  const [open, setOpen] = useState(false);
  const current = SORT_OPTIONS.find(
    (o) => o.field === sort.field && o.direction === sort.direction
  );
  const CurrentIcon = current?.icon ?? CalendarArrowDown;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button type="button" variant="outline" size="sm" className="gap-1.5">
            <CurrentIcon className="size-3.5" />
            <span>{current?.label ?? "Tartiblash"}</span>
            <ChevronDown className="size-3 opacity-60" aria-hidden />
          </Button>
        }
      />
      <PopoverContent align="end" className="w-56 p-1">
        {SORT_OPTIONS.map((opt) => {
          const isActive =
            sort.field === opt.field && sort.direction === opt.direction;
          const Icon = opt.icon;
          return (
            <button
              key={`${opt.field}-${opt.direction}`}
              type="button"
              onClick={() => {
                onChange(opt.field, opt.direction);
                setOpen(false);
              }}
              className={cn(
                "w-full flex items-center gap-2 px-2 py-1.5 rounded text-sm text-left hover:bg-muted/60",
                isActive && "bg-[var(--accent-brand-soft)]/60 font-medium"
              )}
            >
              <Icon className="size-3.5 text-muted-foreground" aria-hidden />
              <span className="flex-1">{opt.label}</span>
              {isActive && (
                <Check
                  className="size-3.5 text-[var(--accent-brand-strong)]"
                  aria-hidden
                />
              )}
            </button>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}

/* -------------------------- Active chip ------------------------------- */

function ActiveChip({
  label,
  kind,
  onRemove,
}: {
  label: string;
  kind?: string;
  onRemove: () => void;
}) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full ring-1 ring-foreground/10 bg-card px-2 py-0.5 text-[11px]">
      {kind && (
        <span className="text-muted-foreground">{kind}:</span>
      )}
      <span className="font-medium max-w-[160px] truncate">{label}</span>
      <button
        type="button"
        onClick={onRemove}
        className="size-3.5 inline-flex items-center justify-center rounded-full hover:bg-muted text-muted-foreground hover:text-foreground"
        aria-label={`${kind ? `${kind}: ` : ""}${label} — olib tashlash`}
      >
        <X className="size-2.5" />
      </button>
    </span>
  );
}

function sameSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((x) => set.has(x));
}

function csv(value: string | null): string[] {
  if (!value) return [];
  return value.split(",").map((s) => s.trim()).filter(Boolean);
}
