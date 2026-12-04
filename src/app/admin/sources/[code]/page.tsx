import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { ageCategories, sources } from "@/db/schema";
import { getOwnerScope } from "@/lib/auth/scope";
import {
  listSourcesWithCounts,
  listTopicsForSource,
} from "@/lib/taxonomy/queries";
import { Button } from "@/components/ui/button";
import { SourceLogo } from "../source-logo";
import { SourceAgeCategoryFilter } from "./source-age-category-filter";
import { SourceTopicsTree } from "./source-topics-tree";

/**
 * Per-source landing page: shown when a *leaf* source is clicked in the
 * explorer. Lists every topic that actually has problems in this source
 * as a tree, with each leaf clickable into a (source × topic) filtered
 * problems list.
 *
 * Parents in the source taxonomy don't reach this page — clicking a
 * parent card on /admin/sources navigates with `?parent=<code>` instead
 * and stays in the explorer view.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  return {
    title: `${code} — Admin`,
  };
}

export default async function SourceTopicsPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { ownerId } = await getOwnerScope();
  const { code } = await params;
  const sp = await searchParams;

  // Resolve the public S###### code to the internal UUID, then pull
  // everything we need for the header (source + parent chain + logo)
  // and the topics-used-in-this-source tree.
  const [source] = await db
    .select()
    .from(sources)
    // Codes are per owner: another teacher's code is a 404 here.
    .where(and(eq(sources.ownerId, ownerId), eq(sources.code, code)))
    .limit(1);
  if (!source) notFound();

  // `?ageCategory=A000006,A000007` — same csv convention the problems
  // list uses. Empty / missing = no age restriction.
  const ageCsv = Array.isArray(sp.ageCategory)
    ? sp.ageCategory.join(",")
    : sp.ageCategory;
  const selectedAgeCategoryCodes = (ageCsv ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const [allSources, allAgeCategories] = await Promise.all([
    listSourcesWithCounts(ownerId),
    db
      .select({
        id: ageCategories.id,
        code: ageCategories.code,
        name: ageCategories.name,
      })
      .from(ageCategories)
      .where(eq(ageCategories.ownerId, ownerId))
      .orderBy(ageCategories.code),
  ]);
  const ageCodeToId = new Map(
    allAgeCategories.map((a) => [a.code, a.id])
  );
  const selectedAgeIds = selectedAgeCategoryCodes
    .map((c) => ageCodeToId.get(c))
    .filter((id): id is string => !!id);

  const topicsForSource = await listTopicsForSource(
    ownerId,
    source.id,
    selectedAgeIds.length > 0 ? selectedAgeIds : undefined
  );

  // Walk back up the source tree so the breadcrumb shows the full path
  // (Manbalar > Olimpiadalar > IMO 2024) instead of a bare title.
  const byId = new Map(allSources.map((s) => [s.id, s]));
  const chain: typeof allSources = [];
  let cur = byId.get(source.id) ?? null;
  while (cur) {
    chain.unshift(cur);
    cur = cur.parentId ? byId.get(cur.parentId) ?? null : null;
  }
  // The current source is the last entry; the parents above it become
  // the breadcrumb links.
  const ancestors = chain.slice(0, -1);
  const logoPublicUrl =
    byId.get(source.id)?.logoPublicUrl ?? null;

  // Total problems in this source — same number that lives on the
  // explorer card, useful as a sanity number at the top of the page.
  const totalProblems = byId.get(source.id)?.problemCount ?? 0;

  const children = allSources.filter((s) => s.parentId === source.id);

  const backHref = source.parentId
    ? `/admin/sources?parent=${byId.get(source.parentId)?.code ?? ""}`
    : "/admin/sources";

  return (
    <div className="space-y-5 max-w-5xl">
      {/* Back + breadcrumb */}
      <div className="flex items-center gap-2 flex-wrap">
        <Button
          variant="ghost"
          size="sm"
          nativeButton={false}
          render={
            <Link href={backHref}>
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
          {ancestors.map((a) => (
            <span key={a.id} className="flex items-center gap-1">
              <ChevronRight className="size-3" aria-hidden />
              <Link
                href={`/admin/sources?parent=${a.code}`}
                className="hover:text-foreground transition-colors"
              >
                {a.name}
              </Link>
            </span>
          ))}
          <span className="flex items-center gap-1">
            <ChevronRight className="size-3" aria-hidden />
            <span className="text-foreground/80 font-medium">
              {source.name}
            </span>
          </span>
        </nav>
      </div>

      {/* Header card — logo, name and the three numbers that matter.
          The age-category filter narrows the topics below. */}
      <header className="flex flex-wrap items-center gap-5 rounded-2xl bg-card p-5 shadow-sm ring-1 ring-foreground/10 sm:p-6">
        <SourceLogo name={source.name} publicUrl={logoPublicUrl} size="lg" />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-mono text-[11px] tracking-[0.14em] text-gold-strong uppercase">
            Manba · {source.code}
          </p>
          <h1 className="font-display text-[32px] leading-[1.05] tracking-tight break-words sm:text-[38px]">
            {source.name}
          </h1>
        </div>
        <dl className="flex shrink-0 items-end gap-6">
          {[
            { n: totalProblems, label: "masala" },
            { n: topicsForSource.length, label: "mavzu" },
            ...(children.length > 0 ? [{ n: children.length, label: "bo'lim" }] : []),
          ].map((x) => (
            <div key={x.label} className="text-center">
              <dt className="sr-only">{x.label}</dt>
              <dd className="font-display text-[34px] leading-none tabular-nums">{x.n}</dd>
              <p className="mt-1 text-xs text-muted-foreground">{x.label}</p>
            </div>
          ))}
        </dl>
      </header>

      <div className="flex justify-end">
        <SourceAgeCategoryFilter
          ageCategoriesAvailable={allAgeCategories}
          selectedAgeCategoryCodes={selectedAgeCategoryCodes}
        />
      </div>

      <div className={children.length > 0 ? "grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_280px] lg:items-start" : ""}>
        {topicsForSource.length === 0 ? (
          <div className="space-y-2 rounded-2xl border border-dashed px-6 py-12 text-center">
            <p className="font-display text-xl">
              {children.length > 0 ? "Masalalar ichki manbalarda" : "Bu manbada hali masala yo'q"}
            </p>
            <p className="text-sm text-muted-foreground">
              {children.length > 0
                ? "Ichki manbani tanlang — uning mavzulari shu yerda ko'rinadi."
                : "Masala qo'shilgach, mavzular ro'yxati shu yerda ko'rinadi."}
            </p>
          </div>
        ) : (
          <SourceTopicsTree
            topics={topicsForSource}
            sourceCode={source.code}
            selectedAgeCategoryCodes={selectedAgeCategoryCodes}
          />
        )}

        {children.length > 0 && (
          <aside className="rounded-2xl bg-card p-4 ring-1 ring-foreground/10">
            <p className="mb-2 font-mono text-[10.5px] tracking-[0.14em] text-muted-foreground uppercase">
              Ichki manbalar
            </p>
            <ul className="divide-y">
              {children.map((c) => (
                <li key={c.id}>
                  <Link
                    href={`/admin/sources/${c.code}`}
                    className="flex items-center justify-between gap-3 py-2 text-sm text-primary hover:underline"
                  >
                    <span className="truncate">{c.name}</span>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{c.problemCount}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>
    </div>
  );
}
