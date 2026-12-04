import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ChevronRight, GraduationCap } from "lucide-react";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { ageCategories, sources } from "@/db/schema";
import { getOwnerScope } from "@/lib/auth/scope";
import { listTopicsForAgeCategory } from "@/lib/taxonomy/queries";
import { Button } from "@/components/ui/button";
import { AgeCategorySourceFilter } from "./age-category-source-filter";
import { AgeCategoryTopicsTree } from "./age-category-topics-tree";

/**
 * Per-age-category landing page. Mirrors the per-source page at
 * /admin/sources/[code] — clicking a card on /admin/age-categories
 * lands here and shows every topic that actually has problems in
 * this age category as a connected tree. Each row navigates into a
 * (topic × ageCategory) filtered problems list; source is *not*
 * applied, per product decision (age categories filter audience,
 * not provenance).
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

export default async function AgeCategoryTopicsPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { ownerId } = await getOwnerScope();
  const { code } = await params;
  const sp = await searchParams;

  const [category] = await db
    .select()
    .from(ageCategories)
    // Codes are per owner: another teacher's code is a 404 here.
    .where(and(eq(ageCategories.ownerId, ownerId), eq(ageCategories.code, code)))
    .limit(1);
  if (!category) notFound();

  // `?source=S000001,S000002` — same csv convention the problems list
  // uses. Empty / missing = no source restriction (all sources).
  const sourceCsv = Array.isArray(sp.source) ? sp.source.join(",") : sp.source;
  const selectedSourceCodes = (sourceCsv ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  // Pull every source so we can both translate codes → UUIDs for the
  // query and feed the filter popover the same dictionary the problems
  // page uses.
  const allSources = await db
    .select({
      id: sources.id,
      code: sources.code,
      name: sources.name,
      parentId: sources.parentId,
    })
    .from(sources)
    .where(eq(sources.ownerId, ownerId))
    .orderBy(sources.code);

  // Cascade expansion: if the user selects a parent source, count its
  // whole subtree. Mirrors the listProblems source-filter behavior so
  // both pages interpret the same `?source=` value identically.
  const { withDescendants } = await import("@/lib/taxonomy/hierarchy");
  const codeToId = new Map(allSources.map((s) => [s.code, s.id]));
  const idsFromCodes = selectedSourceCodes
    .map((c) => codeToId.get(c))
    .filter((id): id is string => !!id);
  const expandedSourceIds =
    idsFromCodes.length > 0
      ? withDescendants(idsFromCodes, allSources)
      : [];

  const topicsForCategory = await listTopicsForAgeCategory(
    ownerId,
    category.id,
    expandedSourceIds.length > 0 ? expandedSourceIds : undefined
  );

  return (
    <div className="space-y-5 max-w-5xl">
      {/* Back + breadcrumb */}
      <div className="flex items-center gap-2 flex-wrap">
        <Button
          variant="ghost"
          size="sm"
          nativeButton={false}
          render={
            <Link href="/admin/age-categories">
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
            href="/admin/age-categories"
            className="hover:text-foreground transition-colors"
          >
            Yosh toifalari
          </Link>
          <span className="flex items-center gap-1">
            <ChevronRight className="size-3" aria-hidden />
            <span className="text-foreground/80 font-medium">
              {category.name}
            </span>
          </span>
        </nav>
      </div>

      {/* Header — graduation icon + name + code, source filter on the
          right. The filter narrows the tree below to topics that
          appear under (this age category × selected sources). */}
      <header className="flex flex-wrap items-center gap-5 rounded-2xl bg-card p-5 shadow-sm ring-1 ring-foreground/10 sm:p-6">
        <div
          className="flex size-16 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground"
          aria-hidden
        >
          <GraduationCap className="size-8" strokeWidth={1.6} />
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-mono text-[11px] tracking-[0.14em] text-gold-strong uppercase">
            Yosh toifasi · {category.code}
          </p>
          <h1 className="font-display text-[32px] leading-[1.05] tracking-tight break-words sm:text-[38px]">
            {category.name}
          </h1>
        </div>
        <div className="shrink-0 text-center">
          <p className="font-display text-[34px] leading-none tabular-nums">{topicsForCategory.length}</p>
          <p className="mt-1 text-xs text-muted-foreground">mavzu</p>
        </div>
      </header>

      <div className="flex justify-end">
        <AgeCategorySourceFilter sourcesAvailable={allSources} selectedSourceCodes={selectedSourceCodes} />
      </div>

      {/* Topics tree */}
      {topicsForCategory.length === 0 ? (
        <div className="rounded-2xl ring-1 ring-foreground/10 bg-card shadow-sm px-6 py-12 text-center space-y-2">
          <p className="text-sm font-medium">
            Bu yosh toifasida hali masalalar yo&apos;q
          </p>
          <p className="text-xs text-muted-foreground">
            {"Masala qo'shilgach, mavzular ro'yxati shu yerda ko'rinadi."}
          </p>
        </div>
      ) : (
        <AgeCategoryTopicsTree
          topics={topicsForCategory}
          ageCategoryCode={category.code}
          selectedSourceCodes={selectedSourceCodes}
        />
      )}
    </div>
  );
}
