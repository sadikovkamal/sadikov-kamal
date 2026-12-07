import type { Metadata } from "next";
import { IdCard } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { listTeachers, type TeacherRow } from "@/lib/teachers/queries";
import { formatCount } from "@/lib/utils";
import { EmptyState, StatusChip, TableScroll } from "@/components/grafit";
import { PageHeader } from "../_components/page-header";
import { CreateTeacherButton, TeacherRowActions, type TeacherShape } from "./teacher-dialogs";

export const metadata: Metadata = {
  title: "O'qituvchilar — Admin",
  description: "O'qituvchilar ro'yxati va ularni boshqarish.",
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

function shape(t: TeacherRow): TeacherShape {
  return {
    id: t.id,
    fullName: t.fullName,
    email: t.email,
    telegramId: t.telegramId,
    disabled: t.disabledAt !== null,
  };
}

function TeacherStatus({ t }: { t: TeacherRow }) {
  return t.disabledAt ? (
    <StatusChip tone="err">Bloklangan</StatusChip>
  ) : (
    <StatusChip tone="ok">Faol</StatusChip>
  );
}

export default async function TeachersPage() {
  const admin = await requireRole("admin");
  const teachers = await listTeachers();
  const blocked = teachers.filter((t) => t.disabledAt).length;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Boshqaruv"
        title="O'qituvchilar"
        subtitle="Har bir o'qituvchining masalalar banki va taksonomiyasi alohida."
        meta={
          teachers.length > 0 && (
            <>
              <span className="chip">
                Jami <span className="mono text-ink">{teachers.length}</span>
              </span>
              {blocked > 0 && <StatusChip tone="err">{blocked} ta bloklangan</StatusChip>}
            </>
          )
        }
        actions={<CreateTeacherButton />}
      />

      {teachers.length === 0 ? (
        <div className="card rise d1">
          <EmptyState icon={<IdCard />} title="Hali o'qituvchi yo'q">
            O&apos;qituvchi qo&apos;shing — unga parol o&apos;rnatish havolasi beriladi.
          </EmptyState>
        </div>
      ) : (
        <>
          {/* ≥768: table */}
          <div className="card rise d1 hidden overflow-hidden md:block">
            <TableScroll>
              <table className="tbl min-w-[900px]">
                <thead>
                  <tr>
                    <th scope="col">Ism</th>
                    <th scope="col">Telegram ID</th>
                    <th scope="col" className="text-right">
                      Masalalar
                    </th>
                    <th scope="col" className="text-right">
                      Kurslar
                    </th>
                    <th scope="col" className="text-right">
                      O&apos;quvchilar
                    </th>
                    <th scope="col">Holat</th>
                    <th scope="col">
                      <span className="sr-only">Amallar</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {teachers.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <span className="flex items-center gap-2.5">
                          <span className="av" aria-hidden>
                            {initials(t.fullName)}
                          </span>
                          <span className="min-w-0">
                            <span className="flex items-center gap-2 font-medium text-ink">
                              {t.fullName}
                              {t.isAdmin && <span className="chip a mono h-[18px] px-1.5 text-[10.5px]">admin</span>}
                              {t.id === admin.id && <span className="subtle text-[12px]">(siz)</span>}
                            </span>
                            <span className="subtle block truncate text-[12px]">{t.email}</span>
                          </span>
                        </span>
                      </td>
                      <td className="mono whitespace-nowrap text-[12.5px] text-ink2">
                        {t.telegramId ?? <span className="text-ink3">—</span>}
                      </td>
                      <td className="mono text-right">{formatCount(t.problemCount)}</td>
                      <td className="mono text-right">{formatCount(t.courseCount)}</td>
                      <td className="mono text-right">{formatCount(t.studentCount)}</td>
                      <td>
                        <TeacherStatus t={t} />
                      </td>
                      <td className="py-1.5">
                        <TeacherRowActions isSelf={t.id === admin.id} teacher={shape(t)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          </div>

          {/* <768: stacked cards */}
          <ul className="rise d1 flex flex-col gap-2 md:hidden">
            {teachers.map((t) => (
              <li key={t.id} className="card flex flex-col gap-3 p-3.5">
                <div className="flex items-start gap-3">
                  <span className="av size-9 text-[12px]" aria-hidden>
                    {initials(t.fullName)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] font-medium text-ink">
                      <span className="min-w-0 break-words">{t.fullName}</span>
                      {t.isAdmin && <span className="chip a mono h-[18px] px-1.5 text-[10.5px]">admin</span>}
                      {t.id === admin.id && <span className="subtle text-[12px] font-normal">(siz)</span>}
                    </p>
                    <p className="subtle truncate text-[12.5px]">{t.email}</p>
                  </div>
                  <TeacherStatus t={t} />
                </div>
                <dl className="grid grid-cols-3 overflow-hidden rounded-[10px] border border-line">
                  {[
                    ["Masalalar", t.problemCount],
                    ["Kurslar", t.courseCount],
                    ["O'quvchilar", t.studentCount],
                  ].map(([label, n], i) => (
                    <div
                      key={label}
                      className={`flex flex-col-reverse px-3 py-2 ${i < 2 ? "border-r border-line" : ""}`}
                    >
                      <dt className="subtle text-[11.5px]">{label}</dt>
                      <dd className="disp tnum text-[18px] leading-tight text-ink">
                        {formatCount(Number(n))}
                      </dd>
                    </div>
                  ))}
                </dl>
                {t.telegramId != null && (
                  <p className="subtle text-[12px]">
                    Telegram ID <span className="mono text-ink2">{t.telegramId}</span>
                  </p>
                )}
                <div className="border-t border-line pt-2">
                  <TeacherRowActions isSelf={t.id === admin.id} teacher={shape(t)} />
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
