import type { Metadata } from "next";
import Link from "next/link";
import dynamic from "next/dynamic";
import { requireRole } from "@/lib/auth";
import { getPlatformOverview } from "@/lib/admin/overview";
import { formatCount } from "@/lib/utils";
import { PageHeader } from "../_components/page-header";

export const metadata: Metadata = {
  title: "Platforma — Admin",
  description: "Butun platforma bo'yicha umumiy ko'rsatkichlar.",
};

const PlatformActivityChart = dynamic(
  () => import("./platform-chart").then((m) => m.PlatformActivityChart),
  { loading: () => <div className="h-[180px] rounded-lg bg-muted/30 animate-pulse" /> }
);

/** Admin dashboard (roadmap 8.1.1): every teacher's data, counts only. */
export default async function PlatformPage() {
  await requireRole("admin");
  const o = await getPlatformOverview();

  const cards = [
    {
      label: "O'qituvchilar",
      value: o.teachers.active,
      hint: o.teachers.blocked ? `${o.teachers.blocked} ta bloklangan` : "faol",
      href: "/admin/teachers",
    },
    {
      label: "Kurslar",
      value: o.courses.published + o.courses.draft + o.courses.archived,
      hint: `${o.courses.published} nashr · ${o.courses.draft} qoralama · ${o.courses.archived} arxiv`,
    },
    { label: "O'quvchilar", value: o.students.total, hint: `+${o.students.last30} so'nggi 30 kunda` },
    {
      label: "Topshiriqlar",
      value: o.submissions.total,
      hint: `${o.submissions.last30} so'nggi 30 kunda · ${o.submissions.waiting} baholanmagan`,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Boshqaruv"
        title="Platforma"
        subtitle={`Barcha o'qituvchilar bo'yicha. Masalalar: ${formatCount(o.content.problems)}, testlar: ${formatCount(o.content.tests)}.`}
      />

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => {
          const body = (
            <>
              <p className="font-mono text-[10.5px] tracking-[0.12em] text-muted-foreground uppercase">{c.label}</p>
              <p className="mt-2 font-display text-[40px] leading-none tabular-nums">{formatCount(c.value)}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">{c.hint}</p>
            </>
          );
          const cls = "rounded-2xl ring-1 ring-foreground/10 bg-card p-4 shadow-sm";
          return c.href ? (
            <Link key={c.label} href={c.href} className={`${cls} hover:ring-foreground/20 transition-colors`}>
              {body}
            </Link>
          ) : (
            <div key={c.label} className={cls}>
              {body}
            </div>
          );
        })}
      </div>

      <section className="rounded-2xl ring-1 ring-foreground/10 bg-card p-4 shadow-sm space-y-3">
        <h2 className="text-sm font-medium">So&apos;nggi 30 kun</h2>
        <PlatformActivityChart series={o.activity} />
      </section>

      <p className="text-xs text-muted-foreground">
        Biror o&apos;qituvchining kurslari, jurnali va o&apos;quvchilarini ko&apos;rish uchun{" "}
        <Link href="/admin/teachers" className="text-primary hover:underline">
          O&apos;qituvchilar
        </Link>{" "}
        sahifasida &quot;Ko&apos;rish&quot; tugmasini bosing (faqat o&apos;qish rejimi). O&apos;zgarishlar tarixi —{" "}
        <Link href="/admin/audit" className="text-primary hover:underline">
          Audit jurnali
        </Link>
        .
      </p>
    </div>
  );
}
