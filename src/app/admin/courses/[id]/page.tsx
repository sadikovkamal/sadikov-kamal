import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileText, ListChecks, PlayCircle, Sigma } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import { getCourseTree, type CourseTree, type TreeStep } from "@/lib/courses/queries";
import { getR2PublicUrlOrEmpty } from "@/lib/storage/r2";
import { resolveImageRefs } from "@/lib/storage/image-ref";
import { formatDue } from "@/lib/courses/due";
import { parseYouTubeId } from "@/lib/courses/youtube";
import { VideoEmbed } from "@/components/video-embed";
import { MarkdownPreview } from "@/components/markdown-preview";
import { Code, EmptyState, StatusChip } from "@/components/grafit";
import { cn } from "@/lib/utils";
import { loadTestTaxonomy } from "../../tests/_taxonomy";
import { AddChildForm, ChapterMetaForm, ChildrenList, NodeHeader } from "../course-ui";
import {
  AddStepButtons,
  BankPickerButton,
  GradedStepForm,
  PointDueForm,
  StepFooter,
  TextStepForm,
  VideoStepForm,
  type Taxonomy,
} from "./step-ui";

export const metadata: Metadata = { title: "Kurs tuzilmasi — Admin" };

const KIND_LABEL = { text: "Matn", problem: "Masala", test: "Test", video: "Video" } as const;
const KIND_ICON = { text: FileText, problem: Sigma, test: ListChecks, video: PlayCircle } as const;

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
const roman = (i: number) => ROMAN[i] ?? String(i + 1);

function stepLabel(s: TreeStep): string {
  if (s.kind === "problem") return `Masala ${s.problem?.code ?? ""}`;
  if (s.kind === "test") return `Test ${s.test?.code ?? ""}`;
  if (s.kind === "video") return "Video";
  const text = (s.bodyMd ?? "").replace(/[#*_`$]|!\[[^\]]*\]\([^)]*\)/g, "").trim();
  return `Matn${text ? `: ${text.slice(0, 50)}` : ""}`;
}

/** Small square kind marker (graded kinds in accent). */
function KindMark({ kind, className }: { kind: TreeStep["kind"]; className?: string }) {
  const Icon = KIND_ICON[kind];
  const graded = kind === "problem" || kind === "test";
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-5 shrink-0 items-center justify-center rounded-[5px] [&_svg]:size-3",
        graded ? "bg-acc-soft text-acc-ink" : "bg-s3 text-ink2",
        className
      )}
    >
      <Icon />
    </span>
  );
}

/** "+" beside an extra chapter in the outline. */
const OptionalMark = () => (
  <span className="chip h-[18px] shrink-0 px-1.5 text-[10.5px]" title="Qo'shimcha kichik kurs">
    qo&apos;sh.
  </span>
);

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

/** Pane eyebrow: level + where it sits in the course. */
function PaneHead({ level, path }: { level: string; path?: string[] }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <p className="cap">{level}</p>
      {path && path.length > 0 && (
        <p className="min-w-0 truncate text-[12.5px] text-ink3">{path.join(" › ")}</p>
      )}
    </div>
  );
}

function SectionTitle({ children, count }: { children: React.ReactNode; count?: number }) {
  return (
    <h2 className="flex items-center gap-2 text-[15px] font-semibold text-ink">
      {children}
      {count !== undefined && <span className="chip mono h-5 px-1.5 text-[11px]">{count}</span>}
    </h2>
  );
}

export default async function CourseEditorPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ sel?: string }>;
}) {
  const { ownerId } = await getOwnerScope();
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
  const needsTaxonomy = (sel?.level === "point" || sel?.level === "step");
  const taxonomy: Taxonomy = needsTaxonomy
    ? await loadTestTaxonomy(ownerId).then((t) => ({
        topics: t.topicsAvailable,
        ageCategories: t.ageCategoriesAvailable,
      }))
    : { topics: [], ageCategories: [] };

  const isSel = (l: string, i: string) => sel?.level === l && sel.id === i;
  const treeLink = (l: string, i: string, content: React.ReactNode, extra?: string) => (
    <Link
      href={href(l, i)}
      aria-current={isSel(l, i) ? "true" : undefined}
      className={cn(
        "flex min-h-11 min-w-0 items-center gap-2 rounded-[7px] px-2 text-ink2 no-underline! transition-colors hover:bg-s2 hover:text-ink lg:min-h-8",
        isSel(l, i) && "bg-s3 font-medium text-ink shadow-[inset_0_0_0_1px_var(--g-line2)] hover:bg-s3",
        extra
      )}
    >
      {content}
    </Link>
  );

  const stepCount = tree.chapters.reduce(
    (n, ch) => n + ch.stages.reduce((m, st) => m + st.points.reduce((k, p) => k + p.steps.length, 0), 0),
    0
  );

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-6">
      <aside
        aria-label="Kurs tuzilmasi"
        className={cn(
          "card flex flex-col gap-1 p-2 text-[13px] lg:sticky lg:top-8 lg:max-h-[calc(100dvh-4rem)] lg:self-start lg:overflow-y-auto",
          // Phones: with a node open, the editor comes first and the outline follows.
          found && "max-lg:order-2"
        )}
      >
        <div className="flex items-center justify-between px-2 pt-1.5 pb-1">
          <p className="cap">Tuzilma</p>
          <span className="mono text-[11px] text-ink3">
            {tree.chapters.length} kichik kurs · {stepCount} qadam
          </span>
        </div>
        <Link
          href={base}
          aria-current={!sel ? "true" : undefined}
          className={cn(
            "flex min-h-11 items-center rounded-[7px] px-2 font-medium text-ink2 no-underline! transition-colors hover:bg-s2 hover:text-ink lg:min-h-8",
            !sel && "bg-s3 text-ink shadow-[inset_0_0_0_1px_var(--g-line2)] hover:bg-s3"
          )}
        >
          Barcha kichik kurslar
        </Link>
        {tree.chapters.length === 0 && (
          <p className="px-2 py-3 text-[12.5px] text-ink3">Hali kichik kurs yo&apos;q.</p>
        )}
        <ul className="flex flex-col gap-0.5">
          {tree.chapters.map((ch, ci) => (
            <li key={ch.id}>
              {treeLink(
                "chapter",
                ch.id,
                <>
                  <span className="mono w-6 shrink-0 text-[12px] text-acc-ink">{roman(ci)}</span>
                  <span className="truncate">{ch.title}</span>
                  {ch.optional && <OptionalMark />}
                </>,
                "font-medium text-ink"
              )}
              <ul className="ml-[18px] flex flex-col gap-0.5 border-l border-line pl-1.5">
                {ch.stages.map((st, si) => (
                  <li key={st.id}>
                    {treeLink(
                      "stage",
                      st.id,
                      <>
                        <span className="mono shrink-0 text-[11.5px] text-ink3">
                          {ci + 1}.{si + 1}
                        </span>
                        <span className="truncate">{st.title}</span>
                      </>
                    )}
                    <ul className="ml-3 flex flex-col gap-0.5 border-l border-line pl-1.5">
                      {st.points.map((p) => (
                        <li key={p.id}>
                          {treeLink("point", p.id, <span className="truncate">{p.title}</span>)}
                          {p.steps.length > 0 && (
                            <ul className="ml-3 flex flex-col gap-0.5 border-l border-line pl-1.5 text-[12.5px]">
                              {p.steps.map((s) => (
                                <li key={s.id}>
                                  {treeLink(
                                    "step",
                                    s.id,
                                    <>
                                      <KindMark kind={s.kind} />
                                      <span className="truncate">{stepLabel(s)}</span>
                                    </>,
                                    s.hiddenAt ? "text-ink3 line-through" : undefined
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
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
        className="card rise flex min-w-0 flex-col gap-5 p-4 sm:p-6"
      >
        {sel && !found ? (
          <EmptyState
            glyph="∅"
            title="Element topilmadi"
            actions={
              <Link href={base} className="btn sm">
                Tuzilmaga qaytish
              </Link>
            }
          >
            U o&apos;chirilgan bo&apos;lishi mumkin.
          </EmptyState>
        ) : !found ? (
          <>
            <PaneHead level="Kurs" path={[tree.course.title]} />
            <SectionTitle count={tree.chapters.length}>Kichik kurslar</SectionTitle>
            <ChildrenList
              parentLevel="course"
              parentId={id}
              empty="Hali kichik kurs yo'q. Birinchisini qo'shing yoki kursni ZIP bilan import qiling."
              items={tree.chapters.map((ch, ci) => ({
                id: ch.id,
                label: (
                  <>
                    <span className="mono mr-2 text-[12px] text-acc-ink">{roman(ci)}</span>
                    {ch.title}
                    <span className="ml-2 text-[12px] text-ink3">
                      {ch.stages.length} mavzu{ch.optional && " · qo'shimcha"}
                    </span>
                  </>
                ),
                href: href("chapter", ch.id),
              }))}
            />
            <AddChildForm level="chapter" parentId={id} label="Yangi kichik kurs nomi" />
          </>
        ) : "step" in found ? (
          <StepPanel
            step={found.step!}
            index={found.index!}
            courseId={id}
            path={[found.chapter.title, found.stage!.title, found.point!.title]}
            pointHref={href("point", found.point!.id)}
            pointId={found.point!.id}
            taxonomy={taxonomy}
          />
        ) : "point" in found ? (
          <>
            <PaneHead level="Bo'lak" path={[found.chapter.title, found.stage!.title]} />
            <NodeHeader level="point" id={found.point!.id} title={found.point!.title} backHref={href("stage", found.stage!.id)} />
            <PointDueForm pointId={found.point!.id} />
            <div className="hr" />
            <SectionTitle count={found.point!.steps.length}>Qadamlar</SectionTitle>
            <ChildrenList
              parentLevel="point"
              parentId={found.point!.id}
              empty="Hali qadam yo'q."
              items={found.point!.steps.map((s) => ({
                id: s.id,
                href: href("step", s.id),
                muted: s.hiddenAt !== null,
                label: (
                  <span className="flex min-w-0 items-center gap-2">
                    <KindMark kind={s.kind} />
                    <span className="truncate">{stepLabel(s)}</span>
                    {s.maxPoints !== null && (s.kind === "problem" || s.kind === "test") && (
                      <span className="shrink-0 text-[12px] text-acc-ink">{s.maxPoints} ball</span>
                    )}
                    {s.dueAt && (
                      <span className="chip shrink-0 max-sm:hidden">muddat {formatDue(s.dueAt)}</span>
                    )}
                  </span>
                ),
                extra:
                  s.kind === "text" ? (
                    <BankPickerButton pointId={found.point!.id} afterStepId={s.id} taxonomy={taxonomy} />
                  ) : undefined,
              }))}
            />
            <AddStepButtons pointId={found.point!.id} taxonomy={taxonomy} />
          </>
        ) : "stage" in found ? (
          <>
            <PaneHead level="Mavzu" path={[found.chapter.title]} />
            <NodeHeader level="stage" id={found.stage!.id} title={found.stage!.title} backHref={href("chapter", found.chapter.id)} />
            <SectionTitle count={found.stage!.points.length}>Bo&apos;laklar</SectionTitle>
            <ChildrenList
              parentLevel="stage"
              parentId={found.stage!.id}
              empty="Hali bo'lak yo'q."
              items={found.stage!.points.map((p) => ({
                id: p.id,
                label: (
                  <>
                    {p.title}
                    <span className="ml-2 text-[12px] text-ink3">{p.steps.length} qadam</span>
                  </>
                ),
                href: href("point", p.id),
              }))}
            />
            <AddChildForm level="point" parentId={found.stage!.id} label="Yangi bo'lak nomi" />
          </>
        ) : (
          <>
            <PaneHead level="Kichik kurs" path={[tree.course.title]} />
            <NodeHeader level="chapter" id={found.chapter.id} title={found.chapter.title} backHref={base} />
            <ChapterMetaForm
              // Remount after a save elsewhere (import, another tab).
              key={`${found.chapter.outcome}|${found.chapter.optional}`}
              id={found.chapter.id}
              outcome={found.chapter.outcome ?? ""}
              optional={found.chapter.optional}
            />
            <div className="hr" />
            <SectionTitle count={found.chapter.stages.length}>Mavzular</SectionTitle>
            <ChildrenList
              parentLevel="chapter"
              parentId={found.chapter.id}
              empty="Hali mavzu yo'q."
              items={found.chapter.stages.map((st) => ({
                id: st.id,
                label: (
                  <>
                    {st.title}
                    <span className="ml-2 text-[12px] text-ink3">{st.points.length} bo&apos;lak</span>
                  </>
                ),
                href: href("stage", st.id),
              }))}
            />
            <AddChildForm level="stage" parentId={found.chapter.id} label="Yangi mavzu nomi" />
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
  path,
  pointId,
  pointHref,
  taxonomy,
}: {
  step: TreeStep;
  index: number;
  courseId: string;
  path: string[];
  pointId: string;
  pointHref: string;
  taxonomy: Taxonomy;
}) {
  const r2Base = getR2PublicUrlOrEmpty();
  const videoId = step.videoUrl ? parseYouTubeId(step.videoUrl) : null;
  const bank = step.kind === "problem" ? step.problem : step.kind === "test" ? step.test : null;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={pointHref} className="btn sm g -ml-2.5 max-sm:h-11">
            <ArrowLeft />
            Bo&apos;lak
          </Link>
          <p className="min-w-0 flex-1 truncate text-[12.5px] text-ink3">{path.join(" › ")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <KindMark kind={step.kind} className="size-7 rounded-[7px] [&_svg]:size-4" />
          <h2 className="disp text-[22px] leading-tight text-ink sm:text-[24px]">
            {index + 1}-qadam · {KIND_LABEL[step.kind]}
          </h2>
          {step.hiddenAt && <StatusChip tone="warn">yashirilgan</StatusChip>}
        </div>
      </div>

      {step.kind === "text" && (
        <>
          <TextStepForm
            stepId={step.id}
            bodyMd={step.bodyMd ?? ""}
            uploadPrefix={`courses/${courseId}`}
            r2PublicUrl={r2Base}
          />
          <div className="flex items-center gap-2 rounded-[10px] border border-dashed border-line2 px-2 py-1.5 text-[13px] text-ink2">
            <BankPickerButton pointId={pointId} afterStepId={step.id} taxonomy={taxonomy} />
            Shu matndan keyin bankdan masala yoki test qo&apos;shish
          </div>
        </>
      )}

      {bank && (
        <>
          <p className="text-[13.5px] text-ink2">
            Bankdagi{" "}
            <Code href={`/admin/${step.kind === "problem" ? "problems" : "tests"}/${bank.code}`}>{bank.code}</Code>{" "}
            ga havola. Bankda tahrirlansa, kursda ham yangilanadi.
          </p>
          <div className="rounded-[10px] border border-line bg-bg p-4 sm:p-5">
            <MarkdownPreview source={resolveImageRefs(bank.bodyMd, r2Base)} className="read max-w-[68ch]" />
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
