import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Check } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import {
  countQueue,
  listQueue,
  parseQueueFilters,
  parseQueuePage,
  QUEUE_PAGE_SIZE,
  queueFilterOptions,
  queueQuery,
  STATUS_LABEL,
} from "@/lib/courses/grading";
import { formatDue } from "@/lib/courses/due";
import { getNotifyDigest } from "@/lib/courses/notifications";
import { listStudents } from "@/lib/students/queries";
import { Code, EmptyState, StatusChip, type Tone } from "@/components/grafit";
import { PageHeader } from "../_components/page-header";
import { DigestToggle } from "./submission-ui";

export const metadata: Metadata = { title: "Topshiriqlar — Admin" };

const select = "inp h-11 w-full text-base sm:h-[30px] sm:w-auto sm:max-w-[220px] sm:text-[12.5px]";

type Row = Awaited<ReturnType<typeof listQueue>>[number];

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

/** Status = dot + word; late waiting ones are flagged red. */
function RowStatus({ r }: { r: Row }) {
  if (r.status === "graded") {
    const tone: Tone =
      r.maxPoints && r.score !== null ? (r.score / r.maxPoints >= 0.8 ? "ok" : r.score / r.maxPoints < 0.5 ? "err" : "neutral") : "ok";
    return (
      <StatusChip tone={tone} className="mono" dot={false}>
        {r.score} / {r.maxPoints ?? 0}
      </StatusChip>
    );
  }
  if (r.status === "returned") return <StatusChip tone="info">{STATUS_LABEL.returned.toLowerCase()}</StatusChip>;
  return r.late ? <StatusChip tone="err">kechikkan</StatusChip> : <StatusChip tone="warn">kutmoqda</StatusChip>;
}

export default async function SubmissionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { ownerId, readOnly } = await getOwnerScope();
  const sp = await searchParams;
  const f = parseQueueFilters((k) => (typeof sp[k] === "string" ? (sp[k] as string) : null));
  const page = parseQueuePage(typeof sp.page === "string" ? sp.page : null);
  const [rows, total, options, group, digest] = await Promise.all([
    listQueue(ownerId, f, QUEUE_PAGE_SIZE, (page - 1) * QUEUE_PAGE_SIZE),
    countQueue(ownerId, f),
    queueFilterOptions(ownerId, f.courseId),
    listStudents(ownerId),
    readOnly ? false : getNotifyDigest(ownerId),
  ]);
  const query = queueQuery(f);
  const pageHref = (n: number) => {
    const p = new URLSearchParams(query);
    if (n > 1) p.set("page", String(n));
    const s = p.toString();
    return `/admin/submissions${s ? `?${s}` : ""}`;
  };
  // Past the last page (rows graded or filters narrowed meanwhile).
  if (page > 1 && rows.length === 0 && total > 0) {
    redirect(pageHref(Math.ceil(total / QUEUE_PAGE_SIZE)));
  }
  const open = (id: string) => `/admin/submissions/${id}${query ? `?${query}` : ""}`;
  const tabHref = (status: "pending" | "all") => {
    const q = queueQuery({ ...f, status });
    return `/admin/submissions${q ? `?${q}` : ""}`;
  };
  const filtered = !!(f.courseId || f.stepId || f.studentId);
  const clearHref = f.status === "all" ? "/admin/submissions?status=all" : "/admin/submissions";
  const firstPending = rows.find((r) => r.status === "submitted");

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Kurslar"
        title="Topshiriqlar"
        subtitle="O'quvchilar yuborgan masala yechimlari. Baholanmaganlar birinchi, eng eskisi tepada."
        actions={
          <>
            {!readOnly && <DigestToggle on={digest} />}
            {!readOnly && firstPending && (
              <Link href={open(firstPending.id)} className="btn p max-sm:h-11 max-sm:w-full">
                Baholashni boshlash
              </Link>
            )}
          </>
        }
      />

      <div className="flex flex-col gap-3 border-b border-line pb-3 md:flex-row md:flex-wrap md:items-center">
        <nav aria-label="Holat" className="seg self-start">
          <Link href={tabHref("pending")} aria-current={f.status === "pending" ? "page" : undefined} className="max-sm:h-10!">
            Baholanmaganlar
            {f.status === "pending" && total > 0 && (
              <span className="chip w h-[18px] px-1.5 text-[11px]">{total}</span>
            )}
          </Link>
          <Link href={tabHref("all")} aria-current={f.status === "all" ? "page" : undefined} className="max-sm:h-10!">
            Hammasi
          </Link>
        </nav>

        <form
          aria-label="Filtrlar"
          className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 sm:flex sm:flex-wrap sm:items-center md:ml-auto"
        >
          {f.status === "all" && <input type="hidden" name="status" value="all" />}
          <select name="course" defaultValue={f.courseId ?? ""} className={select} aria-label="Kurs">
            <option value="">Barcha kurslar</option>
            {options.courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          {f.courseId && (
            <select name="step" defaultValue={f.stepId ?? ""} className={select} aria-label="Qadam">
              <option value="">Barcha masalalar</option>
              {options.steps.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          )}
          <select name="student" defaultValue={f.studentId ?? ""} className={select} aria-label="O'quvchi">
            <option value="">Barcha o&apos;quvchilar</option>
            {group.map((s) => (
              <option key={s.id} value={s.id}>
                {s.fullName}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <button type="submit" className="btn sm max-sm:h-11 max-sm:flex-1">
              Filtrlash
            </button>
            {filtered && (
              <Link href={clearHref} className="btn sm g max-sm:h-11">
                Tozalash
              </Link>
            )}
          </div>
        </form>
      </div>

      {rows.length === 0 ? (
        <div className="card">
          {f.status === "pending" && !filtered ? (
            <EmptyState
              icon={<Check className="text-ok" />}
              title="Hammasi baholangan"
            >
              Yangi yechim kelganda Telegram orqali xabar olasiz.
            </EmptyState>
          ) : (
            <EmptyState
              glyph="∅"
              title={filtered ? "Filtr bo'yicha yechim yo'q" : "Yechim topilmadi"}
              actions={
                filtered && (
                  <Link href={clearHref} className="btn sm max-sm:h-11">
                    Filtrlarni tozalash
                  </Link>
                )
              }
            >
              {f.status === "pending" ? "Baholanmagan yechim yo'q." : "Hali hech kim yechim yubormagan."}
            </EmptyState>
          )}
        </div>
      ) : (
        <>
          {/* ≥ 640px: table */}
          <div className="card overflow-x-auto max-sm:hidden">
            <table className="tbl min-w-[720px]">
              <thead>
                <tr>
                  <th scope="col">O&apos;quvchi</th>
                  <th scope="col">Kurs · masala</th>
                  <th scope="col">Yuborilgan</th>
                  <th scope="col">Holat</th>
                  <th scope="col">
                    <span className="sr-only">Amal</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className={r.status === "graded" ? "opacity-80" : undefined}>
                    <td>
                      <span className="flex items-center gap-2.5">
                        <span className="av" aria-hidden>
                          {initials(r.studentName)}
                        </span>
                        <Link href={open(r.id)} className="font-medium text-ink no-underline! hover:text-acc-ink">
                          {r.studentName}
                        </Link>
                      </span>
                    </td>
                    <td>
                      <span className="text-ink">
                        {r.courseTitle} · {r.pointTitle}
                      </span>
                      {r.problemCode && (
                        <>
                          {" · "}
                          <Code>{r.problemCode}</Code>
                        </>
                      )}
                      <span className="block text-[12px] text-ink3">{r.attemptNo}-urinish</span>
                    </td>
                    <td className="mono text-[12px] whitespace-nowrap text-ink2">{formatDue(r.createdAt)}</td>
                    <td className="whitespace-nowrap">
                      <span className="flex items-center gap-1.5">
                        <RowStatus r={r} />
                        {r.late && r.status !== "submitted" && (
                          <span className="dot text-err" role="img" aria-label="kechikkan" title="Kechikkan" />
                        )}
                      </span>
                    </td>
                    <td className="text-right">
                      <Link href={open(r.id)} className={r.status === "submitted" ? "btn sm" : "btn sm g"}>
                        {r.status === "submitted" ? "Baholash" : "Ko'rish"}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* ≤ 640px: cards */}
          <ul className="flex flex-col gap-2.5 sm:hidden">
            {rows.map((r) => (
              <li key={r.id} className="card flex flex-col gap-2.5 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="av" aria-hidden>
                      {initials(r.studentName)}
                    </span>
                    <b className="truncate text-[14px] font-semibold text-ink">{r.studentName}</b>
                  </span>
                  <RowStatus r={r} />
                </div>
                <p className="text-[12.5px] text-ink3">
                  {r.courseTitle} · {r.pointTitle}
                  {r.problemCode && (
                    <>
                      {" · "}
                      <Code className="text-[12px]">{r.problemCode}</Code>
                    </>
                  )}
                  <span className="mono block">
                    {formatDue(r.createdAt)} · {r.attemptNo}-urinish
                    {r.late && r.status !== "submitted" && <span className="text-err"> · kechikkan</span>}
                  </span>
                </p>
                <Link href={open(r.id)} className={r.status === "submitted" ? "btn h-11" : "btn g h-11"}>
                  {r.status === "submitted" ? "Baholash" : "Ko'rish"}
                </Link>
              </li>
            ))}
          </ul>

          {total > QUEUE_PAGE_SIZE && (
            <nav
              aria-label="Sahifalar"
              className="flex items-center justify-between gap-3 text-[12.5px] text-ink3"
            >
              <span className="mono">
                {(page - 1) * QUEUE_PAGE_SIZE + 1}–{Math.min(page * QUEUE_PAGE_SIZE, total)} / {total}
              </span>
              <span className="flex gap-2">
                {page > 1 ? (
                  <Link href={pageHref(page - 1)} className="btn sm max-sm:h-11">
                    Oldingi
                  </Link>
                ) : (
                  <span className="btn sm max-sm:h-11 opacity-50" aria-disabled>
                    Oldingi
                  </span>
                )}
                {page * QUEUE_PAGE_SIZE < total ? (
                  <Link href={pageHref(page + 1)} className="btn sm max-sm:h-11">
                    Keyingi
                  </Link>
                ) : (
                  <span className="btn sm max-sm:h-11 opacity-50" aria-disabled>
                    Keyingi
                  </span>
                )}
              </span>
            </nav>
          )}
        </>
      )}
    </div>
  );
}
