import type { Metadata } from "next";
import Link from "next/link";
import { Avatar } from "@/components/initials-avatar";
import { notFound } from "next/navigation";
import { getOwnerScope } from "@/lib/auth/scope";
import { getCourse, listEnrollments } from "@/lib/courses/queries";
import { inviteUrl, listActiveInvites, listStudents } from "@/lib/students/queries";
import { formatDate } from "@/lib/utils";
import { CreateInviteButton, InviteRowActions } from "../../../students/student-dialogs";
import { EnrollForm, UnenrollButton } from "./enroll-ui";

export const metadata: Metadata = { title: "Kurs o'quvchilari — Admin" };

export default async function CourseStudentsPage({ params }: { params: Promise<{ id: string }> }) {
  const { ownerId, readOnly } = await getOwnerScope();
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
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px] gap-6">
      <section className="space-y-2">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          Kursdagi o&apos;quvchilar
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-normal tabular-nums text-muted-foreground">
            {enrolled.length}
          </span>
        </h2>
        {course.status !== "published" && (
          <p className="text-xs text-muted-foreground">
            Kurs nashr etilmaguncha o&apos;quvchilar uni ko&apos;rmaydi.
          </p>
        )}
        <ul className="divide-y rounded-2xl ring-1 ring-foreground/10 bg-card text-sm">
          {enrolled.length === 0 && (
            <li className="px-3 py-6 text-center text-muted-foreground">Hali o&apos;quvchi biriktirilmagan.</li>
          )}
          {enrolled.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-4 py-2.5">
              <Avatar name={s.fullName} className="size-8 text-[11px]" />
              <Link href={`/admin/students/${s.id}`} className="min-w-0 flex-1 truncate font-medium hover:underline">
                {s.fullName}
              </Link>
              {!s.inGroup && <span className="text-xs text-warning">guruhda emas</span>}
              <span className="text-xs text-muted-foreground">{formatDate(s.enrolledAt)}</span>
              {!readOnly && <UnenrollButton courseId={course.id} studentId={s.id} name={s.fullName} />}
            </li>
          ))}
        </ul>
      </section>

      {!readOnly && (
        <aside className="space-y-5">
          <section className="space-y-3 rounded-2xl bg-card p-4 ring-1 ring-foreground/10">
            <h2 className="text-base font-semibold">Biriktirish</h2>
            {candidates.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Guruhingizdagi barcha o&apos;quvchilar biriktirilgan.{" "}
                <Link href="/admin/students" className="underline">
                  O&apos;quvchi qo&apos;shish
                </Link>
              </p>
            ) : (
              <EnrollForm courseId={course.id} students={candidates.map((s) => ({ id: s.id, fullName: s.fullName }))} />
            )}
          </section>
          <section className="space-y-2 rounded-2xl bg-card p-4 ring-1 ring-foreground/10">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold">Kursga taklif havolalari</h2>
              {canInvite && <CreateInviteButton courseId={course.id} />}
            </div>
            <p className="text-xs text-muted-foreground">
              Havolani ochgan o&apos;quvchi guruhingizga qo&apos;shiladi va shu kursga biriktiriladi.
            </p>
            {!canInvite ? (
              <p className="text-sm text-muted-foreground">
                Havola yaratish uchun serverda TELEGRAM_BOT_USERNAME sozlanishi kerak.
              </p>
            ) : (
              <ul className="divide-y rounded-2xl ring-1 ring-foreground/10 bg-card text-sm">
                {invites.length === 0 && <li className="px-3 py-3 text-muted-foreground">Faol havola yo&apos;q.</li>}
                {invites.map((inv) => (
                  <li key={inv.id} className="space-y-1 px-3 py-2">
                    <span className="text-xs text-muted-foreground">
                      {formatDate(inv.expiresAt)} gacha · {inv.useCount}/{inv.maxUses} marta
                    </span>
                    <InviteRowActions id={inv.id} url={inviteUrl(inv.token)!} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      )}
    </div>
  );
}
