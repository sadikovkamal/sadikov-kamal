import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Users } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import { getGradebook } from "@/lib/courses/grading";
import { formatDue } from "@/lib/courses/due";
import { EmptyState } from "@/components/grafit";
import { GradeCells } from "./grade-cells";

export const metadata: Metadata = { title: "Kurs jurnali — Admin" };

function initials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? "")
      .join("") || "?"
  );
}

export default async function GradebookPage({ params }: { params: Promise<{ id: string }> }) {
  const { ownerId } = await getOwnerScope();
  const book = await getGradebook(ownerId, (await params).id);
  if (!book) notFound();
  const maxPoints = book.steps.map((s) => s.maxPoints);
  // Sticky student column: opaque background, follows row hover.
  const stickyCell = "sticky left-0 z-[1] bg-s1 group-hover:bg-s2 shadow-[1px_0_0_var(--g-line)]";

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-[17px] font-semibold text-ink">Jurnal</h2>
        <p className="text-[12.5px] text-ink3">
          Katakcha bosilsa — o&apos;sha yechimni baholash ochiladi.
        </p>
      </div>

      {book.rows.length === 0 ? (
        <div className="card">
          <EmptyState icon={<Users />} title="O'quvchi yo'q">
            Kursga hali o&apos;quvchi biriktirilmagan. &quot;O&apos;quvchilar&quot; bo&apos;limida biriktiring.
          </EmptyState>
        </div>
      ) : (
        <div className="card overflow-x-auto overscroll-x-contain">
          <table className="tbl min-w-max">
            <thead>
              <tr>
                <th scope="col" className="sticky left-0 z-[1] bg-s1 shadow-[1px_0_0_var(--g-line)]">
                  O&apos;quvchi
                </th>
                <th scope="col">Progress</th>
                {book.steps.map((s, i) => (
                  <th
                    key={s.id}
                    scope="col"
                    className="text-center!"
                    title={`${s.pointTitle}${s.dueAt ? ` · muddat ${formatDue(s.dueAt)}` : ""}`}
                  >
                    <span className={s.kind === "test" ? "text-info" : "text-acc-ink"}>
                      {s.kind === "test" ? "T" : "M"}
                      {i + 1}
                    </span>
                    <span className="mt-1 block text-[10.5px] tracking-normal text-ink3 normal-case">
                      /{s.maxPoints ?? 0}
                    </span>
                  </th>
                ))}
                <th scope="col" className="text-right!">
                  Jami <span className="tracking-normal text-ink3 normal-case">/{book.maxTotal}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {book.rows.map((r) => (
                <tr key={r.studentId} className="group">
                  <th scope="row" className={`${stickyCell} p-0! text-left font-normal normal-case tracking-normal`}>
                    <Link
                      href={`/admin/students/${r.studentId}`}
                      className="flex min-h-11 max-w-[220px] items-center gap-2.5 px-3.5 font-sans text-[13px] font-medium text-ink no-underline! hover:text-acc-ink sm:max-w-[260px]"
                    >
                      <span className="av" aria-hidden>
                        {initials(r.fullName)}
                      </span>
                      <span className="truncate">{r.fullName}</span>
                    </Link>
                  </th>
                  <td>
                    <span className="flex items-center gap-2">
                      <span
                        className="bar w-[70px]"
                        role="progressbar"
                        aria-valuenow={r.percent}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={`Progress ${r.percent}%`}
                      >
                        <i style={{ width: `${r.percent}%` }} />
                      </span>
                      <span className="mono text-[12px] text-ink3 tabular-nums">{r.percent}%</span>
                    </span>
                  </td>
                  <GradeCells cells={r.cells} maxPoints={maxPoints} />
                  <td className="mono text-right font-medium text-ink tabular-nums">{r.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] text-ink3">
        <span>Ball — oxirgi baholangan urinish.</span>
        <span className="flex items-center gap-1.5">
          <span className="chip ok mono h-[18px] px-1.5">≥ 80%</span>
          <span className="chip e mono h-[18px] px-1.5">&lt; 50%</span>
        </span>
        <span className="flex items-center gap-1">
          <span className="dot text-err" aria-hidden /> kechikkan (muddat o&apos;tgan, topshirilmagan yoki kech
          topshirilgan)
        </span>
        <span>Progress — bajarilgan qadamlar ({book.totalSteps} tadan).</span>
      </p>
    </div>
  );
}
