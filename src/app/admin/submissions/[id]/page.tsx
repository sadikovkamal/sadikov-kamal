import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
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
import { GradeForm } from "../submission-ui";

export const metadata: Metadata = { title: "Baholash — Admin" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

  return (
    <div className="space-y-5">
      <header className="space-y-2">
        <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-xs text-muted-foreground">
          <Link href={`/admin/submissions${suffix}`} className="hover:text-foreground transition-colors">
            Topshiriqlar
          </Link>
          <ChevronRight className="size-3" aria-hidden />
          <span className="truncate text-foreground/80">{s.studentName}</span>
        </nav>
        <h1 className="font-display text-[34px] leading-[1.05] tracking-tight sm:text-[38px]">
          {s.studentName} · {s.pointTitle}
        </h1>
        <p className="text-sm text-muted-foreground">
          {s.courseTitle}
          {s.problemCode && ` · ${s.problemCode}`} · {s.attemptNo}-urinish · {formatDue(s.createdAt)}
          {s.dueAt && ` · muddat ${formatDue(s.dueAt)}`}
          {s.late && <span className="ml-1 text-destructive">· kechikkan</span>} · {STATUS_LABEL[s.status]}
          {s.status === "graded" && ` (${s.score} / ${s.maxPoints ?? 0})`}
        </p>
      </header>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section className="space-y-4">
          <h2 className="text-sm font-semibold">O&apos;quvchi yechimi ({s.images.length} ta rasm)</h2>
          <div className="flex flex-wrap gap-3">
            {s.images.map((imageId, i) => (
              <ImageViewer
                key={imageId}
                src={`/api/files/submissions/${imageId}`}
                alt={`Yechim, ${i + 1}-rasm`}
                thumbClass="h-48 w-auto max-w-full"
              />
            ))}
          </div>
          {s.attempts.length > 1 && (
            <p className="text-xs text-muted-foreground">
              Urinishlar:{" "}
              {s.attempts.map((a, i) => (
                <span key={a.id}>
                  {i > 0 && ", "}
                  {a.id === s.id ? (
                    <strong>{a.attemptNo}</strong>
                  ) : (
                    <Link href={`/admin/submissions/${a.id}${suffix}`} className="underline">
                      {a.attemptNo}
                    </Link>
                  )}{" "}
                  ({STATUS_LABEL[a.status].toLowerCase()}
                  {a.status === "graded" && ` ${a.score}`})
                </span>
              ))}
            </p>
          )}
          {readOnly ? (
            s.comment && <p className="text-sm">Izoh: {s.comment}</p>
          ) : (
            <GradeForm
              key={s.id}
              submissionId={s.id}
              maxPoints={s.maxPoints ?? 0}
              initial={{ score: s.score, comment: s.comment }}
              nextHref={nextId ? `/admin/submissions/${nextId}${suffix}` : null}
            />
          )}
        </section>

        <section className="space-y-4">
          <div className="rounded-2xl ring-1 ring-foreground/10 bg-card p-4 space-y-2">
            <h2 className="text-sm font-semibold">Masala sharti</h2>
            <MarkdownPreview source={s.problemBodyMd} />
          </div>
          {s.solutions.map((sol, i) => (
            <div key={i} className="rounded-2xl ring-1 ring-foreground/10 bg-card p-4 space-y-2">
              <h2 className="text-sm font-semibold">Yechim{s.solutions.length > 1 ? ` ${i + 1}` : ""}</h2>
              <MarkdownPreview source={sol} />
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
