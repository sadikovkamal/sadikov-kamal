import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, ChevronDown } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import {
  getSubmissionForGrading,
  nextPendingId,
  parseQueueFilters,
  queueQuery,
  STATUS_LABEL,
} from "@/lib/courses/grading";
import { formatDue } from "@/lib/courses/due";
import { MarkdownPreview } from "@/components/markdown-preview";
import { ImageViewer } from "@/components/image-viewer";
import { Code, StatusChip, type Tone } from "@/components/grafit";
import { cn } from "@/lib/utils";
import { PageHeader } from "../../_components/page-header";
import { GradeForm } from "../submission-ui";

export const metadata: Metadata = { title: "Baholash — Admin" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATUS_TONE: Record<keyof typeof STATUS_LABEL, Tone> = {
  submitted: "warn",
  graded: "ok",
  returned: "info",
};

export default async function GradingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { ownerId, readOnly } = await getOwnerScope();
  const { id } = await params;
  // A non-UUID id would make Postgres throw (invalid uuid) instead of 404.
  if (!UUID_RE.test(id)) notFound();
  const sp = await searchParams;
  const f = parseQueueFilters((k) => (typeof sp[k] === "string" ? (sp[k] as string) : null));
  const [s, nextId] = await Promise.all([
    getSubmissionForGrading(ownerId, id),
    nextPendingId(ownerId, f, id),
  ]);
  if (!s) notFound();
  const query = queueQuery(f);
  const suffix = query ? `?${query}` : "";
  const queueHref = `/admin/submissions${suffix}`;
  const nextHref = nextId ? `/admin/submissions/${nextId}${suffix}` : null;

  return (
    <div className="flex flex-col gap-5 sm:gap-6">
      <PageHeader
        crumbs={[{ label: "Topshiriqlar", href: queueHref }, { label: s.studentName }]}
        title={s.studentName}
        subtitle={
          <>
            {s.courseTitle} · {s.pointTitle}
            {s.problemCode && (
              <>
                {" · "}
                <Code>{s.problemCode}</Code>
              </>
            )}
          </>
        }
        meta={
          <>
            <StatusChip tone={STATUS_TONE[s.status]}>
              {STATUS_LABEL[s.status]}
              {s.status === "graded" && <span className="mono">· {s.score} / {s.maxPoints ?? 0}</span>}
            </StatusChip>
            {s.late && <StatusChip tone="err">kechikkan</StatusChip>}
            <span className="mono text-[12px] text-ink3">
              {s.attemptNo}-urinish · yuborildi {formatDue(s.createdAt)}
              {s.dueAt && ` · muddat ${formatDue(s.dueAt)}`}
            </span>
          </>
        }
        actions={
          <>
            <Link href={queueHref} className="btn sm g max-sm:h-11">
              <ArrowLeft />
              Navbat
            </Link>
            {nextHref && (
              <Link href={nextHref} className="btn sm max-sm:h-11" aria-keyshortcuts="J">
                Keyingisi
                <ArrowRight />
              </Link>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_400px] xl:items-start xl:gap-6">
        {/* Student's work */}
        <section
          aria-labelledby="work-title"
          className="card overflow-hidden xl:col-start-1 xl:row-span-2 xl:row-start-1"
        >
          <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
            <h2 id="work-title" className="text-[15px] font-semibold text-ink">
              O&apos;quvchi yechimi{" "}
              <span className="chip mono ml-1 h-5 px-1.5 align-[1px] text-[11px]">{s.images.length} rasm</span>
            </h2>
            <span className="text-[12px] text-ink3">Rasmni bosing — kattalashtirish va burish</span>
          </div>
          <div className="dots flex min-h-[220px] flex-wrap items-start justify-center gap-3 bg-bg p-3 sm:min-h-[320px] sm:gap-4 sm:p-6">
            {s.images.length === 0 ? (
              <p className="self-center text-[13px] text-ink3">Rasm yo&apos;q.</p>
            ) : (
              s.images.map((imageId, i) => (
                <ImageViewer
                  key={imageId}
                  src={`/api/files/submissions/${imageId}`}
                  alt={`Yechim, ${i + 1}-rasm`}
                  thumbClass="h-64 w-auto max-w-full sm:h-[420px] bg-s1"
                />
              ))
            )}
          </div>
          {s.attempts.length > 1 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
              <p className="cap mr-1">Urinishlar</p>
              {s.attempts.map((a) => {
                const label = (
                  <>
                    <span className="mono">{a.attemptNo}</span>
                    <span>· {STATUS_LABEL[a.status].toLowerCase()}</span>
                    {a.status === "graded" && <span className="mono">{a.score}</span>}
                  </>
                );
                return a.id === s.id ? (
                  <span key={a.id} className="chip a" aria-current="true">
                    {label}
                  </span>
                ) : (
                  <Link
                    key={a.id}
                    href={`/admin/submissions/${a.id}${suffix}`}
                    className="chip o no-underline! hover:border-ink3 hover:text-ink max-sm:h-9"
                  >
                    {label}
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        {/* Problem + reference solutions */}
        <aside aria-label="Masala" className="flex min-w-0 flex-col gap-4 xl:col-start-2 xl:row-start-1">
          <section className="card flex flex-col gap-3 p-4 sm:p-5">
            <p className="cap">
              Masala sharti{s.problemCode && <span className="mono"> · {s.problemCode}</span>}
            </p>
            <MarkdownPreview source={s.problemBodyMd} className="text-[14px]" />
            {s.solutions.map((sol, i) => (
              <details key={i} className="group border-t border-line pt-3">
                <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1.5 text-[13px] font-medium text-acc-ink [&::-webkit-details-marker]:hidden">
                  Namuna yechim{s.solutions.length > 1 ? ` ${i + 1}` : ""}
                  <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
                </summary>
                <MarkdownPreview source={sol} className="mt-2 text-[14px]" />
              </details>
            ))}
          </section>
          {readOnly && (
            <section className="card flex flex-col gap-2 p-4">
              <p className="cap">Izoh</p>
              <p className={cn("text-[13.5px]", s.comment ? "text-ink" : "text-ink3")}>
                {s.comment || "Izoh yo'q."}
              </p>
            </section>
          )}
        </aside>

        {/* Score + comment: sticky bottom sheet on phones/tablets, side card on xl */}
        {!readOnly && (
          <div
            className={cn(
              "sticky bottom-[calc(56px+env(safe-area-inset-bottom))] z-20 -mx-4 border-t border-line bg-s1 px-4 py-3 shadow-[var(--g-pop)]",
              "sm:bottom-0 sm:-mx-6 sm:px-6 sm:pb-[calc(0.75rem+env(safe-area-inset-bottom))]",
              "lg:-mx-8 lg:px-8",
              "xl:static xl:col-start-2 xl:row-start-2 xl:mx-0 xl:rounded-[12px] xl:border xl:p-5 xl:shadow-none"
            )}
          >
            <GradeForm
              key={s.id}
              submissionId={s.id}
              maxPoints={s.maxPoints ?? 0}
              initial={{ score: s.score, comment: s.comment }}
              nextHref={nextHref}
            />
          </div>
        )}
      </div>
    </div>
  );
}
