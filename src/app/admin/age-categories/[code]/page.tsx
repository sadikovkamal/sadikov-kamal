import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, GraduationCap } from "lucide-react";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { ageCategories, sources } from "@/db/schema";
import { getOwnerScope } from "@/lib/auth/scope";
import { listTopicsForAgeCategory } from "@/lib/taxonomy/queries";
import { EmptyState } from "@/components/grafit";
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
    <div className="flex max-w-6xl flex-col gap-5 sm:gap-6">
      <nav aria-label="Yo'l" className="rise flex min-w-0 flex-wrap items-center gap-1 text-[13px]">
        <Link href="/admin/age-categories" className="text-ink2 hover:text-ink">
          Yosh toifalari
        </Link>
        <span className="flex min-w-0 items-center gap-1">
          <ChevronRight className="size-3.5 shrink-0 text-ink3" aria-hidden />
          <span className="truncate text-ink">{category.name}</span>
        </span>
      </nav>

      {/* Header card — same structure as the per-source page. */}
      <section className="card rise d1 relative flex flex-wrap items-center gap-4 overflow-hidden p-4 sm:gap-5 sm:p-6">
        <div
          className="gridpaper pointer-events-none absolute inset-0 opacity-35 [mask-image:linear-gradient(90deg,transparent_40%,black)]"
          aria-hidden
        />
        <span
          className="relative flex size-14 shrink-0 items-center justify-center rounded-[14px] bg-acc-soft text-acc-ink"
          aria-hidden
        >
          <GraduationCap className="size-7" strokeWidth={1.75} />
        </span>
        <div className="relative flex min-w-[min(240px,100%)] flex-1 flex-col gap-1">
          <p className="cap">
            Yosh toifasi · <span className="mono">{category.code}</span>
          </p>
          <h1 className="disp text-[24px] leading-[1.15] break-words text-ink sm:text-[28px]">
            {category.name}
          </h1>
          {category.description && (
            <p className="line-clamp-2 text-[13.5px] text-ink2">{category.description}</p>
          )}
        </div>
        <dl className="relative flex overflow-hidden rounded-[10px] border border-line bg-s1">
          <div className="flex flex-col-reverse px-4 py-2.5 sm:px-[18px]">
            <dt className="text-[12px] text-ink3">mavzu</dt>
            <dd className="disp tnum text-[22px] leading-tight text-ink sm:text-[24px]">
              {topicsForCategory.length}
            </dd>
          </div>
        </dl>
      </section>

      <div className="rise d2 flex flex-wrap items-center gap-2">
        <span className="mr-1 text-[13px] text-ink3">Manba bo&apos;yicha:</span>
        <AgeCategorySourceFilter
          sourcesAvailable={allSources}
          selectedSourceCodes={selectedSourceCodes}
        />
      </div>

      <div className="rise d3">
        {topicsForCategory.length === 0 ? (
          <section className="card">
            <EmptyState
              glyph="∅"
              title={
                selectedSourceCodes.length > 0
                  ? "Tanlangan manbalarda masala yo'q"
                  : "Bu yosh toifasida hali masalalar yo'q"
              }
              actions={
                selectedSourceCodes.length > 0 ? (
                  <Link href={`/admin/age-categories/${category.code}`} className="btn sm">
                    Filtrni tozalash
                  </Link>
                ) : undefined
              }
            >
              Masala qo&apos;shilgach, mavzular taqsimoti shu yerda ko&apos;rinadi.
            </EmptyState>
          </section>
        ) : (
          <AgeCategoryTopicsTree
            topics={topicsForCategory}
            ageCategoryCode={category.code}
            selectedSourceCodes={selectedSourceCodes}
          />
        )}
      </div>
    </div>
  );
}
