import type { Metadata } from "next";
import Link from "next/link";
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
        <StatusBadge status={c.status} />
      </div>
      <b className={cn("text-[15px] leading-snug font-semibold", archived ? "text-ink2" : "text-ink")}>
        {c.title}
      </b>
      <span className="mono mt-auto text-[12px] text-ink3">
        <span className="tnum">{c.stepCount}</span> step · <span className="tnum">{c.studentCount}</span>{" "}
        o&apos;quvchi · {c.priceUzs === null ? "sotuvda emas" : c.priceUzs === 0 ? "bepul" : formatPrice(c.priceUzs, "UZS")}
      </span>
    </Link>
  );
}

export default async function CoursesPage() {
  const { ownerId } = await getOwnerScope();
  const rows = await listCourses(ownerId);
  const active = rows.filter((c) => c.status !== "archived");
  const archived = rows.filter((c) => c.status === "archived");
  const grid = "grid grid-cols-1 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(280px,1fr))] sm:gap-3.5";

  return (
    <div className="flex flex-col gap-6 sm:gap-8">
      <PageHeader
        eyebrow="Kontent"
        title="Kurslar"
        subtitle="Bob → Stage → Point → Step tuzilmasidagi kurslar. Ular Telegram Mini App'da sotiladi va o'qiladi."
        actions={rows.length > 0 && <NewCourseButton />}
      />

      {rows.length === 0 ? (
        <div className="card">
          <EmptyState
            glyph="∅"
            title="Hali kurs yo'q"
            actions={<NewCourseButton />}
          >
            Birinchi kursni yarating: boblar, bosqichlar va qadamlar — matn, video, masala va testlar.
          </EmptyState>
        </div>
      ) : (
        <>
          <section aria-labelledby="courses-active" className="flex flex-col gap-3">
            <h2 id="courses-active" className="cap flex items-center gap-2">
              Faol <span className="chip h-[18px] px-1.5 text-[11px]">{active.length}</span>
            </h2>
            {active.length === 0 ? (
              <p className="subtle text-[13px]">Faol kurs yo&apos;q — hammasi arxivda.</p>
            ) : (
              <div className={grid}>
                {active.map((c, i) => (
                  <CourseCard key={c.id} c={c} i={i} />
                ))}
              </div>
            )}
          </section>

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
