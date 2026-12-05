import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Inbox, Layers } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import { getStudentCard } from "@/lib/courses/grading";
import { Button } from "@/components/ui/button";
import { EmptyState, Panel, TableScroll } from "@/components/grafit";
import { PageHeader } from "../../_components/page-header";
import { GradeCells } from "../../courses/[id]/gradebook/grade-cells";

export const metadata: Metadata = { title: "O'quvchi — Admin" };

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

/** 7.2.2: the student's results in each of this teacher's courses. */
export default async function StudentCardPage({ params }: { params: Promise<{ id: string }> }) {
  const { ownerId } = await getOwnerScope();
  const card = await getStudentCard(ownerId, (await params).id);
  if (!card) notFound();
  const { student, courses } = card;

  const sumTotal = courses.reduce((a, c) => a + c.row.total, 0);
  const sumMax = courses.reduce((a, c) => a + c.maxTotal, 0);
  const avgPercent =
    courses.length > 0
      ? Math.round(courses.reduce((a, c) => a + c.row.percent, 0) / courses.length)
      : null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        crumbs={[{ label: "O'quvchilar", href: "/admin/students" }, { label: student.fullName }]}
        title={
          <span className="flex items-center gap-3">
            <span className="av size-10 text-[13px] sm:size-12 sm:text-[15px]" aria-hidden>
              {initials(student.fullName)}
            </span>
            <span className="min-w-0 break-words">{student.fullName}</span>
          </span>
        }
        meta={
          <>
            <span className="chip">
              Telegram <span className="mono text-ink">{student.telegramId}</span>
            </span>
            {student.tgUsername && <span className="chip mono">@{student.tgUsername}</span>}
          </>
        }
        actions={
          <Button
            variant="outline"
            size="sm"
            className="h-11 flex-1 sm:h-[30px] sm:flex-none"
            nativeButton={false}
            render={<Link href={`/admin/submissions?student=${student.id}&status=all`} />}
          >
            <Inbox data-icon="inline-start" />
            Topshiriqlari
          </Button>
        }
      />

      {courses.length === 0 ? (
        <div className="card rise d1">
          <EmptyState icon={<Layers />} title="Hali kursga biriktirilmagan">
            O&apos;quvchini kurs sahifasidagi «O&apos;quvchilar» bo&apos;limidan kursga qo&apos;shing.
          </EmptyState>
        </div>
      ) : (
        <>
          <section
            aria-label="Umumiy natija"
            className="rise d1 grid grid-cols-3 overflow-hidden rounded-[12px] border border-line bg-s1"
          >
            <div className="flex flex-col gap-1.5 border-r border-line px-3 py-3 sm:px-5 sm:py-4">
              <p className="disp tnum text-[22px] leading-none text-ink sm:text-[28px]">
                {avgPercent}%
              </p>
              <p className="subtle text-[11.5px] sm:text-[12.5px]">o&apos;rtacha progress</p>
            </div>
            <div className="flex flex-col gap-1.5 border-r border-line px-3 py-3 sm:px-5 sm:py-4">
              <p className="disp tnum text-[22px] leading-none text-ink sm:text-[28px]">
                {sumTotal}
                <span className="subtle text-[14px] sm:text-[18px]"> / {sumMax}</span>
              </p>
              <p className="subtle text-[11.5px] sm:text-[12.5px]">ball</p>
            </div>
            <div className="flex flex-col gap-1.5 px-3 py-3 sm:px-5 sm:py-4">
              <p className="disp tnum text-[22px] leading-none text-ink sm:text-[28px]">
                {courses.length}
              </p>
              <p className="subtle text-[11.5px] sm:text-[12.5px]">kurs</p>
            </div>
          </section>

          <div className="flex flex-col gap-4">
            {courses.map((c, ci) => (
              <Panel
                key={c.course.id}
                className={ci < 3 ? `rise d${ci + 2}` : "rise"}
                title={
                  <h2 className="min-w-0 text-[15px] font-semibold">
                    <Link
                      href={`/admin/courses/${c.course.id}/gradebook`}
                      className="inline-flex items-center gap-1.5 text-ink hover:text-acc-ink"
                    >
                      {c.course.title}
                      <ArrowRight className="size-3.5 text-ink3" aria-hidden />
                    </Link>
                  </h2>
                }
                actions={
                  <span className="mono text-[12.5px] text-ink2">
                    {c.row.total} / {c.maxTotal} ball
                  </span>
                }
              >
                <div className="flex items-center gap-3 px-4 py-3">
                  <span
                    className="bar flex-1"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={c.row.percent}
                    aria-label={`${c.course.title}: progress`}
                  >
                    <i style={{ width: `${Math.max(c.row.percent, c.row.percent > 0 ? 2 : 0)}%` }} />
                  </span>
                  <span className="mono shrink-0 text-[12px] text-ink2">
                    {c.row.percent}%{" "}
                    <span className="text-ink3">
                      · {c.row.completed}/{c.totalSteps} qadam
                    </span>
                  </span>
                </div>
                {c.steps.length > 0 && (
                  <div className="border-t border-line">
                    <TableScroll>
                      <table className="tbl w-auto">
                        <thead>
                          <tr>
                            {c.steps.map((s, i) => (
                              <th
                                key={s.id}
                                scope="col"
                                className="px-2 text-center"
                                title={s.pointTitle}
                              >
                                {s.kind === "test" ? "T" : "M"}
                                {i + 1}
                                <span className="mt-1 block text-[10px] font-normal tracking-normal normal-case">
                                  /{s.maxPoints ?? 0}
                                </span>
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          <tr className="mono text-[12.5px]">
                            <GradeCells cells={c.row.cells} />
                          </tr>
                        </tbody>
                      </table>
                    </TableScroll>
                  </div>
                )}
              </Panel>
            ))}
          </div>
          <p className="subtle text-[12px]">
            <span className="mono">M</span> — masala, <span className="mono">T</span> — test ·{" "}
            <span className="mono">?</span> baholanmagan · <span className="mono">↺</span> qaytarilgan
          </p>
        </>
      )}
    </div>
  );
}
