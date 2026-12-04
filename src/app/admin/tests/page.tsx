import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import { listTests, type TestListFilters } from "@/lib/tests/queries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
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
        <ul className="rounded-2xl ring-1 ring-foreground/10 bg-card divide-y">
          {rows.map((r) => (
            <li key={r.id}>
              <Link
                href={`/admin/tests/${r.code}`}
                className="flex items-start gap-3 px-4 py-3 hover:bg-muted/50 transition-colors"
              >
                <code className="font-mono text-xs tabular-nums text-muted-foreground pt-0.5 shrink-0">
                  {r.code}
                </code>
                <Badge variant="outline" className="shrink-0">
                  {r.kind === "closed" ? "Yopiq" : "Ochiq"}
                </Badge>
                {r.courseCount > 0 && (
                  <Badge variant="secondary" className="shrink-0">
                    {r.courseCount} ta kursda ishlatilgan
                  </Badge>
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  {/* Escaped + KaTeX-rendered server-side (stripMarkdownToPreview). */}
                  <p
                    className="text-sm line-clamp-2"
                    dangerouslySetInnerHTML={{ __html: r.bodyPreview }}
                  />
                  {r.topics.length > 0 && (
                    <p className="text-[11px] text-muted-foreground truncate">
                      {r.topics.map((t) => t.name).join(" · ")}
                    </p>
                  )}
                </div>
              </Link>
            </li>
          ))}
        </ul>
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
