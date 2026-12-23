import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Plus, Search } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import { listTests } from "@/lib/tests/queries";
import { EmptyState } from "@/components/grafit";
import { PageHeader } from "../_components/page-header";
import { VisibilityBar } from "../_components/visibility-bar";
import { VisibilitySwitch } from "../_components/visibility";
import { parseTestFilters } from "./_url-state";
import { loadTestTaxonomy } from "./_taxonomy";
import { TestImportButton } from "./test-import-button";

export const metadata: Metadata = {
  title: "Testlar — Admin",
  description: "Test savollari banki.",
};

const PAGE_SIZE = 25;
const FILTER_CLASS = "inp h-11 text-base sm:h-8 sm:w-auto sm:max-w-[220px] md:text-[13px]";

function KindChip({ kind }: { kind: "closed" | "open" }) {
  return kind === "closed" ? (
    <span className="chip">Yopiq</span>
  ) : (
    <span className="chip a">Ochiq</span>
  );
}

export default async function TestsListPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { ownerId } = await getOwnerScope();
  const sp = await searchParams;
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
  };
  const filters = parseTestFilters(one);
  const page = Math.max(1, Number.parseInt(one("page") ?? "1", 10) || 1);

  const [{ rows, total }, { topicsAvailable, ageCategoriesAvailable }] = await Promise.all([
    listTests(ownerId, filters, page, PAGE_SIZE),
    loadTestTaxonomy(ownerId),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageHref = (p: number) => {
    const usp = new URLSearchParams();
    for (const k of ["q", "kind", "topic", "ageCategory", "level", "visibility"]) {
      const v = one(k);
      if (v) usp.set(k, v);
    }
    if (p > 1) usp.set("page", String(p));
    const qs = usp.toString();
    return qs ? `/admin/tests?${qs}` : "/admin/tests";
  };
  const filtered = pageHref(1) !== "/admin/tests";

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Kontent"
        title="Testlar"
        subtitle={`Test savollari banki · ${total.toLocaleString("en-US").replace(/,/g, " ")} ta`}
        actions={
          <>
            <TestImportButton />
            <Link href="/admin/tests/new" className="btn sm p max-sm:h-11 max-sm:flex-1">
              <Plus aria-hidden />
              Yangi test
            </Link>
          </>
        }
      />

      <VisibilityBar kind="test" pathname="/admin/tests" query={pageHref(1).split("?")[1] ?? ""} total={total} />

      <form
        method="get"
        role="search"
        className="rise d1 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-1.5"
      >
        {one("visibility") && <input type="hidden" name="visibility" value={one("visibility")} />}
        <label className="relative col-span-2 sm:w-64">
          <span className="sr-only">Qidirish</span>
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink3"
            aria-hidden
          />
          <input
            name="q"
            type="search"
            defaultValue={filters.search}
            placeholder="Savol, kod yoki tashqi ID…"
            className="inp h-11 pl-9 text-base sm:h-8 md:text-[13px]"
          />
        </label>
        <select name="kind" defaultValue={filters.kind ?? ""} aria-label="Turi" className={FILTER_CLASS}>
          <option value="">Barcha turlar</option>
          <option value="closed">Yopiq</option>
          <option value="open">Ochiq</option>
        </select>
        <select name="level" defaultValue={filters.level ?? ""} aria-label="Daraja" className={FILTER_CLASS}>
          <option value="">Barcha darajalar</option>
          {[0, 1, 2, 3, 4, 5].map((n) => (
            <option key={n} value={n}>
              Daraja {n}
            </option>
          ))}
        </select>
        <select
          name="ageCategory"
          defaultValue={one("ageCategory") ?? ""}
          aria-label="Yosh toifasi"
          className={FILTER_CLASS}
        >
          <option value="">Barcha yoshlar</option>
          {ageCategoriesAvailable.map((a) => (
            <option key={a.id} value={a.code}>
              {a.name}
            </option>
          ))}
        </select>
        <select
          name="topic"
          defaultValue={one("topic") ?? ""}
          aria-label="Mavzu"
          className={`${FILTER_CLASS} col-span-2`}
        >
          <option value="">Barcha mavzular</option>
          {topicsAvailable.map((t) => (
            <option key={t.id} value={t.code}>
              {t.name}
            </option>
          ))}
        </select>
        <button type="submit" className="btn sm max-sm:h-11">
          Filtrlash
        </button>
        {filtered && (
          <Link href="/admin/tests" className="btn sm g max-sm:h-11">
            Tozalash
          </Link>
        )}
      </form>

      {rows.length === 0 ? (
        <div className="card rise d2">
          <EmptyState
            glyph="∅"
            title={filtered ? "Hech narsa topilmadi" : "Testlar hali yo'q"}
            actions={
              filtered ? (
                <Link href="/admin/tests" className="btn sm">
                  Filtrlarni tozalash
                </Link>
              ) : (
                (
                  <Link href="/admin/tests/new" className="btn sm">
                    <Plus aria-hidden />
                    Birinchi test
                  </Link>
                )
              )
            }
          >
            {filtered
              ? "Qidiruv yoki filtrlarni o'zgartirib ko'ring."
              : "Birinchi savolni qo'shing yoki XLSX dan import qiling."}
          </EmptyState>
        </div>
      ) : (
        <section className="card rise d2 overflow-hidden" aria-label="Testlar ro'yxati">
          {/* ≥641px: table */}
          <table className="tbl hidden sm:table">
            <thead>
              <tr>
                <th className="w-[110px]">Kod</th>
                <th>Savol</th>
                <th className="w-[96px]">Turi</th>
                <th className="w-[96px] text-right!">Kurslarda</th>
                <th className="w-[76px] text-center!">Public</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="relative">
                  <td className="align-top">
                    <Link
                      href={`/admin/tests/${r.code}`}
                      className="mono acc text-[12.5px] whitespace-nowrap after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-acc-ink"
                    >
                      {r.code}
                    </Link>
                  </td>
                  <td className="min-w-0">
                    {/* Escaped + KaTeX-rendered server-side (stripMarkdownToPreview). */}
                    <p
                      className="line-clamp-2 text-[13.5px] text-ink"
                      dangerouslySetInnerHTML={{ __html: r.bodyPreview }}
                    />
                    {r.topics.length > 0 && (
                      <p className="mt-1 truncate text-[12px] text-ink3">
                        {r.topics.map((t) => t.name).join(" · ")}
                      </p>
                    )}
                  </td>
                  <td className="align-top">
                    <KindChip kind={r.kind} />
                  </td>
                  <td className="mono tnum text-right align-top text-ink2">
                    {r.courseCount > 0 ? r.courseCount : <span className="text-ink3">—</span>}
                  </td>
                  <td className="relative z-10 text-center align-top">
                    <VisibilitySwitch kind="test" id={r.id} code={r.code} isPublic={r.isPublic} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* ≤640px: cards */}
          <ul className="divide-y divide-line sm:hidden">
            {rows.map((r) => (
              <li key={r.id} className="flex items-start">
                <Link
                  href={`/admin/tests/${r.code}`}
                  className="row-h flex min-h-11 min-w-0 flex-1 flex-col gap-1.5 py-3 pl-4 text-ink no-underline!"
                >
                  <span className="flex items-center gap-2">
                    <span className="mono acc text-[12.5px]">{r.code}</span>
                    <KindChip kind={r.kind} />
                    {r.courseCount > 0 && (
                      <span className="ml-auto text-[12px] text-ink3">
                        <span className="mono">{r.courseCount}</span> kursda
                      </span>
                    )}
                  </span>
                  <span
                    className="line-clamp-2 text-[14px]"
                    dangerouslySetInnerHTML={{ __html: r.bodyPreview }}
                  />
                  {r.topics.length > 0 && (
                    <span className="truncate text-[12px] text-ink3">
                      {r.topics.map((t) => t.name).join(" · ")}
                    </span>
                  )}
                </Link>
                <span className="px-2 py-1">
                  <VisibilitySwitch kind="test" id={r.id} code={r.code} isPublic={r.isPublic} />
                </span>
              </li>
            ))}
          </ul>

          {pages > 1 && (
            <nav
              aria-label="Sahifalar"
              className="flex items-center justify-between gap-3 border-t border-line px-4 py-3"
            >
              {page > 1 ? (
                <Link href={pageHref(page - 1)} className="btn sm max-sm:h-11">
                  <ChevronLeft aria-hidden />
                  Oldingi
                </Link>
              ) : (
                <span className="btn sm max-sm:h-11" aria-disabled="true">
                  <ChevronLeft aria-hidden />
                  Oldingi
                </span>
              )}
              <span className="mono tnum text-[12px] text-ink3">
                {page} / {pages}
              </span>
              {page < pages ? (
                <Link href={pageHref(page + 1)} className="btn sm max-sm:h-11">
                  Keyingi
                  <ChevronRight aria-hidden />
                </Link>
              ) : (
                <span className="btn sm max-sm:h-11" aria-disabled="true">
                  Keyingi
                  <ChevronRight aria-hidden />
                </span>
              )}
            </nav>
          )}
        </section>
      )}
    </div>
  );
}
