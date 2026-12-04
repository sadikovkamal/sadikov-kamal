import type { Metadata } from "next";
import Link from "next/link";
import { Avatar } from "@/components/initials-avatar";
import { getOwnerScope } from "@/lib/auth/scope";
import { inviteUrl, listActiveInvites, listStudents } from "@/lib/students/queries";
import { formatDate } from "@/lib/utils";
import { PageHeader } from "../_components/page-header";
import {
  AddStudentButton,
  CreateInviteButton,
  InviteRowActions,
  StudentRowActions,
} from "./student-dialogs";

export const metadata: Metadata = {
  title: "O'quvchilar — Admin",
  description: "O'quvchilar ro'yxati va taklif havolalari.",
};

export default async function StudentsPage() {
  const { ownerId, readOnly } = await getOwnerScope();
  const [students, invites] = await Promise.all([
    listStudents(ownerId),
    listActiveInvites(ownerId),
  ]);
  const canInvite = inviteUrl("x") !== null;
  const unreachable = students.filter((s) => s.botBlockedAt || !s.botStartedAt).length;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Kontent"
        title="O'quvchilar"
        subtitle="O'quvchilar Telegram Mini App orqali o'qiydi. Ism-familiyani siz kiritasiz."
        actions={
          !readOnly && (
            <>
              {canInvite && <CreateInviteButton />}
              <AddStudentButton />
            </>
          )
        }
      />

      {unreachable > 0 && (
        <p
          role="status"
          className="rounded-lg bg-warning-soft px-4 py-3 text-sm text-warning"
        >
          {unreachable} ta o&apos;quvchiga bot xabari yetib bormaydi: ular botni hali
          ochmagan yoki bloklagan. Ularga taklif havolasini yuboring — havola orqali
          ilovani ochgach, xabarlar kela boshlaydi.
        </p>
      )}

      <div className="rounded-2xl ring-1 ring-foreground/10 bg-card shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 font-mono text-[10.5px] tracking-[0.1em] text-muted-foreground uppercase">
              <tr className="border-b">
                <th className="text-left font-medium px-3 py-2">Ism</th>
                <th className="text-left font-medium px-3 py-2 whitespace-nowrap">
                  Telegram
                </th>
                <th className="text-left font-medium px-3 py-2">Bot</th>
                <th className="text-left font-medium px-3 py-2">Qo&apos;shilgan</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {students.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-muted-foreground">
                    Hali o&apos;quvchi yo&apos;q. Telegram ID orqali qo&apos;shing yoki
                    taklif havolasini yuboring.
                  </td>
                </tr>
              )}
              {students.map((s) => (
                <tr key={s.id}>
                  <td className="px-3 py-2.5 font-medium">
                    <Link href={`/admin/students/${s.id}`} className="flex items-center gap-2.5 text-primary hover:underline">
                      <Avatar name={s.fullName} className="size-8 text-[11px]" />
                      {s.fullName}
                    </Link>
                  </td>
                  <td className="px-3 py-2 text-xs">
                    <span className="font-mono tabular-nums">{s.telegramId}</span>
                    {s.tgUsername && (
                      <span className="ml-2 text-muted-foreground">@{s.tgUsername}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {s.botBlockedAt ? (
                      <span className="rounded-full bg-danger-soft px-2 py-0.5 text-destructive">Botni bloklagan</span>
                    ) : !s.botStartedAt ? (
                      <span className="rounded-full bg-warning-soft px-2 py-0.5 text-warning">Botni ochmagan</span>
                    ) : (
                      <span className="rounded-full bg-success-soft px-2 py-0.5 text-success">Faol</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">
                    {formatDate(s.createdAt)}
                  </td>
                  <td className="px-3 py-1.5">
                    {!readOnly && <StudentRowActions student={{ id: s.id, fullName: s.fullName }} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Taklif havolalari</h2>
        {!canInvite ? (
          <p className="text-sm text-muted-foreground">
            Havola yaratish uchun serverda TELEGRAM_BOT_USERNAME sozlanishi kerak.
          </p>
        ) : invites.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Faol havola yo&apos;q. Havolani bosgan o&apos;quvchi ro&apos;yxatingizga
            avtomatik qo&apos;shiladi.
          </p>
        ) : (
          <ul className="divide-y rounded-2xl ring-1 ring-foreground/10 bg-card text-sm">
            {invites.map((inv) => (
              <li key={inv.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                <span className="text-muted-foreground">
                  {formatDate(inv.expiresAt)} gacha · {inv.useCount}/{inv.maxUses} marta
                </span>
                {!readOnly && <InviteRowActions id={inv.id} url={inviteUrl(inv.token)!} />}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
