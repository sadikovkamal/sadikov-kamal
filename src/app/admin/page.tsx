import type { Metadata } from "next";
import Link from "next/link";
import dynamic from "next/dynamic";
import { sql, and, desc, eq, gte } from "drizzle-orm";
import { ArrowRight, ArrowUp, Plus, Sigma } from "lucide-react";
import { db } from "@/db";
import {
  problems,
  topics,
  sources,
  ageCategories,
  problemTopics,
  problemAgeCategories,
} from "@/db/schema";
import { getOwnerScope } from "@/lib/auth/scope";
import { cn, formatCount } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { EmptyState, Metric, Panel } from "@/components/grafit";
import { PageHeader } from "./_components/page-header";

export const metadata: Metadata = {
  title: "Bosh sahifa — Admin",
  description: "Masalalar bazasining umumiy holati.",
};

// recharts is ~200 KB and only the activity chart needs it. The rest of
// the dashboard is server-rendered HTML so it paints instantly.
const ActivityChart = dynamic(
  () => import("./dashboard-charts").then((m) => m.ActivityChart),
  { loading: () => <div className="skel h-[180px] w-full" /> }
);

/**
 * Teacher dashboard (Grafit board 11 · Bosh sahifa). Surfaces growth,
 * coverage gaps and a recent-activity feed so the teacher can spot what
 * to work on next.
 *
 * Layout (top → bottom):
 *   1. Greeting + 4 metric cards (problems, topics, sources, age coverage).
 *   2. Daily additions (30 days) + So'nggi qo'shilganlar.
 *   3. Mavzular bo'yicha + Manbalar bo'yicha (top-8 bar lists).
 *   4. Yosh toifalari qamrovi + Tezkor amallar.
 */
export default async function AdminDashboard() {
  const { ownerId, user, readOnly } = await getOwnerScope();
  // Every number below is the current teacher's own bank only.
  const own = eq(problems.createdBy, ownerId);

  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const sevenDaysAgo = new Date(now - 7 * 24 * 60 * 60 * 1000);
  const thirtyDaysAgo = new Date(now - 30 * 24 * 60 * 60 * 1000);

  const [
    problemsCountRow,
    last7Row,
    topicsCountRow,
    sourcesCountRow,
    ageCategoriesAll,
    byTopic,
    bySource,
    byAgeCategory,
    activityRaw,
    recentProblems,
  ] = await Promise.all([
    db.select({ value: sql<number>`count(*)::int` }).from(problems).where(own),
    db
      .select({ value: sql<number>`count(*)::int` })
      .from(problems)
      .where(and(own, gte(problems.createdAt, sevenDaysAgo))),
    db
      .select({ value: sql<number>`count(*)::int` })
      .from(topics)
      .where(eq(topics.ownerId, ownerId)),
    db
      .select({ value: sql<number>`count(*)::int` })
      .from(sources)
      .where(eq(sources.ownerId, ownerId)),
    db
      .select({
        id: ageCategories.id,
        code: ageCategories.code,
        name: ageCategories.name,
      })
      .from(ageCategories)
      .where(eq(ageCategories.ownerId, ownerId))
      .orderBy(ageCategories.code),
    db
      .select({
        code: topics.code,
        name: topics.name,
        count: sql<number>`count(*)::int`,
      })
      .from(problemTopics)
      .innerJoin(topics, sql`${topics.id} = ${problemTopics.topicId}`)
      .where(eq(topics.ownerId, ownerId))
      .groupBy(topics.id, topics.code, topics.name)
      .orderBy(sql`count(*) desc`)
      .limit(8),
    db
      .select({
        code: sources.code,
        name: sources.name,
        count: sql<number>`count(*)::int`,
      })
      .from(problems)
      .innerJoin(sources, sql`${sources.id} = ${problems.sourceId}`)
      .where(own)
      .groupBy(sources.id, sources.code, sources.name)
      .orderBy(sql`count(*) desc`)
      .limit(8),
    db
      .select({
        ageCategoryId: problemAgeCategories.ageCategoryId,
        count: sql<number>`count(*)::int`,
      })
      .from(problemAgeCategories)
      .innerJoin(problems, eq(problems.id, problemAgeCategories.problemId))
      .where(own)
      .groupBy(problemAgeCategories.ageCategoryId),
    db
      .select({
        day: sql<string>`to_char(date_trunc('day', ${problems.createdAt}), 'YYYY-MM-DD')`,
        count: sql<number>`count(*)::int`,
      })
      .from(problems)
      .where(and(own, gte(problems.createdAt, thirtyDaysAgo)))
      .groupBy(sql`date_trunc('day', ${problems.createdAt})`)
      .orderBy(sql`date_trunc('day', ${problems.createdAt})`),
    db
      .select({
        id: problems.id,
        code: problems.code,
        createdAt: problems.createdAt,
        sourceName: sources.name,
      })
      .from(problems)
      .leftJoin(sources, sql`${sources.id} = ${problems.sourceId}`)
      .where(own)
      .orderBy(desc(problems.createdAt))
      .limit(6),
  ]);

  const totalProblems = problemsCountRow[0]?.value ?? 0;
  const last7 = last7Row[0]?.value ?? 0;
  const totalTopics = topicsCountRow[0]?.value ?? 0;
  const totalSources = sourcesCountRow[0]?.value ?? 0;

  const ageCountById = new Map(byAgeCategory.map((r) => [r.ageCategoryId, r.count]));
  const ageWithCounts = ageCategoriesAll.map((c) => ({
    ...c,
    count: ageCountById.get(c.id) ?? 0,
  }));
  const coveredAge = ageWithCounts.filter((c) => c.count > 0).length;
  const totalAge = ageWithCounts.length;

  // Densify the activity series into a fixed 30-day grid (zero-fill) so
  // every day has a column.
  const activitySeries = densifyDays(activityRaw, 30);
  const last30Sum = activitySeries.reduce((a, d) => a + d.count, 0);

  const today = tashkentToday(now);
  const firstName = user.fullName.trim().split(/\s+/)[0];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={today.label}
        title={readOnly || !firstName ? "Bosh sahifa" : `${today.greeting}, ${firstName}`}
        subtitle={
          last7 > 0
            ? `So'nggi 7 kunda ${formatCount(last7)} ta masala qo'shildi · 30 kunda ${formatCount(last30Sum)} ta.`
            : "Masalalar bazasining umumiy holati."
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              className="h-11 flex-1 sm:h-[30px] sm:flex-none"
              nativeButton={false}
              render={<Link href="/admin/problems" />}
            >
              <Sigma data-icon="inline-start" />
              Masalalar
            </Button>
            {!readOnly && (
              <Button
                size="sm"
                className="h-11 flex-1 sm:h-[30px] sm:flex-none"
                nativeButton={false}
                render={<Link href="/admin/problems/new" />}
              >
                <Plus data-icon="inline-start" />
                Yangi masala
                <span className="kbd ml-1 hidden sm:inline-flex">C</span>
              </Button>
            )}
          </>
        }
      />

      <section
        aria-label="Asosiy ko'rsatkichlar"
        className="rise d1 grid grid-cols-2 gap-3 xl:grid-cols-4"
      >
        <Metric
          label="Masalalar"
          value={formatCount(totalProblems)}
          href="/admin/problems"
          foot={
            last7 > 0 ? (
              <span className="inline-flex items-center gap-1 text-ok">
                <ArrowUp className="size-3" aria-hidden />
                {formatCount(last7)}
                <span className="subtle">· 7 kun</span>
              </span>
            ) : (
              "7 kunda yangi yo'q"
            )
          }
        />
        <Metric
          label="Mavzular"
          value={formatCount(totalTopics)}
          href="/admin/topics"
        />
        <Metric
          label="Manbalar"
          value={formatCount(totalSources)}
          href="/admin/sources"
        />
        <Metric
          label="Yosh toifalari"
          href="/admin/age-categories"
          value={
            <>
              {coveredAge}
              <span className="subtle text-[20px]"> / {totalAge}</span>
            </>
          }
          foot={
            coveredAge < totalAge ? (
              <span className="text-warn">{totalAge - coveredAge} ta toifa hali bo&apos;sh</span>
            ) : (
              "barcha toifalar to'ldirilgan"
            )
          }
        />
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <Panel
          className="rise d2"
          title="Qo'shilgan masalalar"
          actions={
            <span className="mono subtle text-[12px]">
              {formatCount(last30Sum)} · 30 kun
            </span>
          }
          bodyClassName="p-4 sm:p-5"
        >
          <ActivityChart series={activitySeries} />
        </Panel>

        <Panel
          className="rise d3 flex flex-col"
          title="So'nggi qo'shilganlar"
          actions={<SeeAll href="/admin/problems" />}
        >
          {recentProblems.length === 0 ? (
            <EmptyState
              glyph="∅"
              title="Hali masala yo'q"
              className="py-8"
              actions={
                !readOnly && (
                  <Button size="sm" nativeButton={false} render={<Link href="/admin/problems/new" />}>
                    <Plus data-icon="inline-start" />
                    Masala yozish
                  </Button>
                )
              }
            >
              Birinchi masalani yozing — u shu yerda ko&apos;rinadi.
            </EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {recentProblems.map((p) => (
                <li key={p.id}>
                  <Link
                    href={`/admin/problems/${p.code}`}
                    className="row-h grid min-h-11 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5 text-[13px] text-ink no-underline!"
                  >
                    <span className="mono acc text-[12.5px]">{p.code}</span>
                    <span className="truncate">{p.sourceName ?? "Manba ko'rsatilmagan"}</span>
                    <span className="subtle whitespace-nowrap text-[12px]">
                      {formatRelative(p.createdAt)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel
          className="rise d3"
          title="Mavzular bo'yicha"
          actions={<SeeAll href="/admin/topics" />}
          bodyClassName="p-4 sm:p-5"
        >
          <BarList items={byTopic} emptyLabel="Masalalarga hali mavzu biriktirilmagan" />
        </Panel>
        <Panel
          className="rise d3"
          title="Manbalar bo'yicha"
          actions={<SeeAll href="/admin/sources" />}
          bodyClassName="p-4 sm:p-5"
        >
          <BarList items={bySource} emptyLabel="Masalalarga hali manba biriktirilmagan" />
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <Panel
          className="rise d4"
          title="Yosh toifalari qamrovi"
          actions={
            <span className="mono subtle text-[12px]">
              {coveredAge} / {totalAge}
            </span>
          }
          bodyClassName="p-4 sm:p-5"
        >
          {ageWithCounts.length === 0 ? (
            <p className="muted py-6 text-center text-[13px]">
              Yosh toifalari hali yaratilmagan.{" "}
              <Link href="/admin/age-categories">Yaratish</Link>
            </p>
          ) : (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
              {ageWithCounts.map((c) => (
                <li
                  key={c.id}
                  className={cn(
                    "flex min-w-0 flex-col gap-1 rounded-lg border px-3 py-2",
                    c.count > 0 ? "border-line bg-s2" : "border-dashed border-line2"
                  )}
                >
                  <span
                    className={cn(
                      "truncate text-[13px] font-medium",
                      c.count > 0 ? "text-ink" : "text-ink3"
                    )}
                  >
                    {c.name}
                  </span>
                  <span className="mono text-[11.5px] text-ink3">
                    {c.count > 0 ? `${formatCount(c.count)} ta` : "bo'sh"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel className="rise d4" title="Tezkor amallar" bodyClassName="p-2">
          <ul className="flex flex-col">
            {!readOnly && <QuickAction href="/admin/problems/new" label="Yangi masala" keys={["C"]} />}
            <QuickAction href="/admin/problems" label="Masalalar ro'yxati" keys={["G", "M"]} />
            <QuickAction href="/admin/submissions" label="Baholash navbati" keys={["G", "B"]} />
            <QuickAction href="/admin/courses" label="Kurslar" keys={["G", "K"]} />
            <QuickAction href="/admin/students" label="O'quvchilar" keys={["G", "O"]} />
          </ul>
          <p className="subtle px-2.5 pt-2 pb-1 text-[12px]">
            Istalgan joydan qidirish: <span className="kbd">⌘K</span>
          </p>
        </Panel>
      </div>
    </div>
  );
}

/* ----------------------------- Primitives ------------------------------ */

function SeeAll({ href }: { href: string }) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-8 items-center gap-1 text-[12.5px] text-acc-ink"
    >
      Hammasi
      <ArrowRight className="size-3.5" aria-hidden />
    </Link>
  );
}

function QuickAction({ href, label, keys }: { href: string; label: string; keys: string[] }) {
  return (
    <li>
      <Link
        href={href}
        className="row-h flex min-h-11 items-center justify-between gap-3 rounded-lg px-2.5 text-[13.5px] text-ink no-underline! sm:min-h-9"
      >
        {label}
        <span className="hidden items-center gap-1 sm:inline-flex" aria-hidden>
          {keys.map((k) => (
            <span key={k} className="kbd">
              {k}
            </span>
          ))}
        </span>
      </Link>
    </li>
  );
}

/**
 * Horizontal bar list (.bar > i). Bars are scaled relative to the
 * largest count so the biggest item fills the row.
 */
function BarList({
  items,
  emptyLabel,
}: {
  items: Array<{ code: string; name: string; count: number }>;
  emptyLabel: string;
}) {
  if (items.length === 0) {
    return <p className="muted py-6 text-center text-[13px]">{emptyLabel}</p>;
  }
  const max = items[0]?.count || 1;
  return (
    <ul className="flex flex-col gap-3">
      {items.map((it) => {
        const pct = Math.max(2, Math.round((it.count / max) * 100));
        return (
          <li
            key={it.code}
            className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)_3rem] items-center gap-3 text-[13px] sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_3.5rem]"
          >
            <span className="truncate text-ink" title={`${it.code} · ${it.name}`}>
              {it.name}
            </span>
            <span className="bar" aria-hidden>
              <i style={{ width: `${pct}%` }} />
            </span>
            <span className="mono subtle text-right text-[12px]">{formatCount(it.count)}</span>
          </li>
        );
      })}
    </ul>
  );
}

/* ----------------------------- Helpers --------------------------------- */

function densifyDays(
  rows: Array<{ day: string; count: number }>,
  days: number
): Array<{ day: string; count: number }> {
  const byDay = new Map(rows.map((r) => [r.day, r.count]));
  const out: Array<{ day: string; count: number }> = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const iso = d.toISOString().slice(0, 10);
    out.push({ day: iso, count: byDay.get(iso) ?? 0 });
  }
  return out;
}

function formatRelative(date: Date): string {
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.round(diffMs / 60_000);
  if (diffMin < 1) return "hozir";
  if (diffMin < 60) return `${diffMin} daq oldin`;
  const diffH = Math.round(diffMin / 60);
  if (diffH < 24) return `${diffH} soat oldin`;
  const diffD = Math.round(diffH / 24);
  if (diffD === 1) return "kecha";
  if (diffD < 7) return `${diffD} kun oldin`;
  if (diffD < 30) return `${Math.round(diffD / 7)} hafta oldin`;
  return date.toLocaleDateString("uz-UZ", {
    day: "numeric",
    month: "short",
  });
}

const UZ_WEEKDAYS = ["Yakshanba", "Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba"];
const UZ_MONTHS = [
  "yanvar", "fevral", "mart", "aprel", "may", "iyun",
  "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr",
];

/** Weekday/date label and time-of-day greeting in Tashkent (UTC+5, no DST). */
function tashkentToday(nowMs: number): { label: string; greeting: string } {
  const t = new Date(nowMs + 5 * 60 * 60 * 1000);
  const h = t.getUTCHours();
  const greeting =
    h >= 5 && h < 11 ? "Xayrli tong" : h >= 11 && h < 17 ? "Xayrli kun" : h >= 17 && h < 22 ? "Xayrli kech" : "Xayrli tun";
  return {
    label: `${UZ_WEEKDAYS[t.getUTCDay()]} · ${t.getUTCDate()}-${UZ_MONTHS[t.getUTCMonth()]}`,
    greeting,
  };
}
