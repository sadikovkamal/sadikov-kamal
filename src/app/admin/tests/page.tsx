import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink, MousePointerClick, Plus } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import { getTestByCode, listTests, type TestListFilters } from "@/lib/tests/queries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { PageHeader } from "../_components/page-header";
import { loadTestTaxonomy } from "./_taxonomy";
import { TestImportButton } from "./test-import-button";
import { DeleteTestButton } from "./[code]/delete-button";
import { TestEditorForm, TestTryCard } from "./[code]/test-editor";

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
  // Split view (xl+): the selected test opens in the right pane.
  const sel = one("sel");

  const [{ rows, total }, { topicsAvailable, ageCategoriesAvailable }, selected] = await Promise.all([
    listTests(ownerId, filters, page, PAGE_SIZE),
    loadTestTaxonomy(ownerId),
    sel ? getTestByCode(ownerId, sel) : null,
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageHref = (p: number, selCode = sel) => {
    const usp = new URLSearchParams();
    for (const k of ["q", "kind", "topic", "ageCategory"]) {
      const v = one(k);
      if (v) usp.set(k, v);
    }
    if (p > 1) usp.set("page", String(p));
    if (selCode) usp.set("sel", selCode);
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
        {pageHref(1, undefined) !== "/admin/tests" && (
          <Link href="/admin/tests" className="text-xs text-muted-foreground hover:text-foreground">
            Tozalash
          </Link>
        )}
      </form>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          {rows.length === 0 ? (
            <div className="rounded-2xl border border-dashed px-6 py-12 text-center">
              <p className="font-display text-xl">Testlar topilmadi</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Filtrlarni o&apos;zgartiring yoki yangi test qo&apos;shing.
              </p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl bg-card ring-1 ring-foreground/10">
              <div
                role="row"
                className="hidden grid-cols-[110px_minmax(0,1fr)_90px_110px] gap-4 border-b bg-muted/40 px-4 py-2 font-mono text-[10.5px] tracking-[0.12em] text-muted-foreground uppercase sm:grid xl:grid-cols-[96px_minmax(0,1fr)_70px]"
              >
                <span>Kod</span>
                <span>Savol</span>
                <span className="xl:text-right">Turi</span>
                <span className="text-right xl:hidden">Kurslarda</span>
              </div>
              <ul className="divide-y">
                {rows.map((r) => {
                  const active = selected?.code === r.code;
                  const cells = (
                    <>
                      <code className="pt-0.5 font-mono text-xs tabular-nums text-muted-foreground">{r.code}</code>
                      <span
                        className={cn(
                          "w-fit rounded-full px-2 py-0.5 text-xs sm:order-3 xl:justify-self-end",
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
                      <span className="hidden text-right text-xs tabular-nums text-muted-foreground sm:order-4 sm:block xl:hidden">
                        {r.courseCount > 0 ? `${r.courseCount} ta` : "—"}
                      </span>
                    </>
                  );
                  const row =
                    "grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1 px-4 py-3 transition-colors hover:bg-muted/50 sm:grid-cols-[110px_minmax(0,1fr)_90px_110px]";
                  return (
                    <li key={r.id}>
                      {/* Below xl the row opens the full edit page… */}
                      <Link href={`/admin/tests/${r.code}`} className={cn("grid xl:hidden", row)}>
                        {cells}
                      </Link>
                      {/* …from xl up it opens in the pane beside the list. */}
                      <Link
                        href={pageHref(page, r.code)}
                        scroll={false}
                        aria-current={active ? "true" : undefined}
                        className={cn(
                          "hidden xl:grid xl:grid-cols-[96px_minmax(0,1fr)_70px]",
                          row,
                          active && "bg-accent-brand-soft/60 shadow-[inset_3px_0_0_var(--primary)] hover:bg-accent-brand-soft/60"
                        )}
                      >
                        {cells}
                      </Link>
                    </li>
                  );
                })}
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

        <section aria-label="Tanlangan test" className="hidden min-w-0 xl:block">
          {selected ? (
            <div className="space-y-5 rounded-2xl bg-card p-5 shadow-sm ring-1 ring-foreground/10">
              <header className="flex flex-wrap items-center gap-2 border-b pb-4">
                <span className="font-mono text-sm tabular-nums">{selected.code}</span>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-xs",
                    selected.kind === "closed" ? "bg-gold-soft text-gold-strong" : "bg-primary/10 text-primary"
                  )}
                >
                  {selected.kind === "closed" ? "Yopiq (variantli)" : "Ochiq (javobli)"}
                </span>
                <span className="ml-auto flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    nativeButton={false}
                    render={
                      <Link href={`/admin/tests/${selected.code}`}>
                        <ExternalLink data-icon="inline-start" />
                        Alohida ochish
                      </Link>
                    }
                  />
                  {!readOnly && <DeleteTestButton code={selected.code} />}
                </span>
              </header>
              <TestEditorForm
                q={selected}
                readOnly={readOnly}
                topicsAvailable={topicsAvailable}
                ageCategoriesAvailable={ageCategoriesAvailable}
              />
              <TestTryCard q={selected} className="space-y-4 rounded-xl bg-muted/40 p-4" />
            </div>
          ) : (
            <div className="flex min-h-[320px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed px-6 text-center">
              <MousePointerClick className="size-6 text-muted-foreground" aria-hidden />
              <p className="font-display text-xl">{sel ? "Test topilmadi" : "Testni tanlang"}</p>
              <p className="max-w-xs text-sm text-muted-foreground">
                Ro&apos;yxatdan testni bosing — u shu yerda tahrirlash uchun ochiladi.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
