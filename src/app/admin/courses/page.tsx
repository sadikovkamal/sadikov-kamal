import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, FileArchive } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import { listCourses } from "@/lib/courses/queries";
import { cn } from "@/lib/utils";
import { formatPrice } from "@/lib/sales/price";
import { EmptyState } from "@/components/grafit";
import { PageHeader } from "../_components/page-header";
import { NewCourseButton, StatusBadge } from "./course-ui";

export const metadata: Metadata = {
  title: "Kurslar — Admin",
  description: "Kurslar ro'yxati.",
};

type Row = Awaited<ReturnType<typeof listCourses>>[number];

/** First letter of the title as the course's math glyph. */
function glyph(title: string) {
  return (title.trim()[0] ?? "K").toUpperCase();
}

function CourseCard({ c, i }: { c: Row; i: number }) {
  const archived = c.status === "archived";
  return (
    <Link
      href={`/admin/courses/${c.id}`}
      className={cn(
        "card lift rise flex min-h-[148px] flex-col gap-3 p-4 text-ink no-underline! sm:p-[18px]",
        i < 4 && `d${i + 1}`,
        archived && "opacity-70"
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <span
          aria-hidden
          className={cn(
            "math flex size-10 items-center justify-center rounded-[10px] text-[18px]",
            c.status === "published" ? "bg-acc-soft text-acc-ink" : "bg-s3 text-ink2"
          )}
        >
          {glyph(c.title)}
        </span>
        <span className="flex items-center gap-1.5">
          {c.externalId && <span className="chip mono h-5 px-1.5 text-[11px]">{c.externalId}</span>}
          <StatusBadge status={c.status} />
        </span>
      </div>
      <b className={cn("text-[15px] leading-snug font-semibold", archived ? "text-ink2" : "text-ink")}>
        {c.title}
      </b>
      <span className="mono mt-auto text-[12px] text-ink3">
        <span className="tnum">{c.stepCount}</span> qadam · <span className="tnum">{c.studentCount}</span>{" "}
        o&apos;quvchi · {c.priceUzs === null ? "sotuvda emas" : c.priceUzs === 0 ? "bepul" : formatPrice(c.priceUzs, "UZS")}
      </span>
    </Link>
  );
}

const ZipImportLink = () => (
  <Link href="/admin/courses/import" className="btn max-sm:h-11 max-sm:flex-1">
    <FileArchive aria-hidden />
    ZIP import
  </Link>
);

/** Consecutive rows of one program (listCourses sorts by program). */
function byProgram(rows: Row[]) {
  const groups: { program: Row["program"]; rows: Row[] }[] = [];
  for (const c of rows) {
    const last = groups.at(-1);
    if (last && last.program?.id === c.program?.id) last.rows.push(c);
    else groups.push({ program: c.program, rows: [c] });
  }
  return groups;
}

export default async function CoursesPage() {
  const { ownerId } = await getOwnerScope();
  const rows = await listCourses(ownerId);
  const active = rows.filter((c) => c.status !== "archived");
  const archived = rows.filter((c) => c.status === "archived");
  const groups = byProgram(active);
  const grid = "grid grid-cols-1 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(280px,1fr))] sm:gap-3.5";

  return (
    <div className="flex flex-col gap-6 sm:gap-8">
      <PageHeader
        eyebrow="Kontent"
        title="Kurslar"
        subtitle="Kurs ichida: kichik kurs → mavzu → bo'lak → qadam. Kurslar Telegram Mini App'da sotiladi va o'qiladi."
        actions={
          rows.length > 0 && (
            <>
              <ZipImportLink />
              <NewCourseButton />
            </>
          )
        }
      />

      {rows.length === 0 ? (
        <div className="card">
          <EmptyState
            glyph="∅"
            title="Hali kurs yo'q"
            actions={
              <>
                <ZipImportLink />
                <NewCourseButton />
              </>
            }
          >
            Kurslarni ZIP bilan import qiling yoki birinchisini qo&apos;lda yarating.
          </EmptyState>
        </div>
      ) : (
        <>
          {active.length === 0 && <p className="subtle text-[13px]">Faol kurs yo&apos;q — hammasi arxivda.</p>}
          {groups.map(({ program, rows: list }) => (
            // <details>: ten programs of fourteen courses fold without JS.
            <details key={program?.id ?? "none"} open className="group flex flex-col">
              <summary className="mb-3 flex min-h-11 cursor-pointer items-center gap-2 [&::-webkit-details-marker]:hidden">
                <ChevronRight
                  className="size-4 shrink-0 text-ink3 transition-transform group-open:rotate-90"
                  aria-hidden
                />
                <h2 className="min-w-0 text-[15px] font-semibold text-ink">
                  {program ? program.title : groups.length > 1 ? "Katta kursga kirmaganlar" : "Faol"}
                </h2>
                {program?.grade && <span className="text-[12.5px] text-ink3">{program.grade}</span>}
                <span className="chip h-[18px] shrink-0 px-1.5 text-[11px]">{list.length}</span>
              </summary>
              <div className={grid}>
                {list.map((c, i) => (
                  <CourseCard key={c.id} c={c} i={i} />
                ))}
              </div>
            </details>
          ))}

          {archived.length > 0 && (
            <section aria-labelledby="courses-archived" className="flex flex-col gap-3">
              <h2 id="courses-archived" className="cap flex items-center gap-2">
                Arxiv <span className="chip h-[18px] px-1.5 text-[11px]">{archived.length}</span>
              </h2>
              <div className={grid}>
                {archived.map((c, i) => (
                  <CourseCard key={c.id} c={c} i={i} />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
