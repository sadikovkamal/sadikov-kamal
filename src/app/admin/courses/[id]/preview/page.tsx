import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getOwnerScope } from "@/lib/auth/scope";
import { getCourseTree, getOptionsFor } from "@/lib/courses/queries";
import { getR2PublicUrlOrEmpty } from "@/lib/storage/r2";
import { resolveImageRefs } from "@/lib/storage/image-ref";
import { parseYouTubeId } from "@/lib/courses/youtube";
import { formatDue } from "@/lib/courses/due";
import { MarkdownPreview } from "@/components/markdown-preview";
import { VideoEmbed } from "@/components/video-embed";
import { EmptyState, Notice } from "@/components/grafit";

export const metadata: Metadata = { title: "O'quvchi ko'zi bilan — Admin" };

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
const KIND_LABEL = { text: "Matn", problem: "Masala", test: "Test", video: "Video" } as const;

/**
 * 5.3.4: read-only view of what an enrolled student gets — hidden steps
 * left out, correct answers not shown. Answering happens in the Mini App.
 */
export default async function CoursePreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { ownerId } = await getOwnerScope();
  const tree = await getCourseTree(ownerId, (await params).id);
  if (!tree) notFound();
  const r2 = getR2PublicUrlOrEmpty();
  const md = (s: string) => resolveImageRefs(s, r2);

  const visible = tree.chapters.map((ch) => ({
    ...ch,
    stages: ch.stages.map((st) => ({
      ...st,
      points: st.points.map((p) => ({ ...p, steps: p.steps.filter((s) => !s.hiddenAt) })),
    })),
  }));
  const testIds = visible.flatMap((ch) =>
    ch.stages.flatMap((st) => st.points.flatMap((p) => p.steps.flatMap((s) => (s.test ? [s.test.id] : []))))
  );
  const options = await getOptionsFor(testIds);
  const { course } = tree;

  return (
    <article className="mx-auto flex w-full max-w-[760px] flex-col gap-8 sm:gap-10">
      <Notice tone="info" title="O'quvchi ko'zi bilan">
        Yashirilgan qadamlar va to&apos;g&apos;ri javoblar ko&apos;rsatilmaydi. Javoblar Mini App orqali yuboriladi.
      </Notice>

      <header className="flex flex-col gap-3">
        <p className="cap">Kurs</p>
        <h1 className="disp text-[28px] leading-[1.1] text-ink sm:text-[36px]">{course.title}</h1>
        {course.descriptionMd && (
          <MarkdownPreview source={course.descriptionMd} className="read max-w-[68ch]" />
        )}
        <div className="flex flex-wrap gap-1.5">
          <span className="chip">
            {course.sequentialUnlock ? "Ketma-ket ochiladi" : "Barcha bo'limlar ochiq"}
          </span>
          <span className="chip">
            {course.maxAttempts ? `Urinishlar: ${course.maxAttempts}` : "Urinishlar cheklanmagan"}
          </span>
        </div>
        {course.sequentialUnlock && (
          <p className="text-[12.5px] text-ink3">
            Keyingi qadam oldingilari bajarilgach ochiladi.
          </p>
        )}
      </header>

      {visible.length === 0 && (
        <div className="card">
          <EmptyState glyph="∅" title="Kursda hali mazmun yo'q">
            &quot;Tuzilma&quot; bo&apos;limida kichik kurs va qadamlar qo&apos;shing.
          </EmptyState>
        </div>
      )}

      {visible.map((ch, ci) => (
        <section key={ch.id} className="flex flex-col gap-6" aria-labelledby={`ch-${ch.id}`}>
          <div className="flex flex-col gap-1.5 border-b border-line pb-3">
            <p className="cap">
              <span className="text-acc-ink">{ROMAN[ci] ?? ci + 1}</span> · {ci + 1}-kichik kurs
              {ch.optional && " · qo'shimcha"}
            </p>
            <h2 id={`ch-${ch.id}`} className="disp text-[24px] leading-tight text-ink sm:text-[28px]">
              {ch.title}
            </h2>
            {ch.outcome && <p className="text-[14px] text-ink2">{ch.outcome}</p>}
          </div>
          {ch.stages.map((st, si) => (
            <div key={st.id} className="flex flex-col gap-4">
              <h3 className="flex items-baseline gap-2 text-[16px] font-semibold text-ink2">
                <span className="mono text-[13px] text-ink3">
                  {ci + 1}.{si + 1}
                </span>
                {st.title}
              </h3>
              {st.points.map((p) => (
                <div key={p.id} className="card flex flex-col gap-5 p-4 sm:p-6">
                  <h4 className="disp text-[20px] leading-tight text-ink">{p.title}</h4>
                  {p.steps.length === 0 && <p className="text-[13px] text-ink3">Qadam yo&apos;q.</p>}
                  {p.steps.map((s, i) => {
                    const videoId = s.videoUrl ? parseYouTubeId(s.videoUrl) : null;
                    const opts = s.test ? options.filter((o) => o.questionId === s.test!.id) : [];
                    return (
                      <div
                        key={s.id}
                        className="flex flex-col gap-3 border-t border-line pt-5 first:border-t-0 first:pt-0"
                      >
                        <p className="cap flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span>
                            {i + 1}-qadam · {KIND_LABEL[s.kind]}
                          </span>
                          {s.maxPoints !== null && <span className="text-acc-ink">{s.maxPoints} ball</span>}
                          {s.dueAt && <span>muddat: {formatDue(s.dueAt)}</span>}
                        </p>
                        {s.kind === "text" && <MarkdownPreview source={md(s.bodyMd ?? "")} className="read max-w-[68ch]" />}
                        {s.kind === "video" && videoId && <VideoEmbed id={videoId} />}
                        {s.problem && (
                          <>
                            <MarkdownPreview source={md(s.problem.bodyMd)} className="read max-w-[68ch]" />
                            <p className="rounded-[8px] border border-dashed border-line2 px-3 py-2.5 text-[12.5px] text-ink3">
                              O&apos;quvchi yechgach &ldquo;Yechdim&rdquo; deb belgilaydi, ustozi ko&apos;z bilan tekshiradi.
                            </p>
                          </>
                        )}
                        {s.test && (
                          <>
                            <MarkdownPreview source={md(s.test.bodyMd)} className="read max-w-[68ch]" />
                            {s.test.kind === "closed" ? (
                              <ul className="flex flex-col gap-2">
                                {opts.map((o, oi) => (
                                  <li
                                    key={o.id}
                                    className="flex min-h-11 items-center gap-3 rounded-[8px] border border-line2 bg-bg px-3 py-2 text-[14px]"
                                  >
                                    <input type="radio" disabled aria-label={`Variant ${oi + 1}`} className="size-4" />
                                    <span className="mono text-[12px] text-ink3">
                                      {String.fromCharCode(65 + oi)}
                                    </span>
                                    <MarkdownPreview source={o.bodyMd} className="min-w-0 flex-1 [&_p]:my-0" />
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <input
                                disabled
                                placeholder="Javob"
                                aria-label="Javob"
                                className="inp h-11 max-w-xs text-base md:text-sm"
                              />
                            )}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          ))}
        </section>
      ))}
    </article>
  );
}
