"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Pencil, Search } from "lucide-react";
import { EmptyState } from "@/components/grafit";
import { cn } from "@/lib/utils";
import { SelectCheckbox } from "../_components/taxonomy-delete";

/** Neutral node shape shared by the topics and methods trees. */
export interface TaxNode {
  id: string;
  code: string;
  name: string;
  /** Rolled-up problem count. */
  count: number;
  children: TaxNode[];
}

/**
 * Grafit taxonomy tree (board 41 · Taksonomiya): chevron + indentation,
 * mono code column, problem count on the right. Parents toggle; leaves
 * link to the problems list filtered by that node. The edit action is a
 * compact icon button that is always visible on touch devices and
 * revealed on hover/focus where a mouse is present. Indentation is capped
 * on phones so deep branches stay readable at 360px.
 */
export function TaxonomyTreeView({
  nodes,
  noun,
  hrefFor,
  onEdit,
  editingId,
  emptyTitle,
  emptyBody,
  emptyAction,
  searchPlaceholder,
  selection,
}: {
  nodes: TaxNode[];
  /** "mavzu" / "metod" — used in counts and aria labels. */
  noun: string;
  hrefFor: (code: string) => string;
  onEdit: (id: string) => void;
  editingId: string | null;
  emptyTitle: string;
  emptyBody: string;
  emptyAction?: React.ReactNode;
  searchPlaceholder: string;
  /** Row checkboxes + "hammasini belgilash" (admin bulk delete). */
  selection?: { selected: ReadonlySet<string>; onChange: (next: Set<string>) => void };
}) {
  const allParentIds = useMemo(() => collectParentIds(nodes), [nodes]);
  const totalCount = useMemo(() => countNodes(nodes), [nodes]);

  // Default: everything collapsed. With ~175 seeded topics the fully
  // expanded view is a wall of text; admins start at the root level and
  // drill down. "Hammasini ochish" restores the full view.
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(allParentIds));
  const [search, setSearch] = useState("");
  const q = search.trim().toLowerCase();

  // Search: keep matches + their ancestors, force-expand the ancestors.
  const filter = useMemo(() => {
    if (!q) return null;
    const allow = new Set<string>();
    const open = new Set<string>();
    let matches = 0;
    const walk = (n: TaxNode, anc: string[]) => {
      if (n.name.toLowerCase().includes(q) || n.code.toLowerCase().includes(q)) {
        matches++;
        allow.add(n.id);
        for (const a of anc) {
          allow.add(a);
          open.add(a);
        }
      }
      for (const c of n.children) walk(c, [...anc, n.id]);
    };
    for (const n of nodes) walk(n, []);
    return { allow, open, matches };
  }, [q, nodes]);

  const allCollapsed = collapsed.size === allParentIds.length;

  // "Select all" covers what the list shows: every node, or the search's
  // matches while searching.
  const allIds = useMemo(() => collectIds(nodes), [nodes]);
  const scopeIds = useMemo(
    () => (filter ? allIds.filter((id) => matchesOf(nodes, q).has(id)) : allIds),
    [filter, allIds, nodes, q]
  );
  const selectedInScope = selection ? scopeIds.filter((id) => selection.selected.has(id)).length : 0;
  function toggleSelect(id: string, on: boolean) {
    if (!selection) return;
    const next = new Set(selection.selected);
    if (on) next.add(id);
    else next.delete(id);
    selection.onChange(next);
  }
  function toggleAll(on: boolean) {
    if (!selection) return;
    const next = new Set(selection.selected);
    for (const id of scopeIds) {
      if (on) next.add(id);
      else next.delete(id);
    }
    selection.onChange(next);
  }

  function toggle(id: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  if (nodes.length === 0) {
    return (
      <section className="card rise d1">
        <EmptyState glyph="∅" title={emptyTitle} actions={emptyAction}>
          {emptyBody}
        </EmptyState>
      </section>
    );
  }

  const rows: React.ReactNode[] = [];
  const pushRows = (ns: TaxNode[], depth: number) => {
    for (const n of ns) {
      if (filter && !filter.allow.has(n.id)) continue;
      const hasChildren = n.children.length > 0;
      const isCollapsed = collapsed.has(n.id) && !filter?.open.has(n.id);
      rows.push(
        <TreeRow
          key={n.id}
          node={n}
          depth={depth}
          hasChildren={hasChildren}
          isCollapsed={isCollapsed}
          selected={editingId === n.id}
          highlight={!!q && n.name.toLowerCase().includes(q)}
          href={hrefFor(n.code)}
          noun={noun}
          onToggle={() => toggle(n.id)}
          onEdit={() => onEdit(n.id)}
          checked={selection ? selection.selected.has(n.id) : undefined}
          onCheck={(on) => toggleSelect(n.id, on)}
        />
      );
      if (hasChildren && !isCollapsed) pushRows(n.children, depth + 1);
    }
  };
  pushRows(nodes, 0);

  return (
    <section className="card rise d1 min-w-0 overflow-hidden" aria-label={`${noun} daraxti`}>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2.5 sm:px-3.5">
        {selection && (
          <label className="flex min-h-11 items-center gap-2 pr-1 text-[12.5px] text-ink2 sm:min-h-0">
            <SelectCheckbox
              label={filter ? "Topilganlarning hammasini belgilash" : "Hammasini belgilash"}
              checked={scopeIds.length > 0 && selectedInScope === scopeIds.length}
              indeterminate={selectedInScope > 0}
              onChange={toggleAll}
            />
            <span className="max-sm:sr-only">Hammasi</span>
          </label>
        )}
        <label className="relative min-w-0 flex-1 sm:max-w-64">
          <span className="sr-only">{searchPlaceholder}</span>
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-ink3"
            aria-hidden
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={searchPlaceholder}
            className="inp h-11 pl-8 text-base sm:h-[30px] md:text-[13px]"
          />
        </label>
        {allParentIds.length > 0 && !q && (
          <button
            type="button"
            className="btn sm g max-sm:h-11"
            onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(allParentIds))}
          >
            {allCollapsed ? (
              <>
                <ChevronsUpDown aria-hidden />
                Hammasini ochish
              </>
            ) : (
              <>
                <ChevronsDownUp aria-hidden />
                Hammasini yopish
              </>
            )}
          </button>
        )}
        <span className="mono tnum ml-auto text-[12px] text-ink3" aria-live="polite">
          {filter ? `${filter.matches} / ${totalCount}` : totalCount} {noun}
        </span>
      </div>

      <div className="hidden grid-cols-[minmax(0,1fr)_96px_64px_40px] gap-2 border-b border-line px-3.5 py-2 sm:grid">
        <span className="cap pl-7">Nomi</span>
        <span className="cap">Kod</span>
        <span className="cap text-right">Masala</span>
        <span />
      </div>

      {rows.length === 0 ? (
        <p className="px-4 py-10 text-center text-[13px] text-ink3">
          «{search.trim()}» bo&apos;yicha hech narsa topilmadi.
        </p>
      ) : (
        <ul className="flex flex-col p-1.5 text-[13.5px]">{rows}</ul>
      )}
    </section>
  );
}

function TreeRow({
  node,
  depth,
  hasChildren,
  isCollapsed,
  selected,
  highlight,
  href,
  noun,
  onToggle,
  onEdit,
  checked,
  onCheck,
}: {
  node: TaxNode;
  depth: number;
  hasChildren: boolean;
  isCollapsed: boolean;
  selected: boolean;
  highlight: boolean;
  href: string;
  noun: string;
  onToggle: () => void;
  onEdit: () => void;
  /** Undefined: no checkbox. */
  checked?: boolean;
  onCheck: (on: boolean) => void;
}) {
  const Chevron = isCollapsed ? ChevronRight : ChevronDown;
  const mainCls =
    "grid min-h-11 min-w-0 flex-1 grid-cols-[20px_minmax(0,1fr)_auto] items-center gap-2 rounded-[7px] py-1.5 pr-1 pl-[calc(min(var(--d),3)*14px+6px)] text-left outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-acc-ink sm:min-h-9 sm:grid-cols-[20px_minmax(0,1fr)_96px_64px] sm:pl-[calc(min(var(--d),8)*22px+6px)]";
  const body = (
    <>
      {hasChildren ? (
        <Chevron className="size-4 justify-self-center text-ink3" aria-hidden />
      ) : (
        <span className="dot justify-self-center text-line2" aria-hidden />
      )}
      <span className="flex min-w-0 flex-col">
        <span
          className={cn(
            "truncate",
            depth === 0 ? "font-semibold text-ink" : "text-ink",
            highlight && "text-acc-ink"
          )}
        >
          {node.name}
        </span>
        <span className="mono truncate text-[11px] text-ink3 sm:hidden">{node.code}</span>
      </span>
      <span className="mono hidden truncate text-[11.5px] text-ink3 sm:block">{node.code}</span>
      <span className="mono tnum text-right text-[12.5px] text-ink2">{node.count}</span>
      <span className="sr-only">
        {hasChildren
          ? ` — ${isCollapsed ? "ochish" : "yopish"}`
          : ` — masalalarini ko'rish`}
      </span>
    </>
  );

  return (
    <li
      className={cn(
        "group flex items-center gap-1 rounded-[7px] transition-colors",
        selected ? "bg-s3 shadow-[inset_0_0_0_1px_var(--g-line2)]" : "hover:bg-s2"
      )}
      style={{ "--d": depth } as React.CSSProperties}
    >
      {checked !== undefined && (
        <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center sm:size-8">
          <SelectCheckbox label={`${node.name} — belgilash`} checked={checked} onChange={onCheck} />
        </label>
      )}
      {hasChildren ? (
        <button type="button" className={mainCls} aria-expanded={!isCollapsed} onClick={onToggle}>
          {body}
        </button>
      ) : (
        <Link href={href} className={cn(mainCls, "text-ink no-underline!")}>
          {body}
        </Link>
      )}
      <button
        type="button"
        onClick={onEdit}
        aria-label={`${node.name} — ${noun}ni tahrirlash`}
        className={cn(
          "btn sm g ic shrink-0 max-sm:size-11 sm:mr-1.5",
          "[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus-visible:opacity-100",
          selected && "opacity-100!"
        )}
      >
        <Pencil aria-hidden />
      </button>
    </li>
  );
}

function collectParentIds(nodes: TaxNode[]): string[] {
  const ids: string[] = [];
  const walk = (ns: TaxNode[]) => {
    for (const n of ns) {
      if (n.children.length > 0) {
        ids.push(n.id);
        walk(n.children);
      }
    }
  };
  walk(nodes);
  return ids;
}

function collectIds(nodes: TaxNode[]): string[] {
  const ids: string[] = [];
  const walk = (ns: TaxNode[]) => {
    for (const n of ns) {
      ids.push(n.id);
      walk(n.children);
    }
  };
  walk(nodes);
  return ids;
}

function matchesOf(nodes: TaxNode[], q: string): Set<string> {
  const out = new Set<string>();
  const walk = (ns: TaxNode[]) => {
    for (const n of ns) {
      if (n.name.toLowerCase().includes(q) || n.code.toLowerCase().includes(q)) out.add(n.id);
      walk(n.children);
    }
  };
  walk(nodes);
  return out;
}

function countNodes(nodes: TaxNode[]): number {
  let c = 0;
  const walk = (ns: TaxNode[]) => {
    for (const n of ns) {
      c++;
      walk(n.children);
    }
  };
  walk(nodes);
  return c;
}
