import type { Metadata } from "next";
import Link from "next/link";
import dynamic from "next/dynamic";
import { ArrowRight, Eye, History } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { getPlatformOverview } from "@/lib/admin/overview";
import { formatCount } from "@/lib/utils";
import { Metric, Panel } from "@/components/grafit";
import { PageHeader } from "../_components/page-header";

export const metadata: Metadata = {
  title: "Platforma — Admin",
  description: "Butun platforma bo'yicha umumiy ko'rsatkichlar.",
};

const PlatformActivityChart = dynamic(
  () => import("./platform-chart").then((m) => m.PlatformActivityChart),
  { loading: () => <div className="skel h-[200px] w-full" /> }
);

/** Admin dashboard (roadmap 8.1.1): every teacher's data, counts only. */
export default async function PlatformPage() {
  await requireRole("admin");
  const o = await getPlatformOverview();
  const totalCourses = o.courses.published + o.courses.draft + o.courses.archived;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Boshqaruv"
        title="Platforma"
        subtitle="Butun platforma bo'yicha umumiy ko'rsatkichlar — barcha o'qituvchilar."
        meta={
          <>
            <span className="chip">
              Masalalar <span className="mono text-ink">{formatCount(o.content.problems)}</span>
            </span>
            <span className="chip">
              Test savollari <span className="mono text-ink">{formatCount(o.content.tests)}</span>
            </span>
          </>
        }
      />

      <section aria-label="Asosiy ko'rsatkichlar" className="rise d1 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Metric
          label="O'qituvchilar"
          value={formatCount(o.teachers.active)}
          href="/admin/teachers"
          foot={
            o.teachers.blocked ? (
              <span className="text-err">{o.teachers.blocked} ta bloklangan</span>
            ) : (
              "hammasi faol"
            )
          }
        />
        <Metric
          label="O'quvchilar"
          value={formatCount(o.students.total)}
          foot={
            o.students.last30 > 0 ? (
              <span className="text-ok">+{formatCount(o.students.last30)} · 30 kun</span>
            ) : (
              "30 kunda yangi yo'q"
            )
          }
        />
        <Metric
          label="Kurslar"
          value={formatCount(totalCourses)}
          foot={`${o.courses.published} nashr · ${o.courses.draft} qoralama · ${o.courses.archived} arxiv`}
        />
        <Metric
          label="Topshiriqlar"
          value={formatCount(o.submissions.total)}
          foot={
            <>
              {formatCount(o.submissions.last30)} · 30 kun
              {o.submissions.waiting > 0 && (
                <>
                  {" · "}
                  <span className="text-warn">{formatCount(o.submissions.waiting)} baholanmagan</span>
                </>
              )}
            </>
          }
        />
      </section>

      <Panel
        className="rise d2"
        title="So'nggi 30 kun"
        actions={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink3">
            <span className="flex items-center gap-1.5">
              <span className="h-0.5 w-2.5 bg-acc-ink" aria-hidden />
              Topshiriqlar
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 border-t-2 border-dashed border-ok" aria-hidden />
              Yangi o&apos;quvchilar
            </span>
          </span>
        }
        bodyClassName="p-4 sm:p-5"
      >
        <PlatformActivityChart series={o.activity} />
      </Panel>

      <div className="rise d3 grid grid-cols-1 gap-3 md:grid-cols-2">
        <Link
          href="/admin/teachers"
          className="card lift flex min-h-11 items-start gap-3 p-4 text-ink no-underline!"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-s2 text-ink2">
            <Eye className="size-4" aria-hidden />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-[14px] font-medium">O&apos;qituvchi panelini ko&apos;rish</span>
            <span className="subtle text-[12.5px]">
              Kurslar, jurnal va o&apos;quvchilar — faqat ko&apos;rish rejimida.
            </span>
          </span>
          <ArrowRight className="mt-0.5 size-4 shrink-0 text-ink3" aria-hidden />
        </Link>
        <Link
          href="/admin/audit"
          className="card lift flex min-h-11 items-start gap-3 p-4 text-ink no-underline!"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-s2 text-ink2">
            <History className="size-4" aria-hidden />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-[14px] font-medium">Audit jurnali</span>
            <span className="subtle text-[12.5px]">Kim, qachon, nimani o&apos;zgartirgani.</span>
          </span>
          <ArrowRight className="mt-0.5 size-4 shrink-0 text-ink3" aria-hidden />
        </Link>
      </div>
    </div>
  );
}
