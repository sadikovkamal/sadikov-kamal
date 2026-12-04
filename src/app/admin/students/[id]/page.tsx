import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import { getStudentCard } from "@/lib/courses/grading";
import { GradeCells } from "../../courses/[id]/gradebook/grade-cells";

export const metadata: Metadata = { title: "O'quvchi — Admin" };

/** 7.2.2: the student's results in each of this teacher's courses. */
export default async function StudentCardPage({ params }: { params: Promise<{ id: string }> }) {
  const { ownerId } = await getOwnerScope();
  const card = await getStudentCard(ownerId, (await params).id);
  if (!card) notFound();
  const { student } = card;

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
        <h1 className="font-display text-[34px] leading-[1.05] tracking-tight sm:text-[38px]">{student.fullName}</h1>
        <p className="text-sm text-muted-foreground">
          Telegram: <span className="font-mono">{student.telegramId}</span>
          {student.tgUsername && ` · @${student.tgUsername}`} ·{" "}
          <Link href={`/admin/submissions?student=${student.id}&status=all`} className="underline">
            Topshiriqlari
          </Link>
        </p>
      </header>

      {card.courses.length === 0 && (
        <p className="text-sm text-muted-foreground">O&apos;quvchi hali kursga biriktirilmagan.</p>
      )}
      {card.courses.map((c) => (
        <section key={c.course.id} className="space-y-2">
          <h2 className="text-sm font-semibold">
            <Link href={`/admin/courses/${c.course.id}/gradebook`} className="hover:underline">
              {c.course.title}
            </Link>{" "}
            <span className="font-normal text-muted-foreground">
              · {c.row.total} / {c.maxTotal} ball · progress {c.row.percent}% ({c.row.completed}/{c.totalSteps})
            </span>
          </h2>
          {c.steps.length > 0 && (
            <div className="rounded-2xl ring-1 ring-foreground/10 bg-card overflow-x-auto">
              <table className="text-sm">
                <thead className="bg-muted/40 text-xs text-muted-foreground">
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
                    <GradeCells cells={c.row.cells} />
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
