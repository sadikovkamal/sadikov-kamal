import type { Metadata } from "next";
import { requireRole } from "@/lib/auth";
import { listTeachers } from "@/lib/teachers/queries";
import { formatCount } from "@/lib/utils";
import { PageHeader } from "../_components/page-header";
import { CreateTeacherButton, TeacherRowActions } from "./teacher-dialogs";

export const metadata: Metadata = {
  title: "O'qituvchilar — Admin",
  description: "O'qituvchilar ro'yxati va ularni boshqarish.",
};

export default async function TeachersPage() {
  const admin = await requireRole("admin");
  const teachers = await listTeachers();

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Boshqaruv"
        title="O'qituvchilar"
        subtitle="Har bir o'qituvchining masalalar banki va taksonomiyasi alohida."
        actions={<CreateTeacherButton />}
      />

      <div className="rounded-2xl ring-1 ring-foreground/10 bg-card shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 font-mono text-[10.5px] tracking-[0.1em] text-muted-foreground uppercase">
              <tr className="border-b">
                <th className="text-left font-medium px-3 py-2">Ism</th>
                <th className="text-left font-medium px-3 py-2">Email</th>
                <th className="text-left font-medium px-3 py-2 whitespace-nowrap">
                  Telegram ID
                </th>
                <th className="text-right font-medium px-3 py-2">Masalalar</th>
                <th className="text-right font-medium px-3 py-2">Kurslar</th>
                <th className="text-right font-medium px-3 py-2">
                  O&apos;quvchilar
                </th>
                <th className="text-left font-medium px-3 py-2">Holat</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {teachers.map((t) => (
                <tr key={t.id}>
                  <td className="px-3 py-2 font-medium">
                    {t.fullName}
                    {t.isAdmin && (
                      <span className="ml-2 text-[10px] uppercase tracking-wider text-muted-foreground">
                        admin
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{t.email}</td>
                  <td className="px-3 py-2 font-mono text-xs tabular-nums">
                    {t.telegramId ?? "—"}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatCount(t.problemCount)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatCount(t.courseCount)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatCount(t.studentCount)}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {t.disabledAt ? (
                      <span className="rounded-full bg-danger-soft px-2 py-0.5 text-destructive">Bloklangan</span>
                    ) : (
                      <span className="rounded-full bg-success-soft px-2 py-0.5 text-success">Faol</span>
                    )}
                  </td>
                  <td className="px-3 py-1.5">
                    <TeacherRowActions
                      isSelf={t.id === admin.id}
                      teacher={{
                        id: t.id,
                        fullName: t.fullName,
                        email: t.email,
                        telegramId: t.telegramId,
                        disabled: t.disabledAt !== null,
                      }}
                    />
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
