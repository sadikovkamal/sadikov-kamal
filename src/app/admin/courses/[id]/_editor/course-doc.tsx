"use client";

/**
 * The whole course as one page to write on: kichik kurslar, mavzular and
 * bo'laklar are its headings, steps are the blocks between them. Nothing
 * opens in a window of its own and nothing needs a "save" button.
 */

import { memo, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, CircleAlert, CloudCheck, ListTree, Plus, Star } from "lucide-react";
import { useConfirm } from "@/components/confirm-dialog";
import { MenuRow } from "@/components/rich-editor/slash-menu";
import { toast } from "@/components/toast";
import { stepCount, type CourseDocData, type DocChapter, type DocLevel, type DocPoint, type DocStage } from "@/lib/courses/doc";
import { fromDueInput } from "@/lib/courses/due";
import { cn } from "@/lib/utils";
import { saveDocAction } from "./actions";
import { AddButton, EnvContext, Gutter, Handle, Title, useEnv, type Taxonomy } from "./controls";
import { DragArea } from "./drag";
import { InsertPanel } from "./panels";
import { loadEditor, MoveRows, StepBlock } from "./step-block";
import { DocStore, focusTitle, leave, StoreContext, useDoc, useStore } from "./store";

export function CourseDoc({ course, r2Base, taxonomy }: { course: CourseDocData; r2Base: string; taxonomy: Taxonomy }) {
  const router = useRouter();
  const { confirm, confirmDialog } = useConfirm();
  const [store] = useState(() => DocStore.for(course, saveDocAction));
  const env = { courseId: course.id, r2Base, taxonomy, confirm };

  useEffect(() => {
    store.mounted(
      () => router.refresh(),
      (m) => toast(m, "error")
    );
    // The first click on a text shouldn't wait for the editor's code.
    const warm = setTimeout(() => void loadEditor(), 500);
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (!store.dirty) return;
      void store.flush();
      e.preventDefault();
    };
    const online = () => void store.flush();
    window.addEventListener("beforeunload", beforeUnload);
    window.addEventListener("online", online);
    return () => {
      clearTimeout(warm);
      window.removeEventListener("beforeunload", beforeUnload);
      window.removeEventListener("online", online);
      store.edit(null);
      store.setPanel(null);
      void store.flush();
    };
  }, [store, router]);
  useEffect(() => store.received(course), [store, course]);

  return (
    <StoreContext value={store}>
      <EnvContext value={env}>
        <div className="flex gap-10">
          <Outline />
          <div className="min-w-0 flex-1">
            <SaveStatus />
            <DragArea className="relative mx-auto w-full max-w-[720px] pb-[30vh]">
              <Chapters />
            </DragArea>
          </div>
        </div>
        {confirmDialog}
      </EnvContext>
    </StoreContext>
  );
}

function SaveStatus() {
  const store = useStore();
  const save = useDoc((s) => s.save);
  const [outline, setOutline] = useState(false);
  const bad = typeof save === "object";
  return (
    <div className="sticky top-14 z-30 mx-auto mb-4 flex max-w-[720px] items-center justify-between gap-2 bg-bg/85 py-1.5 backdrop-blur-sm lg:top-0">
      <button
        type="button"
        className="btn g sm max-md:h-10! lg:invisible"
        aria-expanded={outline}
        onClick={() => setOutline(!outline)}
      >
        <ListTree aria-hidden />
        Mundarija
      </button>
      <p role="status" className={cn("flex min-w-0 items-center gap-1.5 text-[12.5px]", bad || save === "retrying" ? "text-err" : "text-ink3")}>
        {save === "saved" && <CloudCheck className="size-4" aria-hidden />}
        {save === "saving" && <span className="spin size-3.5!" aria-hidden />}
        {(bad || save === "retrying") && <CircleAlert className="size-4 shrink-0" aria-hidden />}
        <span className="truncate">
          {bad ? `Saqlanmadi: ${save.error}` : { saved: "Saqlandi", saving: "Saqlanmoqda…", retrying: "Aloqa yo'q — o'zgarishlar kutmoqda" }[save]}
        </span>
        {save === "retrying" && (
          <button type="button" className="btn sm" onClick={() => void store.flush()}>
            Qayta urinish
          </button>
        )}
      </p>
      {outline && (
        <div className="pane popin absolute inset-x-0 top-full max-h-[60vh] overflow-y-auto p-2 lg:hidden">
          <OutlineList onGo={() => setOutline(false)} />
        </div>
      )}
    </div>
  );
}

function Outline() {
  return (
    <nav aria-label="Mundarija" className="sticky top-6 hidden max-h-[calc(100dvh-3rem)] w-[220px] shrink-0 self-start overflow-y-auto lg:block">
      <OutlineList />
    </nav>
  );
}

function OutlineList({ onGo }: { onGo?: () => void }) {
  const store = useStore();
  const chapters = useDoc((s) => s.doc.chapters);
  const open = useDoc((s) => s.open);
  const go = (chapterId: string, id: string) => {
    store.setOpen([chapterId], true);
    onGo?.();
    requestAnimationFrame(() =>
      requestAnimationFrame(() => document.getElementById(`t-${id}`)?.scrollIntoView({ block: "start", behavior: "smooth" }))
    );
  };
  const ids = chapters.map((c) => c.id);
  const allOpen = ids.every((id) => open.has(id));
  const row = "block w-full truncate rounded-[6px] px-2 py-1 text-left hover:bg-s2 hover:text-ink max-lg:py-2.5";
  return (
    <>
      {chapters.length > 1 && (
        <button type="button" className={cn(row, "mb-1 text-[12px] text-ink3")} onClick={() => store.setOpen(ids, !allOpen)}>
          {allOpen ? "Hammasini yig'ish" : "Hammasini ochish"}
        </button>
      )}
      <ol className="flex flex-col gap-1.5">
        {chapters.map((c, i) => (
          <li key={c.id}>
            <button type="button" className={cn(row, "text-[13px] font-medium text-ink")} onClick={() => go(c.id, c.id)}>
              <span className="mono mr-1.5 text-[11.5px] font-normal text-ink3">{i + 1}</span>
              {c.title || "Nomsiz"}
            </button>
            {c.stages.map((s) => (
              <button key={s.id} type="button" className={cn(row, "pl-6! text-[12.5px] text-ink3")} onClick={() => go(c.id, s.id)}>
                {s.title || "Nomsiz"}
              </button>
            ))}
          </li>
        ))}
      </ol>
    </>
  );
}

const TEXT_DELAY = 800;

/** Everything a heading of any level can do. */
function useHeading(level: Exclude<DocLevel, "step">, id: string, title: string, isEmpty: boolean, inside: string) {
  const store = useStore();
  const { confirm } = useEnv();
  return {
    rename: (value: string) => store.apply({ type: "rename", level, id, title: value }, TEXT_DELAY),
    emptyBackspace: () => {
      if (!isEmpty) return;
      leave(store, id, -1);
      store.remove(level, id);
    },
    remove: async () => {
      const ok =
        isEmpty ||
        (await confirm({
          title: `«${title || "Nomsiz"}» o'chirilsinmi?`,
          description: `Ichidagi ${inside} ham o'chiriladi. Bankdagi masala va testlar joyida qoladi.`,
        }));
      if (ok) store.remove(level, id);
    },
  };
}

function Chapters() {
  const store = useStore();
  const doc = useDoc((s) => s.doc);
  const add = () => focusTitle(store.addNode("chapter", doc.id, null));
  if (doc.chapters.length === 0) {
    return (
      <div className="flex flex-col items-start gap-3 pt-4">
        <button
          type="button"
          onClick={add}
          className="disp w-full rounded-[10px] text-left text-[28px] leading-tight text-ink3 opacity-70 hover:opacity-100"
        >
          Birinchi kichik kurs nomini yozing…
        </button>
        <p className="max-w-[56ch] text-[14px] leading-relaxed text-ink3">
          Nomini yozib <kbd className="kbd">Enter</kbd> bosing va davom eting: kichik kurs → mavzu → bo&apos;lak → matn.
          Matnda <kbd className="kbd">/</kbd> video, masala va testlarni qo&apos;shadi. Hammasi o&apos;zi saqlanadi.
        </p>
      </div>
    );
  }
  return (
    <>
      <div data-list="chapter" data-parent={doc.id} className="flex flex-col">
        {doc.chapters.map((c, i) => (
          <ChapterBlock key={c.id} chapter={c} number={i + 1} />
        ))}
      </div>
      <AddRow onClick={add} className="mt-6">
        Kichik kurs
      </AddRow>
    </>
  );
}

function AddRow({ onClick, className, children }: { onClick: () => void; className?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "-ml-1.5 flex h-8 items-center gap-1.5 self-start rounded-[7px] pr-2.5 pl-1.5 text-[13px] text-ink3 hover:bg-s2 hover:text-ink max-md:h-11",
        className
      )}
    >
      <Plus className="size-4" aria-hidden />
      {children}
    </button>
  );
}

const ChapterBlock = memo(function ChapterBlock({ chapter, number }: { chapter: DocChapter; number: number }) {
  const store = useStore();
  const { id, title, stages, outcome, optional } = chapter;
  const open = useDoc((s) => s.open.has(id));
  const [writeOutcome, setWriteOutcome] = useState(false);
  const steps = stepCount(stages.flatMap((s) => s.points));
  const { rename, emptyBackspace, remove } = useHeading("chapter", id, title, stages.length === 0, "mavzu va qadamlar");
  const meta = (patch: Partial<Pick<DocChapter, "outcome" | "optional">>, delay = 0) =>
    store.apply({ type: "chapter", id, outcome, optional, ...patch }, delay);
  const addStage = () => focusTitle(store.addNode("stage", id, null));

  return (
    <section data-node={id} data-level="chapter" aria-label={title || "Nomsiz kichik kurs"} className="border-b border-line py-7 first:pt-1">
      <div className="group/row relative max-md:pr-8">
        <Gutter className="top-6">
          <Handle level="chapter" id={id} name={`Kichik kurs ${title}`}>
            {(close) => (
              <>
                {!writeOutcome && outcome === null && (
                  <MenuRow
                    item={{ id: "outcome", label: "Natijasini yozish", icon: Plus, words: "" }}
                    onClick={() => {
                      close();
                      setWriteOutcome(true);
                      store.setOpen([id], true);
                      focusTitle(`outcome-${id}`);
                    }}
                  />
                )}
                <MenuRow
                  item={{ id: "optional", label: optional ? "Majburiy qilish" : "Qo'shimcha qilish", icon: Star, words: "" }}
                  title="Qo'shimcha kichik kurs foizga kirmaydi va keyingilarini to'smaydi"
                  onClick={() => {
                    close();
                    meta({ optional: !optional });
                  }}
                />
                <MoveRows level="chapter" id={id} close={close} onDelete={remove} />
              </>
            )}
          </Handle>
        </Gutter>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => store.setOpen([id], !open)}
          className="-ml-1 flex items-center gap-1 rounded-[5px] py-1 pr-2 text-[12.5px] text-ink3 hover:text-ink"
        >
          <ChevronRight className={cn("size-4 transition-transform", open && "rotate-90")} aria-hidden />
          {number}-kichik kurs
          {!open && (
            <span className="tnum">
              · {stages.length} mavzu, {steps} qadam
            </span>
          )}
          {optional && <span className="chip ml-1 h-[18px] px-1.5 text-[11px]">qo&apos;shimcha</span>}
        </button>
        <Title
          id={id}
          value={title}
          label="Kichik kurs nomi"
          placeholder="Kichik kurs nomi"
          onChange={rename}
          onEnter={() => {
            store.setOpen([id], true);
            focusTitle(stages[0]?.id ?? store.addNode("stage", id, null));
          }}
          onEmptyBackspace={emptyBackspace}
          className="disp scroll-mt-28 text-[28px] leading-[1.2] font-semibold lg:scroll-mt-16"
        />
        {open && (writeOutcome || outcome !== null) && (
          <Title
            id={`outcome-${id}`}
            stop={false}
            value={outcome ?? ""}
            label="Natija"
            placeholder="Tugatgan o'quvchi nima qila oladi?"
            onChange={(v) => meta({ outcome: v || null }, TEXT_DELAY)}
            onEnter={() => focusTitle(stages[0]?.id ?? store.addNode("stage", id, null))}
            onEmptyBackspace={() => setWriteOutcome(false)}
            className="mt-1.5 text-[14.5px] leading-relaxed text-ink2!"
          />
        )}
      </div>
      {open && (
        <>
          <div data-list="stage" data-parent={id} className="flex min-h-2 flex-col">
            {stages.map((s, i) => (
              <StageBlock key={s.id} stage={s} number={`${number}.${i + 1}`} chapterId={id} last={i === stages.length - 1} />
            ))}
          </div>
          {stages.length === 0 && (
            <AddRow onClick={addStage} className="mt-3">
              Mavzu
            </AddRow>
          )}
        </>
      )}
    </section>
  );
});

const StageBlock = memo(function StageBlock({
  stage,
  number,
  chapterId,
  last,
}: {
  stage: DocStage;
  number: string;
  chapterId: string;
  last: boolean;
}) {
  const store = useStore();
  const { id, title, points } = stage;
  const { rename, emptyBackspace, remove } = useHeading("stage", id, title, points.length === 0, "bo'lak va qadamlar");
  return (
    <section data-node={id} data-level="stage" aria-label={title || "Nomsiz mavzu"} className="pt-8">
      <div className="group/row relative flex items-baseline gap-2.5 max-md:pr-8">
        <Gutter className="top-0.5">
          <Handle level="stage" id={id} name={`Mavzu ${title}`}>
            {(close) => <MoveRows level="stage" id={id} close={close} onDelete={remove} />}
          </Handle>
        </Gutter>
        <span className="tnum shrink-0 text-[15px] text-ink3">{number}</span>
        <Title
          id={id}
          value={title}
          label="Mavzu nomi"
          placeholder="Mavzu nomi"
          onChange={rename}
          onEnter={() => focusTitle(points[0]?.id ?? store.addNode("point", id, null))}
          onEmptyBackspace={emptyBackspace}
          className="scroll-mt-28 text-[21px] leading-[1.35] font-semibold tracking-[-0.015em] lg:scroll-mt-16"
        />
      </div>
      <div data-list="point" data-parent={id} className="flex min-h-2 flex-col">
        {points.map((p) => (
          <PointBlock key={p.id} point={p} />
        ))}
      </div>
      <div className="mt-2 flex gap-1">
        <AddRow onClick={() => focusTitle(store.addNode("point", id, null))}>Bo&apos;lak</AddRow>
        {last && <AddRow onClick={() => focusTitle(store.addNode("stage", chapterId, null))}>Mavzu</AddRow>}
      </div>
    </section>
  );
});

const PointBlock = memo(function PointBlock({ point }: { point: DocPoint }) {
  const store = useStore();
  const { id, title, steps } = point;
  const panel = useDoc((s) => (s.panel?.pointId === id ? s.panel : null));
  const { rename, emptyBackspace, remove } = useHeading("point", id, title, steps.length === 0, "qadamlar");
  const graded = steps.some((s) => s.bank);
  const last = steps.at(-1);
  const insert = panel && <InsertPanel key={`${panel.kind}:${panel.after}`} {...panel} />;
  // A place whose neighbour is gone means the end.
  const panelAfter = panel && (panel.after === "start" || steps.some((s) => s.id === panel.after) ? panel.after : null);

  return (
    <section data-node={id} data-level="point" aria-label={title || "Nomsiz bo'lak"} className="pt-5">
      <div className="group/row relative max-md:pr-8">
        <Gutter className="top-0.5">
          <span className="max-md:hidden">
            <AddButton pointId={id} after="start" label="Bo'lak boshiga blok qo'shish" />
          </span>
          <Handle level="point" id={id} name={`Bo'lak ${title}`}>
            {(close) => (
              <>
                {graded && <DueForAll pointId={id} close={close} />}
                <MoveRows level="point" id={id} close={close} onDelete={remove} />
              </>
            )}
          </Handle>
        </Gutter>
        <Title
          id={id}
          value={title}
          label="Bo'lak nomi"
          placeholder="Bo'lak nomi"
          onChange={rename}
          onEnter={() => (steps[0]?.kind === "text" ? store.edit(steps[0].id, "start") : store.addText(id, "start"))}
          onEmptyBackspace={emptyBackspace}
          className="scroll-mt-28 text-[16.5px] leading-[1.5] font-semibold text-ink lg:scroll-mt-16"
        />
      </div>
      <div data-list="step" data-parent={id} className="flex min-h-2 flex-col">
        {panelAfter === "start" && insert}
        {steps.map((s) => (
          <StepWithPanel key={s.id} panel={panelAfter === s.id ? insert : null}>
            <StepBlock step={s} pointId={id} />
          </StepWithPanel>
        ))}
        {panel && panelAfter === null && insert}
      </div>
      {!last?.draft && (
        <div className="relative flex h-8 items-center gap-1 max-md:h-11">
          <AddButton
            pointId={id}
            after={null}
            className="flex size-6 shrink-0 items-center justify-center rounded-[5px] text-ink3 hover:bg-s3 hover:text-ink max-md:-ml-3 max-md:size-11 md:absolute md:right-full md:mr-1.5"
          />
          <button
            type="button"
            onClick={() => (last?.kind === "text" ? store.edit(last.id, "end") : store.addText(id, null))}
            className="h-full flex-1 cursor-text text-left text-[16px] text-ink3 opacity-60 outline-none hover:opacity-100 focus-visible:opacity-100"
          >
            {last?.kind === "text" ? "" : "Yozing…"}
            <span className="sr-only">Davom ettirish</span>
          </button>
        </div>
      )}
    </section>
  );
});

/** Keeps a step mounted in place while a form opens under it. */
function StepWithPanel({ panel, children }: { panel: React.ReactNode; children: React.ReactNode }) {
  return (
    <>
      {children}
      {panel}
    </>
  );
}

/** One deadline for every problem and test of the point. */
function DueForAll({ pointId, close }: { pointId: string; close: () => void }) {
  const store = useStore();
  const [value, setValue] = useState("");
  const due = useMemo(() => fromDueInput(value), [value]);
  return (
    <form
      className="mb-1 flex flex-col gap-1.5 border-b border-line px-2 pt-1 pb-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (due === undefined) return;
        store.apply({ type: "due", pointId, dueAt: due?.toISOString() ?? null });
        close();
      }}
    >
      <label className="text-[12px] text-ink3" htmlFor={`due-${pointId}`}>
        Barcha masala va testlarga muddat
      </label>
      <input
        id={`due-${pointId}`}
        type="datetime-local"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        className="inp mono h-9! text-[12.5px]! max-md:h-11! max-md:text-base!"
      />
      <button type="submit" className="btn sm max-md:h-10!">
        {value ? "Qo'llash" : "Muddatni olib tashlash"}
      </button>
    </form>
  );
}
