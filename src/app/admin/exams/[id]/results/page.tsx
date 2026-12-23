import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BarChart3 } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import { formatDue } from "@/lib/courses/due";
import { examResults } from "@/lib/exams/admin";
import { formatClock, formatPoints, percentOf } from "@/lib/exams/rules";
import { EmptyState, Metric, Panel, TableScroll } from "@/components/grafit";
import { cn } from "@/lib/utils";
import { PageHeader } from "../../../_components/page-header";

export const metadata: Metadata = { title: "Natijalar — Admin" };

export default async function ExamResultsPage({ params }: { params: Promise<{ id: string }> }) {
  const { ownerId } = await getOwnerScope();
  const { id } = await params;
  const data = await examResults(ownerId, id);
  if (!data) notFound();
  const { exam, people, questions } = data;
  const percents = people.map((p) => percentOf(p.score, p.max_score));
  const average = percents.length ? Math.round(percents.reduce((a, b) => a + b, 0) / percents.length) : 0;
  const passed = exam.passPercent === null ? null : percents.filter((p) => p >= exam.passPercent!).length;
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={[
          { label: "Olimpiada va testlar", href: "/admin/exams" },
          { label: exam.title, href: `/admin/exams/${id}` },
          { label: "Natijalar" },
        ]}
        title="Natijalar"
        subtitle={exam.title}
      />
      {people.length === 0 ? (
        <div className="card">
          <EmptyState icon={<BarChart3 />} title="Hali topshirgan yo'q">
            Boshlaganlar: {data.started}
          </EmptyState>
        </div>
      ) : (
        <>
          <div className="rise d1 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Metric label="Topshirgan" value={people.length} />
            <Metric label="O'rtacha" value={`${average}%`} />
            {passed !== null && <Metric label="O'tgan" value={passed} foot={`chegara ${exam.passPercent}%`} />}
          </div>
          <Panel title="Ishtirokchilar" className="rise d2">
            <TableScroll>
              <table className="tbl">
                <thead>
                  <tr>
                    <th className="w-12 text-right!">№</th>
                    <th>O&apos;quvchi</th>
                    <th className="text-right!">Ball</th>
                    <th className="text-right!">%</th>
                    <th className="text-right!">To&apos;g&apos;ri / xato</th>
                    <th className="text-right!">Vaqt</th>
                    <th className="text-right!">Urinish</th>
                    <th className="text-right!">Topshirdi</th>
                  </tr>
                </thead>
                <tbody>
                  {people.map((p) => (
                    <tr key={p.id}>
                      <td className="mono text-right text-ink3">{p.place}</td>
                      <td className="whitespace-nowrap">
                        <span className="text-ink">{p.name}</span>
                        {p.tg_username && <span className="subtle ml-2 text-[12px]">@{p.tg_username}</span>}
                      </td>
                      <td className="mono text-right font-medium whitespace-nowrap text-ink">
                        {formatPoints(p.score)}
                        <span className="subtle"> / {formatPoints(p.max_score)}</span>
                      </td>
                      <td className="mono text-right">{percentOf(p.score, p.max_score)}</td>
                      <td className="mono text-right whitespace-nowrap">
                        <span className="text-ok">{p.correct}</span> / <span className="text-err">{p.wrong}</span>
                      </td>
                      <td className="mono text-right">{formatClock(p.seconds)}</td>
                      <td className="mono text-right">{p.attempts}</td>
                      <td className="mono text-right text-[12px] whitespace-nowrap text-ink3">{formatDue(p.submitted_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          </Panel>
          <Panel title="Savollar bo'yicha" className="rise d3">
            <ol>
              {questions.map((q, i) => {
                const pc = percentOf(q.correct, q.total);
                return (
                  <li key={q.id} className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-b-0">
                    <span className="mono subtle w-6 shrink-0 text-right text-[12.5px]">{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-1 text-[13.5px] text-ink" dangerouslySetInnerHTML={{ __html: q.preview }} />
                      <span className="subtle tnum text-[12px]">
                        {q.correct} to&apos;g&apos;ri · {q.answered - q.correct} xato · {q.total - q.answered} javobsiz
                      </span>
                    </span>
                    <span className="bar w-20 shrink-0 sm:w-40" aria-hidden>
                      <i style={{ width: `${pc}%` }} />
                    </span>
                    <span className={cn("mono w-10 shrink-0 text-right text-[13px]", pc < 30 ? "text-err" : "text-ink")}>{pc}%</span>
                  </li>
                );
              })}
            </ol>
          </Panel>
        </>
      )}
    </div>
  );
}
