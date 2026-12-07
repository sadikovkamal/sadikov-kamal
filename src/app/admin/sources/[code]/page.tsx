import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { ageCategories, sources } from "@/db/schema";
import { getOwnerScope } from "@/lib/auth/scope";
import {
  listSourcesWithCounts,
  listTopicsForSource,
} from "@/lib/taxonomy/queries";
import { EmptyState } from "@/components/grafit";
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

  // Direct sub-sources (stages, years…) for the "Ichki manbalar" aside.
  const children = allSources.filter((s) => s.parentId === source.id);
  const hasGrandChildren = new Set(
    allSources.filter((s) => s.parentId).map((s) => s.parentId as string)
  );

  return (
    <div className="flex max-w-6xl flex-col gap-5 sm:gap-6">
      <nav aria-label="Yo'l" className="rise flex min-w-0 flex-wrap items-center gap-1 text-[13px]">
        <Link href="/admin/sources" className="text-ink2 hover:text-ink">
          Manbalar
        </Link>
        {ancestors.map((a) => (
          <span key={a.id} className="flex min-w-0 items-center gap-1">
            <ChevronRight className="size-3.5 shrink-0 text-ink3" aria-hidden />
            <Link href={`/admin/sources?parent=${a.code}`} className="truncate text-ink2 hover:text-ink">
              {a.name}
            </Link>
          </span>
        ))}
        <span className="flex min-w-0 items-center gap-1">
          <ChevronRight className="size-3.5 shrink-0 text-ink3" aria-hidden />
          <span className="truncate text-ink">{source.name}</span>
        </span>
      </nav>

      {/* Header card — logo, name, counts. */}
      <section className="card rise d1 relative flex flex-wrap items-center gap-4 overflow-hidden p-4 sm:gap-5 sm:p-6">
        <div
          className="gridpaper pointer-events-none absolute inset-0 opacity-35 [mask-image:linear-gradient(90deg,transparent_40%,black)]"
          aria-hidden
        />
        <SourceLogo name={source.name} publicUrl={logoPublicUrl} size="lg" className="relative" />
        <div className="relative flex min-w-[min(240px,100%)] flex-1 flex-col gap-1">
          <p className="cap">
            Manba · <span className="mono">{source.code}</span>
          </p>
          <h1 className="disp text-[24px] leading-[1.15] break-words text-ink sm:text-[28px]">
            {source.name}
          </h1>
          {source.description && (
            <p className="line-clamp-2 text-[13.5px] text-ink2">{source.description}</p>
          )}
        </div>
        <dl className="relative flex w-full overflow-hidden rounded-[10px] border border-line bg-s1 sm:w-auto">
          <Stat value={totalProblems} label="masala" />
          <Stat value={topicsForSource.length} label="mavzu" />
          {children.length > 0 && <Stat value={children.length} label="bo'lim" />}
        </dl>
      </section>

      <div className="rise d2">
        <SourceAgeCategoryFilter
          ageCategoriesAvailable={allAgeCategories}
          selectedAgeCategoryCodes={selectedAgeCategoryCodes}
        />
      </div>

      <div className="rise d3 flex flex-col gap-4 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1">
          {topicsForSource.length === 0 ? (
            <section className="card">
              <EmptyState
                glyph="∅"
                title={
                  selectedAgeCategoryCodes.length > 0
                    ? "Bu yosh toifasida masala yo'q"
                    : "Bu manbada hali masalalar yo'q"
                }
                actions={
                  selectedAgeCategoryCodes.length > 0 ? (
                    <Link href={`/admin/sources/${source.code}`} className="btn sm">
                      Filtrni tozalash
                    </Link>
                  ) : (
                    <Link href="/admin/problems/new" className="btn sm">
                      Masala qo&apos;shish
                    </Link>
                  )
                }
              >
                Masala qo&apos;shilgach, mavzular taqsimoti shu yerda ko&apos;rinadi.
              </EmptyState>
            </section>
          ) : (
            <SourceTopicsTree
              topics={topicsForSource}
              sourceCode={source.code}
              selectedAgeCategoryCodes={selectedAgeCategoryCodes}
            />
          )}
        </div>

        {children.length > 0 && (
          <aside className="card py-2 lg:w-[300px] lg:shrink-0" aria-label="Ichki manbalar">
            <p className="cap px-4 py-2">Ichki manbalar</p>
            <ul>
              {children.map((c) => (
                <li key={c.id}>
                  <Link
                    href={
                      hasGrandChildren.has(c.id)
                        ? `/admin/sources?parent=${c.code}`
                        : `/admin/sources/${c.code}`
                    }
                    className="row-h flex min-h-11 items-center justify-between gap-3 px-4 py-2 text-[13.5px] text-ink no-underline! sm:min-h-10"
                  >
                    <span className="truncate">{c.name}</span>
                    <span className="mono tnum shrink-0 text-[12.5px] text-ink3">{c.problemCount}</span>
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

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <div className="flex flex-1 flex-col-reverse border-r border-line px-4 py-2.5 last:border-r-0 sm:flex-none sm:px-[18px]">
      <dt className="text-[12px] text-ink3">{label}</dt>
      <dd className="disp tnum text-[22px] leading-tight text-ink sm:text-[24px]">{value}</dd>
    </div>
  );
}
