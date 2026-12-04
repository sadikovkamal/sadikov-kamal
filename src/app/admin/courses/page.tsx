import type { Metadata } from "next";
import Link from "next/link";
import { getOwnerScope } from "@/lib/auth/scope";
import { listCourses } from "@/lib/courses/queries";
import { formatDate } from "@/lib/utils";
import { PageHeader } from "../_components/page-header";
import { NewCourseButton, StatusBadge } from "./course-ui";

export const metadata: Metadata = {
  title: "Kurslar — Admin",
  description: "Kurslar ro'yxati.",
};

export default async function CoursesPage() {
  const { ownerId, readOnly } = await getOwnerScope();
  const rows = await listCourses(ownerId);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Kontent"
        title="Kurslar"
        subtitle="Bob → Stage → Point → Step tuzilmasidagi kurslar. O'quvchilar ularni Telegram Mini App'da o'qiydi."
        actions={!readOnly && <NewCourseButton />}
      />
      <div className="rounded-2xl ring-1 ring-foreground/10 bg-card shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 font-mono text-[10.5px] tracking-[0.1em] text-muted-foreground uppercase">
              <tr className="border-b">
                <th className="text-left font-medium px-3 py-2">Nomi</th>
                <th className="text-left font-medium px-3 py-2">Holat</th>
                <th className="text-right font-medium px-3 py-2">Steplar</th>
                <th className="text-right font-medium px-3 py-2">O&apos;quvchilar</th>
                <th className="text-left font-medium px-3 py-2">O&apos;zgargan</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-muted-foreground">
                    Hali kurs yo&apos;q.
                  </td>
                </tr>
              )}
              {rows.map((c) => (
                <tr key={c.id} className={c.status === "archived" ? "opacity-60" : undefined}>
                  <td className="px-3 py-2 font-medium">
                    <Link href={`/admin/courses/${c.id}`} className="hover:underline">
                      {c.title}
                    </Link>
                  </td>
                  <td className="px-3 py-2">
                    <StatusBadge status={c.status} />
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{c.stepCount}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{c.studentCount}</td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">
                    {formatDate(c.updatedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
