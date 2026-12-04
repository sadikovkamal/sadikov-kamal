import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import { getStudentCard } from "@/lib/courses/grading";
import { Avatar } from "@/components/initials-avatar";
import { GradeCells } from "../../courses/[id]/gradebook/grade-cells";

export const metadata: Metadata = { title: "O'quvchi — Admin" };

/** 7.2.2: the student's results in each of this teacher's courses. */
export default async function StudentCardPage({ params }: { params: Promise<{ id: string }> }) {
  const { ownerId } = await getOwnerScope();
  const card = await getStudentCard(ownerId, (await params).id);
  if (!card) notFound();
  const { student } = card;
  const cells = card.courses.flatMap((c) => c.row.cells);
  const avgPercent = card.courses.length
    ? Math.round(card.courses.reduce((n, c) => n + c.row.percent, 0) / card.courses.length)
    : 0;
  const graded = cells.filter((c) => c.score !== null).length;
  const late = cells.filter((c) => c.late).length;

  return (
    <div className="space-y-5">
      <header className="space-y-2">
        <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-xs text-muted-foreground">
          <Link href="/admin/students" className="hover:text-foreground transition-colors">
            O&apos;quvchilar
          </Link>
          <ChevronRight className="size-3" aria-hidden />
          <span className="truncate text-foreground/80">{student.fullName}</span>
        </nav>
        <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-card p-5 shadow-sm ring-1 ring-foreground/10">
          <Avatar name={student.fullName} className="size-16 font-display text-2xl font-normal" />
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-[32px] leading-[1.05] tracking-tight sm:text-[38px]">{student.fullName}</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Telegram ID <span className="font-mono">{student.telegramId}</span>
              {student.tgUsername && ` · @${student.tgUsername}`} ·{" "}
              <Link href={`/admin/submissions?student=${student.id}&status=all`} className="text-primary underline-offset-2 hover:underline">
                Topshiriqlari
              </Link>
            </p>
          </div>
          <dl className="grid w-full grid-cols-3 gap-2 sm:w-auto">
            {[
              { n: `${avgPercent}%`, label: "o'rtacha progress", tone: "" },
              { n: graded, label: "baholangan", tone: "" },
              { n: late, label: "kechikkan", tone: late > 0 ? "text-destructive" : "" },
            ].map((x) => (
              <div key={x.label} className="rounded-xl bg-muted/60 px-4 py-2.5 text-center">
                <dd className={`font-display text-[28px] leading-none tabular-nums ${x.tone}`}>{x.n}</dd>
                <dt className="mt-1 text-[11px] text-muted-foreground">{x.label}</dt>
              </div>
            ))}
          </dl>
        </div>
      </header>

      {card.courses.length === 0 && (
        <p className="text-sm text-muted-foreground">O&apos;quvchi hali kursga biriktirilmagan.</p>
      )}
      {card.courses.map((c) => (
        <section key={c.course.id} className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-base font-semibold">
              <Link href={`/admin/courses/${c.course.id}/gradebook`} className="hover:underline">
                {c.course.title}
              </Link>
            </h2>
            <span className="h-1.5 w-28 overflow-hidden rounded-full bg-muted" aria-hidden>
              <span
                className={`block h-full rounded-full ${c.row.percent >= 50 ? "bg-success" : "bg-gold"}`}
                style={{ width: `${c.row.percent}%` }}
              />
            </span>
            <span className="text-sm text-muted-foreground tabular-nums">
              {c.row.percent}% ({c.row.completed}/{c.totalSteps}) · {c.row.total} / {c.maxTotal} ball
            </span>
          </div>
          {c.steps.length > 0 && (
            <div className="rounded-2xl ring-1 ring-foreground/10 bg-card overflow-x-auto">
              <table className="text-sm">
                <thead className="bg-muted/40 font-mono text-[10.5px] tracking-[0.1em] text-muted-foreground uppercase">
                  <tr className="border-b">
                    {c.steps.map((s, i) => (
                      <th key={s.id} className="px-2 py-2 font-medium text-center whitespace-nowrap" title={s.pointTitle}>
                        {s.kind === "test" ? "T" : "M"}
                        {i + 1}
                        <span className="block font-normal">/{s.maxPoints ?? 0}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <GradeCells cells={c.row.cells} maxes={c.steps.map((s) => s.maxPoints ?? 0)} />
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
