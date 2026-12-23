import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, ListChecks, Trophy } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import { formatDue } from "@/lib/courses/due";
import { listAdminExams } from "@/lib/exams/admin";
import { formatDuration } from "@/lib/exams/rules";
import { EmptyState } from "@/components/grafit";
import { PageHeader } from "../_components/page-header";
import { CreateExamButtons } from "./create-buttons";
import { ExamStatus } from "./exam-status";

export const metadata: Metadata = { title: "Olimpiada va testlar — Admin" };

export default async function ExamsPage() {
  const { ownerId } = await getOwnerScope();
  const exams = await listAdminExams(ownerId);
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Mini App"
        title="Olimpiada va testlar"
        subtitle="Test bankidagi savollardan vaqt va ball bilan o'tkaziladi."
        actions={<CreateExamButtons />}
      />
      {exams.length === 0 ? (
        <div className="card rise d1">
          <EmptyState icon={<Trophy />} title="Hali hech narsa yo'q">
            Olimpiada belgilangan vaqtda hamma uchun birga o&apos;tadi, reyting bilan. Test — istalgan payt topshiriladigan
            mashq.
          </EmptyState>
        </div>
      ) : (
        <ul className="card rise d1 overflow-hidden">
          {exams.map((e) => (
            <li key={e.id} className="border-b border-line last:border-b-0">
              <Link href={`/admin/exams/${e.id}`} className="row-h flex min-h-[72px] items-center gap-3.5 px-4 py-3 text-ink no-underline!">
                <span
                  aria-hidden
                  className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-acc-soft text-acc-ink [&_svg]:size-[18px]"
                >
                  {e.kind === "olympiad" ? <Trophy /> : <ListChecks />}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-[14.5px] font-medium">{e.title}</span>
                    <ExamStatus e={e} />
                    {e.audience === "link" && <span className="chip o">Havola orqali</span>}
                  </span>
                  <span className="subtle tnum text-[12.5px]">
                    {[
                      `${e.questions} savol`,
                      e.durationMin && formatDuration(e.durationMin),
                      e.startsAt && formatDue(e.startsAt),
                      e.people > 0 && `${e.people} ishtirokchi`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-ink3" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
