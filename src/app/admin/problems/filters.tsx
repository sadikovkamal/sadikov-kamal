"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import {
  ArrowDownAZ,
  ArrowUpAZ,
  CalendarArrowDown,
  CalendarArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Hash,
  Library,
  Search,
  SlidersHorizontal,
  Tags,
  Wrench,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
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
  total,
}: {
  sourcesAvailable: FilterOption[];
  ageCategoriesAvailable: FilterOption[];
  topicsAvailable: FilterOption[];
  methodsAvailable: FilterOption[];
  sort: ProblemListSort;
  /** Matching-row count, shown next to the sort control. */
  total?: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [, startTransition] = useTransition();
  // Phones only: the facet controls live in a collapsible panel.
  const [panelOpen, setPanelOpen] = useState(false);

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
  const level = params.get("level");
  const levelLabel = level && /^[0-5]$/.test(level) ? `Daraja ${level}` : null;

  // Facets only (search has its own box) — drives the phone toggle badge.
  const facetCount =
    (solutionsLabel ? 1 : 0) +
    (levelLabel ? 1 : 0) +
    sourceCodes.length +
    ageCategoryCodes.length +
    topicCodes.length +
    methodCodes.length;
  const activeFilterCount =
    (search ? 1 : 0) +
    (solutionsLabel ? 1 : 0) +
    (levelLabel ? 1 : 0) +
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
    next.delete("level");
    push(next);
  }

  function setLevel(value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set("level", value);
    else next.delete("level");
    push(next);
  }

  function setSolutions(value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set("solutions", value);
    else next.delete("solutions");
    push(next);
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Row 1: search + (phone) filter toggle + sort */}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="flex items-center gap-2 sm:contents">
          <SearchBox
            initial={search}
            onCommit={(v) => {
              const next = new URLSearchParams(params.toString());
              if (v) next.set("q", v);
              else next.delete("q");
              push(next);
            }}
          />
          <button
            type="button"
            onClick={() => setPanelOpen((o) => !o)}
            aria-expanded={panelOpen}
            aria-controls="problems-filter-panel"
            className={cn(
              "btn h-11 shrink-0 sm:hidden",
              facetCount > 0 &&
                "border-acc bg-acc-soft text-acc-ink hover:bg-acc-soft"
            )}
          >
            <SlidersHorizontal aria-hidden />
            Filtr
            {facetCount > 0 && <span className="mono tnum">· {facetCount}</span>}
            <ChevronDown
              className={cn(
                "size-3.5! opacity-70 transition-transform",
                panelOpen && "rotate-180"
              )}
              aria-hidden
            />
          </button>
        </div>

        {/* Facets. Phones: a collapsible panel under the search; ≥640:
            an inline wrap row next to the search. */}
        <div
          id="problems-filter-panel"
          className={cn(
            "flex-col gap-2 rounded-[12px] border border-line bg-s1 p-3 sm:flex sm:flex-1 sm:flex-row sm:flex-wrap sm:items-center sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0",
            panelOpen ? "flex rise" : "hidden"
          )}
        >
          <p className="cap sm:hidden">Filtrlar</p>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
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
          </div>
          <label className="flex flex-col gap-1.5 sm:contents">
            <span className="lbl sm:sr-only">Yechim</span>
            <select
              aria-label="Yechim bo'yicha filtr"
              value={solutionsLabel ? solutions! : ""}
              onChange={(e) => setSolutions(e.target.value)}
              className={cn(
                "inp h-11 text-base sm:h-[30px] sm:w-auto sm:text-[12.5px]",
                solutionsLabel && "border-acc text-acc-ink"
              )}
            >
              <option value="">Yechim: barchasi</option>
              <option value="yes">Yechimi bor</option>
              <option value="no">Yechimi yo&apos;q</option>
            </select>
          </label>
          <label className="flex flex-col gap-1.5 sm:contents">
            <span className="lbl sm:sr-only">Daraja</span>
            <select
              aria-label="Daraja bo'yicha filtr"
              value={levelLabel ? level! : ""}
              onChange={(e) => setLevel(e.target.value)}
              className={cn(
                "inp h-11 text-base sm:h-[30px] sm:w-auto sm:text-[12.5px]",
                levelLabel && "border-acc text-acc-ink"
              )}
            >
              <option value="">Daraja: barchasi</option>
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  Daraja {n}
                </option>
              ))}
            </select>
          </label>
          <div className="sm:hidden">
            <SortMenu sort={sort} onChange={setSort} block />
          </div>
        </div>

        <div className="hidden sm:ml-auto sm:flex sm:items-center sm:gap-3">
          {typeof total === "number" && (
            <span className="subtle tnum text-[12.5px] whitespace-nowrap">
              {total.toLocaleString("en-US").replace(/,/g, " ")} ta mos
            </span>
          )}
          <SortMenu sort={sort} onChange={setSort} />
        </div>
      </div>

      {/* Active filter chips */}
      {activeFilterCount > 0 && (
        <div
          className="flex flex-wrap items-center gap-1.5"
          aria-label="Faol filtrlar"
          role="group"
        >
          {search && (
            <ActiveChip
              label={`«${search}»`}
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
          {levelLabel && <ActiveChip label={levelLabel} onRemove={() => setLevel("")} />}
          <button
            type="button"
            onClick={clearAll}
            className="btn sm g relative after:absolute after:-inset-y-1.5 after:inset-x-0 sm:after:hidden"
          >
            Tozalash
          </button>
        </div>
      )}
      {typeof total === "number" && (
        <p className="subtle tnum -mt-1 text-[12.5px] sm:hidden">
          {total.toLocaleString("en-US").replace(/,/g, " ")} ta mos
        </p>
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
  const inputRef = useRef<HTMLInputElement>(null);

  // "/" focuses the search from anywhere on the page (unless the user is
  // already typing into a field).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.isContentEditable ||
          t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.tagName === "SELECT")
      ) {
        return;
      }
      e.preventDefault();
      inputRef.current?.focus();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        commit(value.trim());
      }}
      className="relative min-w-0 flex-1 sm:max-w-[320px] sm:min-w-[220px]"
    >
      <Search
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink3"
        aria-hidden
      />
      <input
        ref={inputRef}
        type="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Matn, P-kod yoki tashqi ID bo'yicha qidirish…"
        className="inp h-11 pr-10 pl-9 text-base sm:h-8 sm:text-[13px] [&::-webkit-search-cancel-button]:hidden"
        aria-label="Masala qidirish"
      />
      {value ? (
        <button
          type="button"
          onClick={() => {
            setValue("");
            commit("");
          }}
          className="absolute top-1/2 right-1 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-md text-ink3 hover:bg-s2 hover:text-ink sm:size-7"
          aria-label="Qidiruvni tozalash"
        >
          <X className="size-3.5" aria-hidden />
        </button>
      ) : (
        <span
          className="kbd pointer-events-none absolute top-1/2 right-2 hidden -translate-y-1/2 sm:inline-flex"
          aria-hidden
        >
          /
        </span>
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
          <button
            type="button"
            className={cn(
              "btn sm h-11 min-w-0 justify-start sm:h-[30px] sm:justify-center",
              shownCount > 0
                ? "border-transparent bg-acc-soft text-acc-ink hover:border-acc hover:bg-acc-soft"
                : "border-dashed bg-transparent text-ink2 hover:text-ink"
            )}
          >
            <span className="inline-flex min-w-0 items-center gap-1.5">
              {icon}
              <span className="truncate">{label}</span>
            </span>
            {shownCount > 0 && (
              <span className="mono tnum text-[11.5px]">· {shownCount}</span>
            )}
            <ChevronDown
              className="ml-auto size-3! opacity-60 sm:ml-0"
              aria-hidden
            />
          </button>
        }
      />
      <PopoverContent
        align="start"
        // Wider than the default w-72 so nested topic/source names
        // ("Ferma kichik teoremasi. Davomi…") don't truncate at depth ≥ 2.
        // max-w cap keeps it within the viewport on narrow screens.
        className="w-96 max-w-[calc(100vw-2rem)] gap-0 overflow-hidden p-0"
      >
        {options.length > 8 && (
          <div className="relative border-b border-line">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-ink3"
              aria-hidden
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Qidirish…"
              aria-label={`${label} bo'yicha qidirish`}
              className="h-11 w-full bg-transparent pr-3 pl-9 text-base text-ink outline-none placeholder:text-ink3 sm:h-9 sm:text-[13px]"
              autoFocus
            />
          </div>
        )}
        {hasNesting && !query && (
          <div className="flex items-center justify-end gap-1 border-b border-line px-2 py-1">
            <button
              type="button"
              onClick={expandAll}
              className="btn sm g h-8 px-2 text-[12px] sm:h-6"
            >
              Hammasini ochish
            </button>
            <button
              type="button"
              onClick={collapseAll}
              className="btn sm g h-8 px-2 text-[12px] sm:h-6"
            >
              Yopish
            </button>
          </div>
        )}
        <div className="max-h-[min(20rem,50dvh)] overflow-auto overscroll-contain py-1">
          {visible.length === 0 ? (
            <p className="subtle px-3 py-6 text-center text-[13px]">
              <span className="math mr-1.5 text-[15px]">∅</span>
              Topilmadi
            </p>
          ) : (
            visible.map((o) => {
              const isSelected = current.includes(o.id);
              const isExpanded = expanded.has(o.id);
              const indent = 6 + o.depth * 14;
              const disabledRow = mode === "leaf-only" && o.hasChildren;
              return (
                <div
                  key={o.id}
                  className={cn(
                    "group/row flex items-center gap-1 pr-2.5 text-[13.5px] transition-colors hover:bg-s2",
                    isSelected && "bg-acc-soft hover:bg-acc-soft"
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
                      className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-ink3 hover:bg-s3 hover:text-ink sm:size-6"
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
                    <span className="size-9 shrink-0 sm:size-6" aria-hidden />
                  )}

                  {/* Row body — toggles selection. In leaf-only mode
                      parents (rows with hasChildren) are disabled and
                      the click is a no-op. */}
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={isSelected}
                    onClick={() => {
                      if (disabledRow) return;
                      toggleSelect(o.id);
                    }}
                    disabled={disabledRow}
                    title={
                      disabledRow
                        ? "Faqat ichki turkum tanlanadi — bu guruh"
                        : undefined
                    }
                    className={cn(
                      "flex min-h-11 min-w-0 flex-1 items-center gap-2.5 text-left text-ink sm:min-h-8",
                      disabledRow && "cursor-default text-ink3"
                    )}
                  >
                    <span
                      className={cn(
                        "inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors",
                        isSelected
                          ? "border-acc bg-acc text-white"
                          : "border-line2 bg-bg",
                        disabledRow && "opacity-40"
                      )}
                      aria-hidden
                    >
                      {isSelected && (
                        <Check className="size-3" strokeWidth={2.5} />
                      )}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{o.name}</span>
                    {o.hasChildren && (
                      <span className="cap shrink-0 text-[10px]">guruh</span>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>
        {current.length > 0 && (
          <div className="flex items-center justify-between gap-2 border-t border-line bg-bg px-3 py-1.5">
            <span className="subtle tnum text-[12px]">
              {current.length} ta tanlangan
            </span>
            <button
              type="button"
              onClick={() => change([])}
              className="btn sm g h-9 sm:h-7"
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
  block = false,
}: {
  sort: ProblemListSort;
  onChange: (field: ProblemListSort["field"], dir: "asc" | "desc") => void;
  /** Full-width trigger (phone filter panel). */
  block?: boolean;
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
          <button
            type="button"
            aria-label={`Tartiblash: ${current?.label ?? "standart"}`}
            className={cn(
              "btn sm g h-11 sm:h-[30px]",
              block && "w-full justify-start border-line2 bg-s2"
            )}
          >
            <CurrentIcon className="size-3.5" />
            <span>{current?.label ?? "Tartiblash"}</span>
            <ChevronDown
              className={cn("size-3! opacity-60", block && "ml-auto")}
              aria-hidden
            />
          </button>
        }
      />
      <PopoverContent align="end" className="w-60 gap-0.5 p-1">
        {SORT_OPTIONS.map((opt) => {
          const isActive =
            sort.field === opt.field && sort.direction === opt.direction;
          const Icon = opt.icon;
          return (
            <button
              key={`${opt.field}-${opt.direction}`}
              type="button"
              aria-pressed={isActive}
              onClick={() => {
                onChange(opt.field, opt.direction);
                setOpen(false);
              }}
              className={cn(
                "flex min-h-11 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13.5px] text-ink2 hover:bg-s2 hover:text-ink sm:min-h-8",
                isActive && "bg-acc-soft text-acc-ink hover:bg-acc-soft hover:text-acc-ink"
              )}
            >
              <Icon className="size-3.5 shrink-0" aria-hidden />
              <span className="flex-1">{opt.label}</span>
              {isActive && <Check className="size-3.5" aria-hidden />}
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
  // The whole chip is the remove button (board: "Mavzu: Algebra ✕").
  // The ::after extends the hit area to 44px on phones.
  return (
    <button
      type="button"
      onClick={onRemove}
      aria-label={`${kind ? `${kind}: ` : ""}${label} — olib tashlash`}
      className="btn sm relative h-8 max-w-full gap-1.5 border-transparent bg-acc-soft px-2.5 text-acc-ink after:absolute after:-inset-y-1.5 after:inset-x-0 hover:border-acc hover:bg-acc-soft sm:h-7 sm:after:hidden"
    >
      {kind && <span className="opacity-70">{kind}:</span>}
      <span className="max-w-[180px] truncate font-medium">{label}</span>
      <X className="size-3! opacity-80" aria-hidden />
    </button>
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
