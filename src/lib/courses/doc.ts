/**
 * The course as the one-page editor sees it: plain JSON plus the edits
 * ("ops") that change it. The same op is applied to the tree in the browser
 * (`applyOp`) and to the database (doc-ops.ts), so the page never waits
 * for the server. No server imports here.
 */

/** What the database holds for a title nobody has written yet ("" in the editor). */
export const UNTITLED = "Nomsiz";

export type DocLevel = "chapter" | "stage" | "point" | "step";
/** After a sibling, at the start, or (null) at the end. */
export type Place = string | "start" | null;

/** A bank problem or test, as shown inside a course. */
export interface BankView {
  kind: "problem" | "test";
  id: string;
  code: string;
  bodyMd: string;
  /** Tests only. */
  test?: {
    kind: "closed" | "open";
    options: { id: string; bodyMd: string; isCorrect: boolean }[];
    answers: { text: string; matchMode: "text" | "number"; tolerance: number | null }[];
    explanationMd: string | null;
  };
}

export interface DocStep {
  id: string;
  kind: "text" | "video" | "problem" | "test";
  bodyMd: string;
  videoUrl: string | null;
  bank: BankView | null;
  maxPoints: number | null;
  /** ISO. */
  dueAt: string | null;
  hidden: boolean;
  /** An empty new text that only the browser knows about yet. */
  draft?: boolean;
}
export interface DocPoint {
  id: string;
  title: string;
  steps: DocStep[];
}
export interface DocStage {
  id: string;
  title: string;
  points: DocPoint[];
}
export interface DocChapter {
  id: string;
  title: string;
  externalId: string | null;
  outcome: string | null;
  optional: boolean;
  stages: DocStage[];
}
export interface CourseDocData {
  id: string;
  chapters: DocChapter[];
}

export type DocOp =
  | { type: "add"; level: "chapter" | "stage" | "point"; id: string; parentId: string; after: Place; title: string }
  | { type: "addSteps"; pointId: string; after: Place; steps: DocStep[] }
  | { type: "rename"; level: "chapter" | "stage" | "point"; id: string; title: string }
  | { type: "chapter"; id: string; outcome: string | null; optional: boolean }
  | { type: "step"; id: string; bodyMd?: string; videoUrl?: string; maxPoints?: number; dueAt?: string | null }
  | { type: "hide"; id: string; hidden: boolean }
  | { type: "due"; pointId: string; dueAt: string | null }
  | { type: "move"; level: DocLevel; id: string; parentId: string; after: Place }
  | { type: "delete"; level: DocLevel; id: string };

interface Node {
  id: string;
}

export function insertAt<T extends Node>(list: readonly T[], items: readonly T[], after: Place): T[] {
  const found = after === null ? list.length : after === "start" ? 0 : list.findIndex((x) => x.id === after) + 1;
  const at = found === 0 && after !== "start" ? list.length : found;
  return [...list.slice(0, at), ...items, ...list.slice(at)];
}

/** Change what `fn` changes; everything else keeps its identity (memoised blocks don't re-render). */
function mapSame<T>(list: T[], fn: (x: T) => T): T[] {
  let changed = false;
  const next = list.map((x) => {
    const y = fn(x);
    if (y !== x) changed = true;
    return y;
  });
  return changed ? next : list;
}

type Lists = {
  chapters?: (l: DocChapter[], parentId: string) => DocChapter[];
  stages?: (l: DocStage[], parentId: string) => DocStage[];
  points?: (l: DocPoint[], parentId: string) => DocPoint[];
  steps?: (l: DocStep[], parentId: string) => DocStep[];
};

/** Rewrite child lists anywhere in the tree. */
function mapLists(doc: CourseDocData, f: Lists): CourseDocData {
  const same = <T,>(l: T[]) => l;
  const steps = f.steps ?? same;
  const points = f.points ?? same;
  const stages = f.stages ?? same;
  const list = (f.chapters ?? same)(doc.chapters, doc.id);
  const chapters = mapSame(list, (ch) => {
    const next = mapSame(stages(ch.stages, ch.id), (st) => {
      const pts = mapSame(points(st.points, st.id), (p) => {
        const s = steps(p.steps, p.id);
        return s === p.steps ? p : { ...p, steps: s };
      });
      return pts === st.points ? st : { ...st, points: pts };
    });
    return next === ch.stages ? ch : { ...ch, stages: next };
  });
  return chapters === doc.chapters ? doc : { ...doc, chapters };
}

const LIST = { chapter: "chapters", stage: "stages", point: "points", step: "steps" } as const;

/** Apply one function to the lists of a level, whatever its row type. */
function onLevel(
  doc: CourseDocData,
  level: DocLevel,
  fn: <T extends Node>(list: T[], parentId: string) => T[]
): CourseDocData {
  return mapLists(doc, { [LIST[level]]: fn } as Lists);
}

export const patchStep = (doc: CourseDocData, match: (s: DocStep, pointId: string) => boolean, patch: Partial<DocStep>) =>
  mapLists(doc, { steps: (l, pid) => mapSame(l, (s) => (match(s, pid) ? { ...s, ...patch } : s)) });

export function applyOp(doc: CourseDocData, op: DocOp): CourseDocData {
  switch (op.type) {
    case "add": {
      const node =
        op.level === "chapter"
          ? { id: op.id, title: op.title, externalId: null, outcome: null, optional: false, stages: [] }
          : op.level === "stage"
            ? { id: op.id, title: op.title, points: [] }
            : { id: op.id, title: op.title, steps: [] };
      return onLevel(doc, op.level, <T extends Node>(l: T[], pid: string) =>
        pid === op.parentId ? insertAt(l, [node as unknown as T], op.after) : l
      );
    }
    case "addSteps":
      return mapLists(doc, { steps: (l, pid) => (pid === op.pointId ? insertAt(l, op.steps, op.after) : l) });
    case "rename":
      return onLevel(doc, op.level, <T extends Node>(l: T[]) =>
        mapSame(l, (x) => (x.id === op.id ? { ...x, title: op.title } : x))
      );
    case "chapter":
      return mapLists(doc, {
        chapters: (l) => mapSame(l, (c) => (c.id === op.id ? { ...c, outcome: op.outcome, optional: op.optional } : c)),
      });
    case "step": {
      const patch: Partial<DocStep> = {};
      if (op.bodyMd !== undefined) patch.bodyMd = op.bodyMd;
      if (op.videoUrl !== undefined) patch.videoUrl = op.videoUrl;
      if (op.maxPoints !== undefined) patch.maxPoints = op.maxPoints;
      if (op.dueAt !== undefined) patch.dueAt = op.dueAt;
      return patchStep(doc, (s) => s.id === op.id, patch);
    }
    case "hide":
      return patchStep(doc, (s) => s.id === op.id, { hidden: op.hidden });
    case "due":
      return patchStep(doc, (s, pid) => pid === op.pointId && s.bank !== null, { dueAt: op.dueAt });
    case "move": {
      let node: Node | undefined;
      const without = onLevel(doc, op.level, <T extends Node>(l: T[]) => {
        const found = l.find((x) => x.id === op.id);
        if (!found) return l;
        node = found;
        return l.filter((x) => x !== found);
      });
      return onLevel(without, op.level, <T extends Node>(l: T[], pid: string) =>
        pid === op.parentId && node ? insertAt(l, [node as T], op.after) : l
      );
    }
    case "delete":
      return onLevel(doc, op.level, <T extends Node>(l: T[]) =>
        l.some((x) => x.id === op.id) ? l.filter((x) => x.id !== op.id) : l
      );
  }
}

/** Every list of a level in document order, with its parent. */
export function listsOf(doc: CourseDocData, level: DocLevel): { parentId: string; ids: string[]; drafts: Set<string> }[] {
  const none = new Set<string>();
  const ids = (l: Node[]) => l.map((x) => x.id);
  if (level === "chapter") return [{ parentId: doc.id, ids: ids(doc.chapters), drafts: none }];
  if (level === "stage") return doc.chapters.map((c) => ({ parentId: c.id, ids: ids(c.stages), drafts: none }));
  const stages = doc.chapters.flatMap((c) => c.stages);
  if (level === "point") return stages.map((s) => ({ parentId: s.id, ids: ids(s.points), drafts: none }));
  return stages
    .flatMap((s) => s.points)
    .map((p) => ({
      parentId: p.id,
      ids: ids(p.steps),
      drafts: new Set(p.steps.filter((s) => s.draft).map((s) => s.id)),
    }));
}

export const stepCount = (points: readonly DocPoint[]) => points.reduce((n, p) => n + p.steps.length, 0);
