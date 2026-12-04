import type { Metadata } from "next";
import Link from "next/link";
import { Avatar } from "@/components/initials-avatar";
import { cn } from "@/lib/utils";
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
        eyebrow="Kontent"
        title="Topshiriqlar"
        subtitle="O'quvchilar yuborgan masala yechimlari. Baholanmaganlar birinchi."
        actions={!readOnly && <DigestToggle on={digest} />}
      />

      <nav aria-label="Holat" className="inline-flex w-fit gap-1 rounded-xl bg-muted p-1 text-sm">
        {(["pending", "all"] as const).map((st) => {
          const q = queueQuery({ ...f, status: st });
          const active = f.status === st;
          return (
            <Link
              key={st}
              href={`/admin/submissions${q ? `?${q}` : ""}`}
              aria-current={active ? "page" : undefined}
              className={cn(
                "rounded-lg px-3 py-1.5 transition-colors",
                active ? "bg-card font-medium shadow-sm" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {st === "pending" ? "Baholanmaganlar" : "Hammasi"}
            </Link>
          );
        })}
      </nav>

      <form className="flex flex-wrap items-end gap-2 text-sm" aria-label="Filtrlar">
        <input type="hidden" name="status" value={f.status} />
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
        <Button type="submit" size="sm" variant="outline">Filtrlash</Button>
      </form>

      <div className="rounded-2xl ring-1 ring-foreground/10 bg-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 font-mono text-[10.5px] tracking-[0.1em] text-muted-foreground uppercase">
            <tr className="border-b">
              <th className="text-left font-medium px-3 py-2">O&apos;quvchi</th>
              <th className="text-left font-medium px-3 py-2">Kurs · masala</th>
              <th className="text-left font-medium px-3 py-2">Yuborilgan</th>
              <th className="text-left font-medium px-3 py-2">Holat</th>
              <th className="px-3 py-2"><span className="sr-only">Amal</span></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-6 py-12 text-center">
                  <p className="font-display text-xl">
                    {f.status === "pending" ? "Baholanmagan yechim yo'q" : "Yechim topilmadi"}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {f.status === "pending"
                      ? "Hammasi baholangan. Yangi yechim kelganda Telegram orqali xabar olasiz."
                      : "Filtrlarni o'zgartirib ko'ring."}
                  </p>
                  {query && (
                    <Link href="/admin/submissions" className="mt-3 inline-block text-sm text-primary underline-offset-2 hover:underline">
                      Filtrlarni tozalash
                    </Link>
                  )}
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={r.id} className={cn("hover:bg-muted/30", r.status !== "submitted" && "text-foreground/80")}>
                <td className="px-3 py-2.5 font-medium">
                  <span className="flex items-center gap-2.5">
                    <Avatar name={r.studentName} className="size-8 text-[11px]" />
                    {r.studentName}
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  {r.courseTitle} · {r.pointTitle}
                  {r.problemCode && <span className="ml-1 font-mono text-xs text-muted-foreground">{r.problemCode}</span>}
                  <span className="block text-xs text-muted-foreground">{r.attemptNo}-urinish</span>
                </td>
                <td className="px-3 py-2.5 text-sm whitespace-nowrap text-muted-foreground">{formatDue(r.createdAt)}</td>
                <td className="px-3 py-2.5 text-xs whitespace-nowrap">
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5",
                      r.status === "graded"
                        ? "bg-success-soft text-success"
                        : r.status === "returned"
                          ? "bg-muted text-muted-foreground"
                          : r.late
                            ? "bg-danger-soft text-destructive"
                            : "bg-gold-soft text-gold-strong"
                    )}
                  >
                    {r.status === "graded"
                      ? `${r.score} / ${r.maxPoints ?? 0}`
                      : r.status === "submitted" && r.late
                        ? "kechikkan"
                        : r.status === "submitted"
                          ? "kutmoqda"
                          : STATUS_LABEL[r.status]}
                  </span>
                </td>
                <td className="px-3 py-2 text-right">
                  <Button
                    size="sm"
                    variant={r.status === "submitted" ? "default" : "ghost"}
                    nativeButton={false}
                    render={
                      <Link href={`/admin/submissions/${r.id}${query ? `?${query}` : ""}`}>
                        {r.status === "submitted" ? "Baholash" : "Ko'rish"}
                      </Link>
                    }
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
