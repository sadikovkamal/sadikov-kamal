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

export const metadata: Metadata = { title: "O'quvchi ko'zi bilan — Admin" };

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
    <article className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-2 rounded-2xl ring-1 ring-foreground/10 bg-card p-5">
        <h2 className="text-lg font-semibold">{course.title}</h2>
        {course.descriptionMd && <MarkdownPreview source={course.descriptionMd} className="text-sm" />}
        <p className="text-xs text-muted-foreground">
          {course.sequentialUnlock
            ? "Bo'limlar ketma-ket ochiladi: keyingi step oldingilari bajarilgach ochiladi."
            : "Barcha bo'limlar ochiq."}{" "}
          {course.maxAttempts ? `Urinishlar soni: ${course.maxAttempts}.` : "Urinishlar cheklanmagan."}
        </p>
      </div>

      {visible.length === 0 && <p className="text-sm text-muted-foreground">Kursda hali mazmun yo&apos;q.</p>}
      {visible.map((ch, ci) => (
        <section key={ch.id} className="space-y-4">
          <h2 className="text-xl font-semibold">
            {ci + 1}. {ch.title}
          </h2>
          {ch.stages.map((st) => (
            <div key={st.id} className="space-y-4">
              <h3 className="text-base font-semibold text-muted-foreground">{st.title}</h3>
              {st.points.map((p) => (
                <div key={p.id} className="space-y-3 rounded-2xl ring-1 ring-foreground/10 bg-card p-5">
                  <h4 className="font-medium">{p.title}</h4>
                  {p.steps.length === 0 && <p className="text-sm text-muted-foreground">Step yo&apos;q.</p>}
                  {p.steps.map((s, i) => {
                    const videoId = s.videoUrl ? parseYouTubeId(s.videoUrl) : null;
                    const opts = s.test ? options.filter((o) => o.questionId === s.test!.id) : [];
                    return (
                      <div key={s.id} className="space-y-2 border-t pt-3 first:border-t-0 first:pt-0">
                        <p className="text-xs text-muted-foreground">
                          {i + 1}-step
                          {s.maxPoints !== null && ` · ${s.maxPoints} ball`}
                          {s.dueAt && ` · muddat: ${formatDue(s.dueAt)}`}
                        </p>
                        {s.kind === "text" && <MarkdownPreview source={md(s.bodyMd ?? "")} />}
                        {s.kind === "video" && videoId && <VideoEmbed id={videoId} />}
                        {s.problem && (
                          <>
                            <MarkdownPreview source={md(s.problem.bodyMd)} />
                            <p className="text-xs text-muted-foreground">
                              O&apos;quvchi yechimni rasm qilib Mini App orqali yuboradi.
                            </p>
                          </>
                        )}
                        {s.test && (
                          <>
                            <MarkdownPreview source={md(s.test.bodyMd)} />
                            {s.test.kind === "closed" ? (
                              <ul className="space-y-1">
                                {opts.map((o) => (
                                  <li key={o.id} className="flex items-center gap-2 rounded-lg ring-1 ring-foreground/10 px-3 py-2 text-sm">
                                    <input type="radio" disabled aria-label="Variant" />
                                    <MarkdownPreview source={o.bodyMd} className="[&_p]:my-0" />
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <input
                                disabled
                                placeholder="Javob"
                                aria-label="Javob"
                                className="h-8 w-full max-w-xs rounded-lg border border-input bg-transparent px-2 text-sm"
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
