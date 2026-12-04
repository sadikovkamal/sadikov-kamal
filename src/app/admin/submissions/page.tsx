import type { Metadata } from "next";
import Link from "next/link";
import { getOwnerScope } from "@/lib/auth/scope";
import {
  listQueue,
  parseQueueFilters,
  queueFilterOptions,
  queueQuery,
  STATUS_LABEL,
} from "@/lib/courses/grading";
import { formatDue } from "@/lib/courses/due";
import { getNotifyDigest } from "@/lib/courses/notifications";
import { listStudents } from "@/lib/students/queries";
import { Button } from "@/components/ui/button";
import { PageHeader } from "../_components/page-header";
import { DigestToggle } from "./submission-ui";

export const metadata: Metadata = { title: "Topshiriqlar — Admin" };

const select = "h-8 rounded-lg border border-input bg-transparent px-2 text-sm";

export default async function SubmissionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { ownerId, readOnly } = await getOwnerScope();
  const sp = await searchParams;
  const f = parseQueueFilters((k) => (typeof sp[k] === "string" ? (sp[k] as string) : null));
  const [rows, options, group, digest] = await Promise.all([
    listQueue(ownerId, f),
    queueFilterOptions(ownerId, f.courseId),
    listStudents(ownerId),
    readOnly ? false : getNotifyDigest(ownerId),
  ]);
  const query = queueQuery(f);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Topshiriqlar"
        subtitle="O'quvchilar yuborgan masala yechimlari. Baholanmaganlar birinchi."
        actions={!readOnly && <DigestToggle on={digest} />}
      />

      <form className="flex flex-wrap items-end gap-2 text-sm" aria-label="Filtrlar">
        <select name="course" defaultValue={f.courseId ?? ""} className={select} aria-label="Kurs">
          <option value="">Barcha kurslar</option>
          {options.courses.map((c) => (
            <option key={c.id} value={c.id}>{c.title}</option>
          ))}
        </select>
        {f.courseId && (
          <select name="step" defaultValue={f.stepId ?? ""} className={select} aria-label="Step">
            <option value="">Barcha masalalar</option>
            {options.steps.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
        )}
        <select name="student" defaultValue={f.studentId ?? ""} className={select} aria-label="O'quvchi">
          <option value="">Barcha o&apos;quvchilar</option>
          {group.map((s) => (
            <option key={s.id} value={s.id}>{s.fullName}</option>
          ))}
        </select>
        <select name="status" defaultValue={f.status} className={select} aria-label="Holat">
          <option value="pending">Baholanmaganlar</option>
          <option value="all">Hammasi</option>
        </select>
        <Button type="submit" size="sm" variant="outline">Filtrlash</Button>
      </form>

      <div className="rounded-2xl ring-1 ring-foreground/10 bg-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="text-left font-medium px-3 py-2">O&apos;quvchi</th>
              <th className="text-left font-medium px-3 py-2">Kurs · masala</th>
              <th className="text-left font-medium px-3 py-2">Yuborilgan</th>
              <th className="text-left font-medium px-3 py-2">Holat</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.length === 0 && (
              <tr>
                <td colSpan={4} className="px-3 py-8 text-center text-muted-foreground">
                  {f.status === "pending" ? "Baholanmagan yechim yo'q." : "Yechim topilmadi."}
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-muted/30">
                <td className="px-3 py-2 font-medium">
                  <Link href={`/admin/submissions/${r.id}${query ? `?${query}` : ""}`} className="hover:underline">
                    {r.studentName}
                  </Link>
                </td>
                <td className="px-3 py-2">
                  {r.courseTitle} · {r.pointTitle}
                  {r.problemCode && <span className="ml-1 font-mono text-xs text-muted-foreground">{r.problemCode}</span>}
                </td>
                <td className="px-3 py-2 text-xs text-muted-foreground whitespace-nowrap">
                  {formatDue(r.createdAt)} · {r.attemptNo}-urinish
                  {r.late && <span className="ml-1 text-destructive">kechikkan</span>}
                </td>
                <td className="px-3 py-2 text-xs whitespace-nowrap">
                  {STATUS_LABEL[r.status]}
                  {r.status === "graded" && ` · ${r.score} / ${r.maxPoints ?? 0}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
