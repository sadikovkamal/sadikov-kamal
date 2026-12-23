import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BarChart3 } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import { toDueInput } from "@/lib/courses/due";
import { getAdminExam } from "@/lib/exams/admin";
import { examLink } from "@/lib/sales/links";
import { CopyField } from "@/components/copy-button";
import { Panel } from "@/components/grafit";
import { PageHeader } from "../../_components/page-header";
import { loadTestTaxonomy } from "../../tests/_taxonomy";
import { ExamStatus } from "../exam-status";
import { StatusActions } from "./status-actions";
import { Questions } from "./questions";
import { SettingsPanel } from "./settings-panel";

export const metadata: Metadata = { title: "Olimpiada — Admin" };

/** Everything about one exam on one page: questions, points, time, rules. */
export default async function ExamPage({ params }: { params: Promise<{ id: string }> }) {
  const { ownerId } = await getOwnerScope();
  const { id } = await params;
  const [data, { topicsAvailable }] = await Promise.all([getAdminExam(ownerId, id), loadTestTaxonomy(ownerId)]);
  if (!data) notFound();
  const { exam: e, questions, people } = data;
  const link = examLink(e.id);
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={[{ label: "Olimpiada va testlar", href: "/admin/exams" }, { label: e.title }]}
        title={e.title}
        meta={
          <>
            <ExamStatus e={e} />
            <span className="chip">{e.kind === "olympiad" ? "Olimpiada" : "Test"}</span>
            {people > 0 && <span className="chip mono">{people} ishtirokchi</span>}
          </>
        }
        actions={
          <>
            {people > 0 && (
              <Link href={`/admin/exams/${e.id}/results`} className="btn h-11 max-sm:flex-1 sm:h-9">
                <BarChart3 aria-hidden />
                Natijalar
              </Link>
            )}
            <StatusActions id={e.id} status={e.status} started={people > 0} />
          </>
        }
      />
      <div className="grid grid-cols-1 items-start gap-4 sm:gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <Questions
          examId={e.id}
          initial={questions}
          frozen={people > 0}
          topics={topicsAvailable.map((t) => ({ code: t.code, name: t.name }))}
        />
        <div className="flex flex-col gap-4 sm:gap-6">
          <SettingsPanel
            // After "save" the server's values are the form's own: no remount needed.
            examId={e.id}
            frozen={people > 0}
            initial={{
              kind: e.kind,
              title: e.title,
              descriptionMd: e.descriptionMd ?? "",
              audience: e.audience,
              startsAt: toDueInput(e.startsAt),
              endsAt: toDueInput(e.endsAt),
              durationMin: String(e.durationMin ?? ""),
              maxAttempts: String(e.maxAttempts ?? ""),
              shuffle: e.shuffle,
              wrongPenalty: String(e.wrongPenalty),
              passPercent: String(e.passPercent ?? ""),
              review: e.review,
              showRanking: e.showRanking,
            }}
          />
          {link && e.status === "published" && (
            <Panel title="Ulashish" bodyClassName="flex flex-col gap-2 p-4">
              <CopyField value={link} label="Olimpiada havolasi" />
              <p className="subtle text-[12.5px]">Kanal yoki guruhga qo&apos;ying — to&apos;g&apos;ri shu sahifada ochiladi.</p>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
