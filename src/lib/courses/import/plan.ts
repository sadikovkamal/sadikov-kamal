/**
 * What a chapter file changes in the stored chapter. Pure: the preview
 * counts the plan, the writer executes it (after locking and re-reading
 * the rows), so both always tell the same story.
 */
import type { StepKind } from "@/db/schema";
import { normText, pointExtId, stageExtId } from "./format";

export interface StepContent {
  kind: StepKind;
  bodyMd: string | null;
  problemId: string | null;
  testQuestionId: string | null;
  videoUrl: string | null;
  maxPoints: number | null;
}
export interface WantedStep extends StepContent {
  externalId: string;
}
export interface WantedStage {
  number: number;
  title: string;
  points: { title: string; steps: WantedStep[] }[];
}

interface NodeRow {
  id: string;
  externalId: string | null;
  title: string;
  position: number;
}
export interface StepRow extends StepContent {
  id: string;
  pointId: string;
  externalId: string | null;
  position: number;
  hidden: boolean;
  /** Has submissions or progress: never deleted. */
  touched: boolean;
}
export interface ChapterState {
  stages: NodeRow[];
  points: (NodeRow & { stageId: string })[];
  steps: StepRow[];
}

export interface NodeWrite {
  id: string;
  title: string;
  position: number;
}
export interface StepWrite extends StepContent {
  id: string;
  pointId: string;
  externalId: string;
  position: number;
}
export interface ChapterPlan {
  stageInserts: (NodeWrite & { externalId: string })[];
  stageUpdates: NodeWrite[];
  stageDeletes: string[];
  pointInserts: (NodeWrite & { externalId: string; stageId: string })[];
  pointUpdates: NodeWrite[];
  pointDeletes: string[];
  stepInserts: StepWrite[];
  /** `rescore`: max_points changed, stored scores follow. */
  stepUpdates: (StepWrite & { rescore: boolean })[];
  /** Only their place changes (steps the file doesn't know). */
  stepMoves: { id: string; position: number }[];
  /** Hide; `release` also frees the external id for the replacement. */
  stepHides: { id: string; release: boolean }[];
  stepDeletes: string[];
}

/** Same target: a step keeps its row (and results) while this holds. */
const sameTarget = (a: StepContent, b: StepContent) =>
  a.kind === b.kind && a.problemId === b.problemId && a.testQuestionId === b.testQuestionId;

const byPosition = (a: { position: number; id: string }, b: { position: number; id: string }) =>
  a.position - b.position || (a.id < b.id ? -1 : 1);

/**
 * Positions for one parent's children: the file's in file order, then the
 * ones only the panel knows. Children that already stand that way keep
 * their numbers, so re-importing the same file writes nothing. `floating`
 * children (hidden from students) may stand anywhere.
 */
function arrange(
  fileIds: string[],
  others: { id: string; position: number; floating: boolean }[],
  current: Map<string, number>
): Map<string, number> {
  const rest = [...others].sort(byPosition);
  const wanted = [...fileIds, ...rest.map((o) => o.id)];
  const strict = [...fileIds, ...rest.filter((o) => !o.floating).map((o) => o.id)];
  const inOrder = strict.every((id, i) => {
    const pos = current.get(id);
    return pos !== undefined && (i === 0 || pos > current.get(strict[i - 1]!)!);
  });
  if (inOrder) return new Map(wanted.map((id) => [id, current.get(id)!]));
  return new Map(wanted.map((id, i) => [id, i]));
}

export function planChapter(
  chapterExtId: string,
  wanted: WantedStage[],
  state: ChapterState,
  newId: () => string = () => crypto.randomUUID()
): ChapterPlan {
  const plan: ChapterPlan = {
    stageInserts: [],
    stageUpdates: [],
    stageDeletes: [],
    pointInserts: [],
    pointUpdates: [],
    pointDeletes: [],
    stepInserts: [],
    stepUpdates: [],
    stepMoves: [],
    stepHides: [],
    stepDeletes: [],
  };

  // 1. Name every node of the file: stored id or a new one.
  const stageByExt = new Map(state.stages.flatMap((s) => (s.externalId ? [[s.externalId, s] as const] : [])));
  const pointByExt = new Map(state.points.flatMap((p) => (p.externalId ? [[p.externalId, p] as const] : [])));
  const stepByExt = new Map(state.steps.flatMap((s) => (s.externalId ? [[s.externalId, s] as const] : [])));
  const nodes = wanted.map((st) => {
    const externalId = stageExtId(chapterExtId, st.number);
    const row = stageByExt.get(externalId) ?? null;
    return {
      ...st,
      externalId,
      row,
      id: row?.id ?? newId(),
      points: st.points.map((p, i) => {
        const ext = pointExtId(externalId, i + 1);
        const pointRow = pointByExt.get(ext) ?? null;
        return { ...p, externalId: ext, row: pointRow, id: pointRow?.id ?? newId() };
      }),
    };
  });

  // 2. Steps: keep, replace, insert.
  const kept = new Set<string>();
  const hiddenNow = new Set<string>();
  const placed = new Map<string, { step: WantedStep; row: StepRow | null; id: string }[]>();
  for (const st of nodes) {
    for (const p of st.points) {
      placed.set(
        p.id,
        p.steps.map((step) => {
          let row = stepByExt.get(step.externalId) ?? null;
          if (row && row.touched && !sameTarget(row, step)) {
            // Students worked on the old one: it stays for their results.
            plan.stepHides.push({ id: row.id, release: true });
            kept.add(row.id);
            hiddenNow.add(row.id);
            row = null;
          }
          if (row) kept.add(row.id);
          return { step, row, id: row?.id ?? newId() };
        })
      );
    }
  }

  // 3. Stored steps the file no longer has.
  const deleted = new Set<string>();
  for (const s of state.steps) {
    if (kept.has(s.id) || !s.externalId) continue;
    // Hidden earlier (by hand or by an import): already out of sight.
    if (s.hidden) continue;
    if (s.touched) {
      plan.stepHides.push({ id: s.id, release: false });
      hiddenNow.add(s.id);
    } else {
      plan.stepDeletes.push(s.id);
      deleted.add(s.id);
    }
  }

  // 4. Order inside every point that keeps or gets steps.
  const fileSteps = new Set([...placed.values()].flatMap((list) => list.map((x) => x.id)));
  const leftIn = new Map<string, StepRow[]>();
  for (const s of state.steps) {
    if (fileSteps.has(s.id) || deleted.has(s.id)) continue;
    leftIn.set(s.pointId, [...(leftIn.get(s.pointId) ?? []), s]);
  }
  for (const [pointId, list] of placed) {
    const others = leftIn.get(pointId) ?? [];
    const current = new Map(
      state.steps.filter((s) => s.pointId === pointId).map((s) => [s.id, s.position] as const)
    );
    const positions = arrange(
      list.map((x) => x.id),
      others.map((o) => ({ id: o.id, position: o.position, floating: o.hidden || hiddenNow.has(o.id) })),
      current
    );
    for (const { step, row, id } of list) {
      const write: StepWrite = { ...step, id, pointId, position: positions.get(id)! };
      if (!row) {
        plan.stepInserts.push(write);
        continue;
      }
      const same =
        row.pointId === pointId &&
        row.position === write.position &&
        !row.hidden &&
        sameTarget(row, step) &&
        normText(row.bodyMd) === normText(step.bodyMd) &&
        row.videoUrl === step.videoUrl &&
        row.maxPoints === step.maxPoints;
      if (!same) plan.stepUpdates.push({ ...write, rescore: row.touched && row.maxPoints !== step.maxPoints });
    }
    for (const o of others) {
      const position = positions.get(o.id)!;
      if (position !== o.position) plan.stepMoves.push({ id: o.id, position });
    }
  }

  // 5. Points and stages: the file's, then the ones that must stay (made in
  //    the panel, or still holding steps). Emptied ones go.
  const filePoints = new Set(nodes.flatMap((st) => st.points.map((p) => p.id)));
  const fileStages = new Set(nodes.map((st) => st.id));
  const stays = (steps: StepRow[]) => ({
    keep: steps.length > 0,
    floating: steps.length > 0 && steps.every((s) => s.hidden || hiddenNow.has(s.id)),
  });
  const otherPoints = new Map<string, { id: string; position: number; floating: boolean }[]>();
  for (const p of state.points) {
    if (filePoints.has(p.id)) continue;
    const { keep, floating } = stays(leftIn.get(p.id) ?? []);
    if (!keep && p.externalId) {
      plan.pointDeletes.push(p.id);
      continue;
    }
    otherPoints.set(p.stageId, [...(otherPoints.get(p.stageId) ?? []), { id: p.id, position: p.position, floating }]);
  }
  const otherStages: { id: string; position: number; floating: boolean }[] = [];
  for (const st of state.stages) {
    if (fileStages.has(st.id)) continue;
    const points = otherPoints.get(st.id) ?? [];
    if (points.length === 0 && st.externalId) {
      plan.stageDeletes.push(st.id);
      continue;
    }
    otherStages.push({ id: st.id, position: st.position, floating: points.length > 0 && points.every((p) => p.floating) });
  }

  const pointRows = new Map(state.points.map((p) => [p.id, p]));
  for (const st of nodes) {
    const others = otherPoints.get(st.id) ?? [];
    const positions = arrange(
      st.points.map((p) => p.id),
      others,
      new Map(state.points.filter((p) => p.stageId === st.id).map((p) => [p.id, p.position]))
    );
    for (const p of st.points) {
      const write = { id: p.id, title: p.title, position: positions.get(p.id)! };
      if (!p.row) plan.pointInserts.push({ ...write, externalId: p.externalId, stageId: st.id });
      else if (p.row.title.trim() !== p.title || p.row.position !== write.position) plan.pointUpdates.push(write);
    }
    for (const o of others) {
      const position = positions.get(o.id)!;
      if (position !== o.position) plan.pointUpdates.push({ id: o.id, title: pointRows.get(o.id)!.title, position });
    }
  }
  const stageRows = new Map(state.stages.map((s) => [s.id, s]));
  const stagePositions = arrange(
    nodes.map((st) => st.id),
    otherStages,
    new Map(state.stages.map((s) => [s.id, s.position]))
  );
  for (const st of nodes) {
    const write = { id: st.id, title: st.title, position: stagePositions.get(st.id)! };
    if (!st.row) plan.stageInserts.push({ ...write, externalId: st.externalId });
    else if (st.row.title.trim() !== st.title || st.row.position !== write.position) plan.stageUpdates.push(write);
  }
  for (const o of otherStages) {
    const position = stagePositions.get(o.id)!;
    if (position !== o.position) plan.stageUpdates.push({ id: o.id, title: stageRows.get(o.id)!.title, position });
  }
  return plan;
}

export const planIsEmpty = (p: ChapterPlan) => Object.values(p).every((list: unknown[]) => list.length === 0);
