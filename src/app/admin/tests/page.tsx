import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import { listTests, type TestListFilters } from "@/lib/tests/queries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { PageHeader } from "../_components/page-header";
import { loadTestTaxonomy } from "./_taxonomy";
import { TestImportButton } from "./test-import-button";

export const metadata: Metadata = {
  title: "Testlar — Admin",
  description: "Test savollari banki.",
};

const PAGE_SIZE = 25;
const SELECT_CLASS = "h-8 rounded-lg border border-input bg-transparent px-2 text-sm max-w-[220px]";

export default async function TestsListPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { ownerId, readOnly } = await getOwnerScope();
  const sp = await searchParams;
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
  };
  const kindParam = one("kind");
  const filters: TestListFilters = {
    search: one("q"),
    kind: kindParam === "closed" || kindParam === "open" ? kindParam : undefined,
    topicCodes: one("topic") ? [one("topic")!] : [],
    ageCategoryCodes: one("ageCategory") ? [one("ageCategory")!] : [],
  };
  const page = Math.max(1, Number.parseInt(one("page") ?? "1", 10) || 1);

  const [{ rows, total }, { topicsAvailable, ageCategoriesAvailable }] = await Promise.all([
    listTests(ownerId, filters, page, PAGE_SIZE),
    loadTestTaxonomy(ownerId),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageHref = (p: number) => {
    const usp = new URLSearchParams();
    for (const k of ["q", "kind", "topic", "ageCategory"]) {
      const v = one(k);
      if (v) usp.set(k, v);
    }
    if (p > 1) usp.set("page", String(p));
    const qs = usp.toString();
    return qs ? `/admin/tests?${qs}` : "/admin/tests";
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Kontent"
        title="Testlar"
        subtitle={`Jami ${total.toLocaleString("en-US").replace(/,/g, " ")} ta`}
        actions={
          <div className="flex gap-2">
            {!readOnly && <TestImportButton />}
            <Button
              size="sm"
              nativeButton={false}
              render={
                <Link href="/admin/tests/new">
                  <Plus data-icon="inline-start" />
                  Yangi test
                </Link>
              }
            />
          </div>
        }
      />

      <form method="get" className="flex flex-wrap items-center gap-2">
        <Input
          name="q"
          type="search"
          defaultValue={filters.search}
          placeholder="Qidirish…"
          aria-label="Qidirish"
          className="w-56"
        />
        <select name="kind" defaultValue={filters.kind ?? ""} aria-label="Turi" className={SELECT_CLASS}>
          <option value="">Barcha turlar</option>
          <option value="closed">Yopiq</option>
          <option value="open">Ochiq</option>
        </select>
        <select name="topic" defaultValue={one("topic") ?? ""} aria-label="Mavzu" className={SELECT_CLASS}>
          <option value="">Barcha mavzular</option>
          {topicsAvailable.map((t) => (
            <option key={t.id} value={t.code}>
              {t.name}
            </option>
          ))}
        </select>
        <select
          name="ageCategory"
          defaultValue={one("ageCategory") ?? ""}
          aria-label="Yosh toifasi"
          className={SELECT_CLASS}
        >
          <option value="">Barcha yoshlar</option>
          {ageCategoriesAvailable.map((a) => (
            <option key={a.id} value={a.code}>
              {a.name}
            </option>
          ))}
        </select>
        <Button type="submit" size="sm" variant="outline">
          Filtrlash
        </Button>
        {pageHref(1) !== "/admin/tests" && (
          <Link href="/admin/tests" className="text-xs text-muted-foreground hover:text-foreground">
            Tozalash
          </Link>
        )}
      </form>

      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground py-10 text-center">Testlar topilmadi.</p>
      ) : (
        <div className="overflow-hidden rounded-2xl bg-card ring-1 ring-foreground/10">
          <div
            role="row"
            className="hidden grid-cols-[110px_minmax(0,1fr)_90px_110px] gap-4 border-b bg-muted/40 px-4 py-2 font-mono text-[10.5px] tracking-[0.12em] text-muted-foreground uppercase sm:grid"
          >
            <span>Kod</span>
            <span>Savol</span>
            <span>Turi</span>
            <span className="text-right">Kurslarda</span>
          </div>
          <ul className="divide-y">
            {rows.map((r) => (
              <li key={r.id}>
                <Link
                  href={`/admin/tests/${r.code}`}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1 px-4 py-3 transition-colors hover:bg-muted/50 sm:grid-cols-[110px_minmax(0,1fr)_90px_110px]"
                >
                  <code className="pt-0.5 font-mono text-xs tabular-nums text-muted-foreground">{r.code}</code>
                  <span
                    className={cn(
                      "w-fit rounded-full px-2 py-0.5 text-xs sm:order-3",
                      r.kind === "closed" ? "bg-gold-soft text-gold-strong" : "bg-primary/10 text-primary"
                    )}
                  >
                    {r.kind === "closed" ? "Yopiq" : "Ochiq"}
                  </span>
                  <div className="col-span-2 min-w-0 space-y-1 sm:order-2 sm:col-span-1">
                    {/* Escaped + KaTeX-rendered server-side (stripMarkdownToPreview). */}
                    <p className="line-clamp-2 text-sm" dangerouslySetInnerHTML={{ __html: r.bodyPreview }} />
                    {r.topics.length > 0 && (
                      <p className="truncate text-[11px] text-muted-foreground">
                        {r.topics.map((t) => t.name).join(" · ")}
                      </p>
                    )}
                  </div>
                  <span className="hidden text-right text-xs tabular-nums text-muted-foreground sm:order-4 sm:block">
                    {r.courseCount > 0 ? `${r.courseCount} ta` : "—"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {pages > 1 && (
        <nav aria-label="Sahifalar" className="flex items-center justify-center gap-3 text-sm">
          {page > 1 && <Link href={pageHref(page - 1)}>← Oldingi</Link>}
          <span className="text-muted-foreground tabular-nums">
            {page} / {pages}
          </span>
          {page < pages && <Link href={pageHref(page + 1)}>Keyingi →</Link>}
        </nav>
      )}
    </div>
  );
}
