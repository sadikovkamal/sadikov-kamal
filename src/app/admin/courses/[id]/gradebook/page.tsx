import type { Metadata } from "next";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { notFound } from "next/navigation";
import { getOwnerScope } from "@/lib/auth/scope";
import { getGradebook } from "@/lib/courses/grading";
import { formatDue } from "@/lib/courses/due";
import { GradeCells } from "./grade-cells";

export const metadata: Metadata = { title: "Kurs jurnali — Admin" };

export default async function GradebookPage({ params }: { params: Promise<{ id: string }> }) {
  const { ownerId } = await getOwnerScope();
  const book = await getGradebook(ownerId, (await params).id);
  if (!book) notFound();

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-2xl bg-card ring-1 ring-foreground/10">
        <table className="w-full text-sm">
          <thead className="bg-muted font-mono text-[10.5px] tracking-[0.1em] text-muted-foreground uppercase">
            <tr className="border-b">
              <th className="sticky left-0 bg-muted px-3 py-2.5 text-left font-medium">O&apos;quvchi</th>
              <th className="px-3 py-2.5 text-left font-medium">Progress</th>
              {book.steps.map((s, i) => (
                <th
                  key={s.id}
                  className="px-2 py-2 font-medium text-center whitespace-nowrap"
                  title={`${s.pointTitle}${s.dueAt ? ` · muddat ${formatDue(s.dueAt)}` : ""}`}
                >
                  {s.kind === "test" ? "T" : "M"}
                  {i + 1}
                  <span className="block font-normal">/{s.maxPoints ?? 0}</span>
                </th>
              ))}
              <th className="px-3 py-2 font-medium text-right">Jami /{book.maxTotal}</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {book.rows.length === 0 && (
              <tr>
                <td colSpan={book.steps.length + 3} className="px-3 py-8 text-center text-muted-foreground">
                  Kursga hali o&apos;quvchi biriktirilmagan.
                </td>
              </tr>
            )}
            {book.rows.map((r) => (
              <tr key={r.studentId}>
                <td className="sticky left-0 bg-card px-3 py-2 font-medium whitespace-nowrap">
                  <Link href={`/admin/students/${r.studentId}`} className="hover:underline">
                    {r.fullName}
                  </Link>
                </td>
                <td className="px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="h-1.5 w-24 overflow-hidden rounded-full bg-muted" aria-hidden>
                      <span
                        className={cn("block h-full rounded-full", r.percent >= 50 ? "bg-success" : "bg-gold")}
                        style={{ width: `${r.percent}%` }}
                      />
                    </span>
                    <span className="text-xs tabular-nums">{r.percent}%</span>
                  </div>
                </td>
                <GradeCells cells={r.cells} maxes={book.steps.map((s) => s.maxPoints ?? 0)} />
                <td className="px-3 py-2 text-right tabular-nums font-medium">{r.total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        Ball — oxirgi baholangan urinish. Katakcha bosilsa — o&apos;sha yechimni baholash ekrani ochiladi.
        Progress — bajarilgan qadamlar ({book.totalSteps} tadan).
      </p>
    </div>
  );
}
