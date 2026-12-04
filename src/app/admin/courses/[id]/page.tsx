import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getOwnerScope } from "@/lib/auth/scope";
import { getCourseTree, type CourseTree, type TreeStep } from "@/lib/courses/queries";
import { getR2PublicUrlOrEmpty } from "@/lib/storage/r2";
import { resolveImageRefs } from "@/lib/storage/image-ref";
import { parseYouTubeId } from "@/lib/courses/youtube";
import { VideoEmbed } from "@/components/video-embed";
import { MarkdownPreview } from "@/components/markdown-preview";
import { cn } from "@/lib/utils";
import { loadTestTaxonomy } from "../../tests/_taxonomy";
import { AddChildForm, ChildrenList, NodeHeader } from "../course-ui";
import {
  AppendRow,
  GradedStepBlock,
  PointDocument,
  PointDueProperty,
  PointTitle,
  SaveIndicator,
  StepBlock,
  TextStepBlock,
  VideoStepBlock,
} from "./point-document";
import {
  BankPickerButton,
  GradedStepForm,
  StepFooter,
  TextStepForm,
  VideoStepForm,
  type Taxonomy,
} from "./step-ui";

export const metadata: Metadata = { title: "Kurs tuzilmasi — Admin" };

const KIND_LABEL = { text: "Matn", problem: "Masala", test: "Test", video: "Video" } as const;

function stepLabel(s: TreeStep): string {
  if (s.kind === "problem") return `Masala ${s.problem?.code ?? ""}`;
  if (s.kind === "test") return `Test ${s.test?.code ?? ""}`;
  if (s.kind === "video") return "Video";
  const text = (s.bodyMd ?? "").replace(/[#*_`$]|!\[[^\]]*\]\([^)]*\)/g, "").trim();
  return `Matn${text ? `: ${text.slice(0, 50)}` : ""}`;
}

type Sel = { level: "chapter" | "stage" | "point" | "step"; id: string } | null;

/** Find the selected node and its ancestors in the tree. */
function locate(tree: CourseTree, sel: Sel) {
  if (!sel) return null;
  for (const chapter of tree.chapters) {
    if (sel.level === "chapter" && chapter.id === sel.id) return { chapter };
    for (const stage of chapter.stages) {
      if (sel.level === "stage" && stage.id === sel.id) return { chapter, stage };
      for (const point of stage.points) {
        if (sel.level === "point" && point.id === sel.id) return { chapter, stage, point };
        const index = point.steps.findIndex((s) => s.id === sel.id);
        if (sel.level === "step" && index >= 0) {
          return { chapter, stage, point, step: point.steps[index]!, index };
        }
      }
    }
  }
  return null;
}

export default async function CourseEditorPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ sel?: string }>;
}) {
  const { ownerId, readOnly } = await getOwnerScope();
  const { id } = await params;
  const tree = await getCourseTree(ownerId, id);
  if (!tree) notFound();

  const base = `/admin/courses/${id}`;
  const href = (level: string, nodeId: string) => `${base}?sel=${level}:${nodeId}`;
  const [level, nodeId] = ((await searchParams).sel ?? "").split(":");
  const sel: Sel =
    level === "chapter" || level === "stage" || level === "point" || level === "step"
      ? { level, id: nodeId ?? "" }
      : null;
  const found = locate(tree, sel);
  const needsTaxonomy = !readOnly && (sel?.level === "point" || sel?.level === "step");
  const taxonomy: Taxonomy = needsTaxonomy
    ? await loadTestTaxonomy(ownerId).then((t) => ({
        topics: t.topicsAvailable,
        ageCategories: t.ageCategoriesAvailable,
      }))
    : { topics: [], ageCategories: [] };

  const isSel = (l: string, i: string) => sel?.level === l && sel.id === i;
  const treeLink = (l: string, i: string, label: string, extra?: string) => (
    <Link
      href={href(l, i)}
      aria-current={isSel(l, i) ? "true" : undefined}
      className={cn(
        "block truncate rounded px-2 py-0.5 hover:bg-muted",
        isSel(l, i) && "bg-muted font-medium",
        extra
      )}
    >
      {label}
    </Link>
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)] gap-6">
      <aside className="rounded-2xl ring-1 ring-foreground/10 bg-card p-3 text-sm lg:sticky lg:top-6 lg:self-start lg:max-h-[80vh] lg:overflow-y-auto">
        <Link
          href={base}
          className={cn("block rounded px-2 py-1 font-medium hover:bg-muted", !sel && "bg-muted")}
        >
          Kurs tuzilmasi
        </Link>
        {tree.chapters.length === 0 && (
          <p className="px-2 py-2 text-xs text-muted-foreground">Hali bob yo&apos;q.</p>
        )}
        <ul className="mt-1 space-y-1">
          {tree.chapters.map((ch, ci) => (
            <li key={ch.id}>
              {treeLink("chapter", ch.id, `${ci + 1}. ${ch.title}`, "font-medium")}
              <ul className="ml-3 border-l pl-1">
                {ch.stages.map((st) => (
                  <li key={st.id}>
                    {treeLink("stage", st.id, st.title)}
                    <ul className="ml-3 border-l pl-1">
                      {st.points.map((p) => (
                        <li key={p.id}>
                          {treeLink("point", p.id, p.title, "text-muted-foreground")}
                          <ul className="ml-3 border-l pl-1 text-xs">
                            {p.steps.map((s) => (
                              <li key={s.id}>
                                {treeLink("step", s.id, stepLabel(s), s.hiddenAt ? "line-through text-muted-foreground" : undefined)}
                              </li>
                            ))}
                          </ul>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </aside>

      {/* Keyed by selection: the forms seed their state from props, so a
          sidebar jump must remount them or they keep the previous node. */}
      <section
        key={sel ? `${sel.level}:${sel.id}` : "course"}
        className={cn(
          "min-w-0 rounded-2xl ring-1 ring-foreground/10 bg-card shadow-sm",
          found && "point" in found && !("step" in found) && !readOnly ? "px-4 pt-3 pb-12 sm:px-8" : "p-5 space-y-4"
        )}
      >
        {readOnly ? (
          <p className="text-sm text-muted-foreground">
            Ko&apos;rish rejimi: kurs mazmunini &quot;O&apos;quvchi ko&apos;zi bilan&quot;
            bo&apos;limida ko&apos;ring.
          </p>
        ) : sel && !found ? (
          <p className="text-sm text-muted-foreground">Element topilmadi (o&apos;chirilgan bo&apos;lishi mumkin).</p>
        ) : !found ? (
          <>
            <h2 className="text-sm font-semibold">Boblar</h2>
            <ChildrenList
              parentLevel="course"
              parentId={id}
              empty="Hali bob yo'q. Birinchi bobni qo'shing."
              items={tree.chapters.map((ch) => ({ id: ch.id, label: ch.title, href: href("chapter", ch.id) }))}
            />
            <AddChildForm level="chapter" parentId={id} label="Yangi bob nomi" />
          </>
        ) : "step" in found ? (
          <StepPanel
            step={found.step!}
            index={found.index!}
            courseId={id}
            pointHref={href("point", found.point!.id)}
            pointId={found.point!.id}
            taxonomy={taxonomy}
          />
        ) : "point" in found ? (
          <PointPanel
            point={found.point!}
            trail={[
              { label: found.chapter.title, href: href("chapter", found.chapter.id) },
              { label: found.stage!.title, href: href("stage", found.stage!.id) },
            ]}
            courseId={id}
            taxonomy={taxonomy}
          />
        ) : "stage" in found ? (
          <>
            <p className="text-xs text-muted-foreground">Stage</p>
            <NodeHeader level="stage" id={found.stage!.id} title={found.stage!.title} backHref={href("chapter", found.chapter.id)} />
            <h2 className="text-sm font-semibold">Pointlar</h2>
            <ChildrenList
              parentLevel="stage"
              parentId={found.stage!.id}
              empty="Hali point yo'q."
              items={found.stage!.points.map((p) => ({ id: p.id, label: p.title, href: href("point", p.id) }))}
            />
            <AddChildForm level="point" parentId={found.stage!.id} label="Yangi point nomi" />
          </>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">Bob</p>
            <NodeHeader level="chapter" id={found.chapter.id} title={found.chapter.title} backHref={base} />
            <h2 className="text-sm font-semibold">Stagelar</h2>
            <ChildrenList
              parentLevel="chapter"
              parentId={found.chapter.id}
              empty="Hali stage yo'q."
              items={found.chapter.stages.map((st) => ({ id: st.id, label: st.title, href: href("stage", st.id) }))}
            />
            <AddChildForm level="stage" parentId={found.chapter.id} label="Yangi stage nomi" />
          </>
        )}
      </section>
    </div>
  );
}

function StepPanel({
  step,
  index,
  courseId,
  pointId,
  pointHref,
  taxonomy,
}: {
  step: TreeStep;
  index: number;
  courseId: string;
  pointId: string;
  pointHref: string;
  taxonomy: Taxonomy;
}) {
  const r2Base = getR2PublicUrlOrEmpty();
  const videoId = step.videoUrl ? parseYouTubeId(step.videoUrl) : null;
  const bank = step.kind === "problem" ? step.problem : step.kind === "test" ? step.test : null;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 text-sm">
        <Link href={pointHref} className="text-muted-foreground hover:text-foreground">
          ← Point
        </Link>
        <span className="font-semibold">
          {index + 1}-step · {KIND_LABEL[step.kind]}
        </span>
        {step.hiddenAt && <span className="text-xs text-warning">yashirilgan</span>}
      </div>

      {step.kind === "text" && (
        <>
          <TextStepForm
            stepId={step.id}
            bodyMd={step.bodyMd ?? ""}
            uploadPrefix={`courses/${courseId}`}
            r2PublicUrl={r2Base}
          />
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <BankPickerButton pointId={pointId} afterStepId={step.id} taxonomy={taxonomy} />
            Shu matndan keyin bankdan masala yoki test qo&apos;shish
          </div>
        </>
      )}

      {bank && (
        <>
          <p className="text-sm">
            Bankdagi{" "}
            <Link
              href={`/admin/${step.kind === "problem" ? "problems" : "tests"}/${bank.code}`}
              className="font-mono underline"
            >
              {bank.code}
            </Link>{" "}
            ga havola. Bankda tahrirlansa, kursda ham yangilanadi.
          </p>
          <div className="rounded-lg ring-1 ring-foreground/10 p-4">
            <MarkdownPreview source={resolveImageRefs(bank.bodyMd, r2Base)} className="text-sm" />
          </div>
          <GradedStepForm stepId={step.id} maxPoints={step.maxPoints ?? 0} dueAt={step.dueAt} />
        </>
      )}

      {step.kind === "video" && (
        <>
          {videoId && <VideoEmbed id={videoId} />}
          <VideoStepForm stepId={step.id} videoUrl={step.videoUrl ?? ""} />
        </>
      )}

      <StepFooter stepId={step.id} hidden={step.hiddenAt !== null} pointHref={pointHref} />
    </div>
  );
}

type TreePoint = CourseTree["chapters"][number]["stages"][number]["points"][number];

/** The point as one document: title, properties, then every step as a block. */
function PointPanel({
  point,
  trail,
  courseId,
  taxonomy,
}: {
  point: TreePoint;
  trail: { label: string; href: string }[];
  courseId: string;
  taxonomy: Taxonomy;
}) {
  const r2Base = getR2PublicUrlOrEmpty();
  const base = `/admin/courses/${courseId}`;
  const graded = point.steps.filter((s) => s.kind === "problem" || s.kind === "test");
  const dues = new Set(graded.map((s) => s.dueAt?.toISOString() ?? ""));
  const commonDue = graded.length > 0 && dues.size === 1 ? (graded[0]!.dueAt ?? null) : null;
  const count = (k: TreeStep["kind"]) => point.steps.filter((s) => s.kind === k).length;
  const totalPoints = graded.reduce((n, s) => n + (s.maxPoints ?? 0), 0);
  const chips = [
    { n: count("text"), label: "matn" },
    { n: count("video"), label: "video" },
    { n: count("problem"), label: "masala" },
    { n: count("test"), label: "test" },
  ].filter((c) => c.n > 0);

  return (
    <PointDocument
      pointId={point.id}
      stepIds={point.steps.map((s) => s.id)}
      taxonomy={taxonomy}
      uploadPrefix={`courses/${courseId}`}
      r2PublicUrl={r2Base}
      courseHref={base}
    >
      <div className="sticky top-14 z-30 -mx-4 mb-6 flex items-center gap-3 border-b bg-card/90 md:top-0 px-4 py-2.5 backdrop-blur sm:-mx-8 sm:px-8">
        <nav aria-label="Point joylashuvi" className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          {trail.map((t) => (
            <span key={t.href} className="flex min-w-0 items-center gap-1.5">
              <Link href={t.href} className="max-w-[160px] truncate hover:text-foreground">
                {t.label}
              </Link>
              <span aria-hidden>/</span>
            </span>
          ))}
          <span className="max-w-[200px] truncate text-foreground/80">{point.title}</span>
        </nav>
        <span className="ml-auto flex shrink-0 items-center gap-3">
          <SaveIndicator />
          <Link
            href={`${base}/preview`}
            className="hidden rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground sm:inline"
          >
            O&apos;quvchi ko&apos;zi bilan →
          </Link>
        </span>
      </div>

      <div className="mx-auto max-w-[780px]">
        <div className="pl-4 [@media(hover:hover)]:pl-12">
          <p className="mb-2 font-mono text-[10.5px] tracking-[0.14em] text-muted-foreground uppercase">Point</p>
          <PointTitle title={point.title} />
          <dl className="mt-5 grid grid-cols-[120px_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 border-b pb-5 text-sm">
            <dt className="text-muted-foreground">Steplar</dt>
            <dd className="flex flex-wrap gap-1.5">
              {chips.length === 0 ? (
                <span className="text-muted-foreground">—</span>
              ) : (
                chips.map((c) => (
                  <span key={c.label} className="rounded-full bg-muted px-2 py-0.5 text-xs">
                    {c.n} {c.label}
                  </span>
                ))
              )}
            </dd>
            {graded.length > 0 && (
              <>
                <dt className="text-muted-foreground">Jami ball</dt>
                <dd className="tabular-nums">{totalPoints}</dd>
                <dt className="text-muted-foreground">Muddat</dt>
                <dd>
                  <PointDueProperty current={commonDue} />
                  {dues.size > 1 && (
                    <p className="text-xs text-muted-foreground">
                      Steplarda turli muddatlar bor — bu yerda tanlansa, hammasiga qo&apos;llanadi.
                    </p>
                  )}
                </dd>
              </>
            )}
          </dl>
        </div>

        <div className="mt-6 space-y-5">
          {point.steps.map((s) => {
            const bank = s.kind === "problem" ? s.problem : s.kind === "test" ? s.test : null;
            const videoId = s.videoUrl ? parseYouTubeId(s.videoUrl) : null;
            return (
              <StepBlock key={s.id} stepId={s.id} kind={s.kind} hidden={s.hiddenAt !== null}>
                {s.kind === "text" ? (
                  <TextStepBlock stepId={s.id} bodyMd={s.bodyMd ?? ""} />
                ) : s.kind === "video" ? (
                  <VideoStepBlock stepId={s.id} videoUrl={s.videoUrl ?? ""}>
                    {videoId && <VideoEmbed id={videoId} />}
                  </VideoStepBlock>
                ) : bank ? (
                  <GradedStepBlock
                    stepId={s.id}
                    kind={s.kind === "problem" ? "problem" : "test"}
                    code={bank.code}
                    bankHref={`/admin/${s.kind === "problem" ? "problems" : "tests"}/${bank.code}`}
                    maxPoints={s.maxPoints ?? 0}
                    dueAt={s.dueAt}
                  >
                    <MarkdownPreview source={resolveImageRefs(bank.bodyMd, r2Base)} className="text-sm" />
                  </GradedStepBlock>
                ) : (
                  <p className="pl-12 text-sm text-muted-foreground">Bankdagi element topilmadi.</p>
                )}
              </StepBlock>
            );
          })}
          <AppendRow empty={point.steps.length === 0} />
        </div>
      </div>
    </PointDocument>
  );
}
