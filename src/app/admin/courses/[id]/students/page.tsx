import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Users } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import { getCourse, listEnrollments } from "@/lib/courses/queries";
import { inviteUrl, listActiveInvites, listStudents } from "@/lib/students/queries";
import { formatDate } from "@/lib/utils";
import { EmptyState, Notice, Panel, StatusChip } from "@/components/grafit";
import { CreateInviteButton, InviteRowActions } from "../../../students/student-dialogs";
import { EnrollForm, MentorChip, UnenrollButton } from "./enroll-ui";

export const metadata: Metadata = { title: "Kurs o'quvchilari — Admin" };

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

export default async function CourseStudentsPage({ params }: { params: Promise<{ id: string }> }) {
  const { ownerId } = await getOwnerScope();
  const course = await getCourse(ownerId, (await params).id);
  if (!course) notFound();
  const [enrolled, group, invites] = await Promise.all([
    listEnrollments(ownerId, course.id),
    listStudents(ownerId),
    listActiveInvites(ownerId, course.id),
  ]);
  const enrolledIds = new Set(enrolled.map((e) => e.id));
  const candidates = group.filter((s) => !enrolledIds.has(s.id));
  const canInvite = inviteUrl("x") !== null;

  return (
    <div className="grid grid-cols-1 gap-4 sm:gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="flex min-w-0 flex-col gap-3">
        {course.status !== "published" && (
          <Notice tone="warn" title="Kurs nashr etilmagan">
            Kurs nashr etilmaguncha o&apos;quvchilar uni ko&apos;rmaydi.
          </Notice>
        )}
        <Panel
          title={
            <h2 className="flex items-center gap-2 text-[15px] font-semibold text-ink">
              Kursdagi o&apos;quvchilar
              <span className="chip mono h-5 px-1.5 text-[11px]">{enrolled.length}</span>
            </h2>
          }
        >
          {enrolled.length === 0 ? (
            <EmptyState icon={<Users />} title="Hali o'quvchi yo'q" className="py-10">
              Kurs sotilganda o&apos;quvchi shu yerda paydo bo&apos;ladi. O&apos;zingiz ham biriktirishingiz yoki
              taklif havolasini yuborishingiz mumkin.
            </EmptyState>
          ) : (
            <ul>
              {enrolled.map((s) => (
                <li
                  key={s.id}
                  className="row-h flex min-h-14 items-center gap-3 border-b border-line px-4 py-2 text-[13.5px] last:border-b-0"
                >
                  <span className="av" aria-hidden>
                    {initials(s.fullName)}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-3">
                    <Link
                      href={`/admin/students/${s.id}`}
                      className="truncate font-medium text-ink no-underline! hover:text-acc-ink"
                    >
                      {s.fullName}
                    </Link>
                    <span className="flex min-w-0 flex-wrap items-center gap-2">
                      {s.mentorId ? (
                        <MentorChip courseId={course.id} studentId={s.id} name={s.mentorName ?? "ustoz"} />
                      ) : (
                        <span className="text-[12px] text-ink3">ustoz yo&apos;q</span>
                      )}
                      {!s.inGroup && <StatusChip tone="warn">guruhda emas</StatusChip>}
                      <span className="mono text-[12px] text-ink3 sm:ml-auto">{formatDate(s.enrolledAt)}</span>
                    </span>
                  </span>
                  <UnenrollButton courseId={course.id} studentId={s.id} name={s.fullName} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <aside className="flex min-w-0 flex-col gap-4 sm:gap-6">
          <Panel title="Biriktirish" bodyClassName="p-4">
            {candidates.length === 0 ? (
              <p className="text-[13px] text-ink2">
                Guruhingizdagi barcha o&apos;quvchilar biriktirilgan.{" "}
                <Link href="/admin/students" className="text-acc-ink">
                  O&apos;quvchi qo&apos;shish
                </Link>
              </p>
            ) : (
              <EnrollForm courseId={course.id} students={candidates.map((s) => ({ id: s.id, fullName: s.fullName }))} />
            )}
          </Panel>

          <Panel
            title="Taklif havolalari"
            actions={canInvite && <CreateInviteButton courseId={course.id} />}
            bodyClassName="flex flex-col gap-3 p-4"
          >
            <p className="text-[12.5px] text-ink3">
              Havolani ochgan o&apos;quvchi guruhingizga qo&apos;shiladi va shu kursga biriktiriladi.
            </p>
            {!canInvite ? (
              <Notice tone="info" title="Havola yaratib bo'lmaydi">
                Serverda <span className="mono">TELEGRAM_BOT_USERNAME</span> sozlanishi kerak.
              </Notice>
            ) : invites.length === 0 ? (
              <p className="rounded-[10px] border border-dashed border-line2 px-3 py-4 text-center text-[13px] text-ink3">
                Faol havola yo&apos;q.
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {invites.map((inv) => (
                  <li key={inv.id} className="flex flex-col gap-2 rounded-[10px] border border-line bg-bg p-3">
                    <span className="mono flex flex-wrap items-center gap-x-2 text-[11.5px] text-ink3">
                      <span>{formatDate(inv.expiresAt)} gacha</span>
                      <span aria-hidden>·</span>
                      <span>
                        {inv.useCount}/{inv.maxUses} marta
                      </span>
                    </span>
                    <InviteRowActions id={inv.id} url={inviteUrl(inv.token)!} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </aside>
    </div>
  );
}
