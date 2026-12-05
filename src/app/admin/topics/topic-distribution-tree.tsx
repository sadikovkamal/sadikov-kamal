"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown } from "lucide-react";
import { buildTopicTree, type TopicTreeNode } from "@/lib/taxonomy/topic-codes";
import type { TopicWithCount } from "@/lib/taxonomy/queries";
import { cn } from "@/lib/utils";

type Node = TopicTreeNode<TopicWithCount>;

/**
 * "Mavzular bo'yicha" distribution (board 42 · Manba ichida): a topic
 * tree restricted to one source / age category, each row with a problem
 * count and a proportional bar. The topic name is a link to the problems
 * list filtered by that intersection (parents cascade server-side); the
 * chevron only toggles the subtree. Parents start open — the set is
 * already small.
 */
export function TopicDistributionTree({
  topics,
  hrefFor,
  hint = "bosilsa — filtrlangan masalalar ro'yxati ochiladi",
}: {
  topics: TopicWithCount[];
  hrefFor: (topicCode: string) => string;
  hint?: string;
}) {
  const tree = useMemo(() => buildTopicTree(topics), [topics]);
  const allParentIds = useMemo(() => collectParentIds(tree), [tree]);
  const max = useMemo(() => Math.max(1, ...tree.map((n) => n.topic.problemCount)), [tree]);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const allCollapsed = allParentIds.length > 0 && collapsed.size === allParentIds.length;

  function toggle(id: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const rows: React.ReactNode[] = [];
  const push = (ns: Node[], depth: number) => {
    for (const n of ns) {
      const hasChildren = n.children.length > 0;
      const isCollapsed = collapsed.has(n.topic.id);
      const Chevron = isCollapsed ? ChevronRight : ChevronDown;
      const pct = Math.round((n.topic.problemCount / max) * 100);
      rows.push(
        <li
          key={n.topic.id}
          style={{ "--d": depth } as React.CSSProperties}
          className="row-h grid min-h-11 grid-cols-[32px_minmax(0,1fr)_44px] items-center gap-x-2 rounded-[7px] pr-2 pl-[calc(min(var(--d),3)*12px)] sm:min-h-9 sm:grid-cols-[28px_minmax(0,240px)_minmax(0,1fr)_48px] sm:gap-x-4 sm:pl-[calc(min(var(--d),8)*18px)]"
        >
          {hasChildren ? (
            <button
              type="button"
              onClick={() => toggle(n.topic.id)}
              aria-expanded={!isCollapsed}
              aria-label={`${n.topic.name} — ${isCollapsed ? "ochish" : "yopish"}`}
              className="btn sm g ic size-8! text-ink3 sm:size-7!"
            >
              <Chevron aria-hidden />
            </button>
          ) : (
            <span className="dot justify-self-center text-line2" aria-hidden />
          )}
          <span className="flex min-w-0 flex-col gap-1.5 py-1.5">
            <Link
              href={hrefFor(n.topic.code)}
              className={cn(
                "truncate text-[13.5px] hover:text-acc-ink hover:underline",
                depth === 0 ? "font-semibold text-ink" : "text-ink2"
              )}
              title={`${n.topic.name} — masalalarini ochish`}
            >
              {n.topic.name}
            </Link>
            <span className="bar h-1 sm:hidden" aria-hidden>
              <i className={cn(depth > 0 && "opacity-60")} style={{ width: `${pct}%` }} />
            </span>
          </span>
          <span className="bar hidden sm:block" aria-hidden>
            <i className={cn(depth > 0 && "opacity-60")} style={{ width: `${pct}%` }} />
          </span>
          <span
            className={cn(
              "mono tnum text-right text-[12.5px]",
              depth === 0 ? "text-ink" : "text-ink3"
            )}
          >
            {n.topic.problemCount}
          </span>
        </li>
      );
      if (hasChildren && !isCollapsed) push(n.children, depth + 1);
    }
  };
  push(tree, 0);

  return (
    <section className="card flex min-w-0 flex-col gap-3 p-3 sm:p-5" aria-label="Mavzular bo'yicha">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1 sm:px-0">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="text-[15px] font-semibold text-ink">Mavzular bo&apos;yicha</h2>
          <p className="text-[12px] text-ink3">{hint}</p>
        </div>
        {allParentIds.length > 0 && (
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
      </div>
      <ul className="-mx-1 flex flex-col sm:mx-0">{rows}</ul>
    </section>
  );
}

function collectParentIds(nodes: Node[]): string[] {
  const ids: string[] = [];
  const walk = (ns: Node[]) => {
    for (const n of ns) {
      if (n.children.length > 0) {
        ids.push(n.topic.id);
        walk(n.children);
      }
    }
  };
  walk(nodes);
  return ids;
}
