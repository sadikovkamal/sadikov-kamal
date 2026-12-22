import "server-only";

import { and, eq, inArray } from "drizzle-orm";
import { coursePrograms, courses, topics, type Course, type CourseProgram } from "@/db/schema";
import { validateBodyMath } from "@/lib/import/validate-math";
import { buildRefIndex, resolveRef, type RefIndex } from "@/lib/taxonomy/refs";
import { parentIdSet } from "@/lib/taxonomy/hierarchy";
import { parseTestInput, TestRuleError, type TestInput } from "@/lib/tests/validate";
import { COURSE_LIMITS, DEFAULT_BALL, imageRefs, normText, r2Keys, stepExtId } from "./format";
import { unitImageRefs, unitTexts, type ChapterUnit, type CourseBundle, type CourseUnit, type ProgramsUnit, type Unit, type UnitImages } from "./bundle";
import type { LineIssue, TextPart } from "./parse-chapter";
import { planChapter, planIsEmpty, type ChapterState, type WantedStage } from "./plan";
import { findChapters, loadChapterStates, loadTests, resolveRefs, type Reader, type StoredTest } from "./state";
import type { UnitView } from "./api-types";

/** A test block turned into bank input, keyed by its external id. */
export interface PreparedTest {
  externalId: string;
  input: TestInput;
  stored: StoredTest | null;
}

interface PreparedBase {
  view: UnitView;
  images: UnitImages;
  /** Storage keys the stored rows use now: unchanged images are reused. */
  knownKeys: string[];
}
export type Prepared = PreparedBase &
  (
    | { unit: ProgramsUnit; stored: Map<string, CourseProgram> }
    | { unit: CourseUnit; stored: Course | null; programId: string | null }
    | {
        unit: ChapterUnit;
        /** Null while the course itself is still to be written. */
        courseId: string | null;
        chapter: Awaited<ReturnType<typeof findChapters>>[number] | null;
        topicIds: string[];
        tests: PreparedTest[];
        problemRefs: Map<string, string>;
        testRefs: Map<string, string>;
      }
  );

interface Context {
  tx: Reader;
  ownerId: string;
  bundle: CourseBundle;
  math: boolean;
  topics: RefIndex;
  topicParents: Set<string>;
  missingRefs: Set<string>;
}

const say = (i: LineIssue) => (i.line === null ? i.message : `${i.line}-qator: ${i.message}`);

/** Line of `needle` inside a text (its first line when not found). */
function lineOf(part: TextPart, needle: string): number {
  const at = part.text.indexOf(needle);
  return at < 0 ? part.line : part.line + (part.text.slice(0, at).match(/\n/g)?.length ?? 0);
}

/** Formula and image rules of the problems import, with line numbers. */
function checkTexts(unit: Unit, images: UnitImages, math: boolean): LineIssue[] {
  const errors: LineIssue[] = [];
  for (const part of unitTexts(unit)) {
    if (math) {
      for (const m of validateBodyMath(part.text)) {
        const short = m.latex.length > 60 ? `${m.latex.slice(0, 60)}…` : m.latex;
        errors.push({ line: lineOf(part, m.latex), message: `Formula xato: "${short}" (${m.message})` });
      }
    }
    for (const ref of new Set(imageRefs(part.text))) {
      if (images.images.has(ref)) continue;
      errors.push({
        line: lineOf(part, `(images/${ref})`),
        message: images.errors.has(ref) ? `images/${ref}: ${images.errors.get(ref)}` : `rasm arxivda yo'q: images/${ref}`,
      });
    }
  }
  const count = unitImageRefs(unit).length;
  if (count > COURSE_LIMITS.maxImagesPerFile) {
    errors.push({ line: null, message: `${count} ta rasm bor, bitta faylda ko'pi bilan ${COURSE_LIMITS.maxImagesPerFile} ta bo'lishi mumkin` });
  }
  return errors;
}

const NO_COUNTS = { stages: 0, steps: 0, hide: 0, remove: 0 };

function view(unit: Unit, title: string | null, exists: boolean, errors: LineIssue[], rest: Partial<UnitView> = {}): UnitView {
  return {
    path: unit.path,
    kind: unit.kind,
    id: unit.kind === "programs" ? null : unit.id,
    title: title ?? "",
    status: errors.length ? "error" : "ok",
    action: exists ? "update" : "create",
    unchanged: false,
    errors: [...errors].sort((a, b) => (a.line ?? 0) - (b.line ?? 0)).map(say),
    warnings: unit.warnings.map(say),
    ...NO_COUNTS,
    ...rest,
  };
}

async function preparePrograms(ctx: Context, unit: ProgramsUnit, images: UnitImages): Promise<Prepared> {
  const ids = unit.data?.map((p) => p.id) ?? [];
  const rows = ids.length
    ? await ctx.tx
        .select()
        .from(coursePrograms)
        .where(and(eq(coursePrograms.ownerId, ctx.ownerId), inArray(coursePrograms.externalId, ids)))
    : [];
  const stored = new Map(rows.map((r) => [r.externalId!, r]));
  const title = `Katta kurslar: ${ids.join(", ")}`;
  return {
    unit,
    images,
    knownKeys: [],
    stored,
    view: view(unit, title, ids.length > 0 && ids.every((id) => stored.has(id)), unit.errors),
  };
}

async function prepareCourse(
  ctx: Context,
  unit: CourseUnit,
  stored: Course | null,
  programs: Map<string, string | null>
): Promise<Prepared> {
  const images = await ctx.bundle.readImages(unit);
  const errors = [...unit.errors, ...checkTexts(unit, images, ctx.math)];
  const program = unit.data?.program ?? null;
  if (program && !programs.has(program)) {
    errors.push({ line: null, message: `katta kurs topilmadi: ${program} (katta-kurslar.yaml da ham, bazada ham yo'q)` });
  }
  return {
    unit,
    images,
    knownKeys: r2Keys(stored?.descriptionMd),
    stored,
    programId: program ? (programs.get(program) ?? null) : null,
    view: view(unit, unit.data?.title ?? null, !!stored, errors),
  };
}

/** Stored texts of a chapter: where its current images are referenced. */
function storedTexts(state: ChapterState | undefined, tests: Iterable<StoredTest>): (string | null)[] {
  return [
    ...(state?.steps.map((s) => s.bodyMd) ?? []),
    ...[...tests].flatMap((t) => [t.bodyMd, t.explanationMd, ...t.options.map((o) => o.bodyMd)]),
  ];
}

/** Do the file and the bank row say the same? (Nothing to write then.) */
export function sameTest(stored: StoredTest, input: TestInput): boolean {
  if (stored.kind !== input.kind) return false;
  if (normText(stored.bodyMd) !== input.bodyMd || normText(stored.explanationMd) !== (input.explanationMd ?? "")) return false;
  if (stored.level !== (input.level ?? null)) return false;
  if ([...stored.topicIds].sort().join() !== [...input.topicIds].sort().join()) return false;
  if (input.kind === "closed") {
    return (
      stored.options.length === input.options.length &&
      stored.options.every((o, i) => normText(o.bodyMd) === input.options[i]!.bodyMd && o.isCorrect === input.options[i]!.isCorrect)
    );
  }
  return (
    stored.answers.length === input.answers.length &&
    stored.answers.every((a, i) => {
      const b = input.answers[i]!;
      return a.text === b.text && a.matchMode === b.matchMode && a.tolerance === (b.tolerance ?? null);
    })
  );
}

/**
 * File steps → what the tree should hold. `testId` names a new test (the
 * preview has no id for one that isn't written yet).
 */
export function wantedStages(
  p: Extract<Prepared, { unit: ChapterUnit }>,
  testId: (externalId: string) => string,
  text: (md: string) => string
): WantedStage[] {
  return p.unit.stages.map((st) => ({
    number: st.number,
    title: st.title,
    points: st.points.map((pt) => ({
      title: pt.title,
      steps: pt.steps.map((s) => {
        const externalId = stepExtId(p.unit.id, s.id);
        const base = {
          externalId,
          kind: s.kind,
          bodyMd: null,
          problemId: null,
          testQuestionId: null,
          videoUrl: null,
          maxPoints: null,
        };
        if (s.kind === "text") return { ...base, bodyMd: text(s.body.text) };
        if (s.kind === "video") return { ...base, videoUrl: s.url };
        const maxPoints = s.ball ?? DEFAULT_BALL[s.kind];
        if (s.kind === "problem") return { ...base, maxPoints, problemId: p.problemRefs.get(s.ref) ?? null };
        return {
          ...base,
          maxPoints,
          testQuestionId: s.ref === null ? testId(externalId) : (p.testRefs.get(s.ref) ?? null),
        };
      }),
    })),
  }));
}

/**
 * Check units [from, to) of the bundle against the database and turn them
 * into write-ready data. No writes. `math: false` skips the KaTeX pass
 * (the CPU cost), for the whole-file check when a run starts.
 */
export async function prepareUnits(
  tx: Reader,
  bundle: CourseBundle,
  ownerId: string,
  range: { from: number; to: number },
  opts: { math: boolean } = { math: true }
): Promise<{ prepared: Prepared[]; missingRefs: string[] }> {
  const slice = bundle.units.slice(range.from, range.to);
  const chapters = slice.filter((u): u is ChapterUnit => u.kind === "chapter");

  const topicRows = chapters.length
    ? await tx
        .select({ id: topics.id, code: topics.code, slug: topics.slug, parentId: topics.parentId })
        .from(topics)
        .where(eq(topics.ownerId, ownerId))
    : [];
  const ctx: Context = {
    tx,
    ownerId,
    bundle,
    math: opts.math,
    topics: buildRefIndex(topicRows),
    topicParents: parentIdSet(topicRows),
    missingRefs: new Set(),
  };

  // Courses: the slice's own files, and the ones its chapters belong to.
  const courseIds = [...new Set(slice.flatMap((u) => (u.kind === "course" ? [u.id] : u.kind === "chapter" ? [u.courseId] : [])))];
  const courseRows = courseIds.length
    ? await tx.select().from(courses).where(and(eq(courses.ownerId, ownerId), inArray(courses.externalId, courseIds)))
    : [];
  const courseByExt = new Map(courseRows.map((c) => [c.externalId!, c]));

  // Program id, or null for one this ZIP is about to create.
  const programs = new Map<string, string | null>();
  if (courseIds.length) {
    for (const u of bundle.units) {
      if (u.kind === "programs") for (const p of u.data ?? []) programs.set(p.id, null);
    }
    const rows = await tx
      .select({ id: coursePrograms.id, externalId: coursePrograms.externalId })
      .from(coursePrograms)
      .where(eq(coursePrograms.ownerId, ownerId));
    for (const r of rows) if (r.externalId) programs.set(r.externalId, r.id);
  }

  // A chapter of a course that isn't stored yet needs a valid kurs.md.
  const newCourseOk = new Map<string, boolean>();
  for (const id of new Set(chapters.map((c) => c.courseId))) {
    if (courseByExt.has(id)) continue;
    const file = bundle.units.find((u): u is CourseUnit => u.kind === "course" && u.id === id);
    newCourseOk.set(id, !!file && (await prepareCourse(ctx, file, null, programs)).view.status === "ok");
  }

  // Everything the slice's chapters touch, one query per table.
  const chapterRows = await findChapters(
    tx,
    courseRows.map((c) => c.id),
    chapters.map((c) => c.id)
  );
  const chapterByExt = new Map(chapterRows.map((c) => [c.externalId!, c]));
  const states = await loadChapterStates(tx, chapterRows.map((c) => c.id));
  const steps = chapters.map((c) => c.stages.flatMap((st) => st.points.flatMap((p) => p.steps)));
  const newTestIds = steps.flatMap((list, i) =>
    list.flatMap((s) => (s.kind === "test" && s.test ? [stepExtId(chapters[i]!.id, s.id)] : []))
  );
  const stored = await loadTests(tx, ownerId, newTestIds);
  const refsOf = (kind: "problem" | "test") => [
    ...new Set(steps.flatMap((list) => list.flatMap((s) => (s.kind === kind && s.ref !== null ? [s.ref] : [])))),
  ];
  const problemRefs = await resolveRefs(tx, ownerId, "problem", refsOf("problem"));
  const testRefs = await resolveRefs(tx, ownerId, "test", refsOf("test"));

  const prepared: Prepared[] = [];
  for (const unit of slice) {
    if (unit.kind === "programs") {
      prepared.push(await preparePrograms(ctx, unit, await bundle.readImages(unit)));
      continue;
    }
    if (unit.kind === "course") {
      prepared.push(await prepareCourse(ctx, unit, courseByExt.get(unit.id) ?? null, programs));
      continue;
    }

    const images = await bundle.readImages(unit);
    const course = courseByExt.get(unit.courseId) ?? null;
    const chapter = (course && chapterByExt.get(unit.id)) ?? null;
    const state = chapter ? states.get(chapter.id) : undefined;
    const errors = [...unit.errors, ...checkTexts(unit, images, ctx.math)];
    if (!course && !newCourseOk.get(unit.courseId)) {
      const inZip = bundle.units.some((u) => u.kind === "course" && u.id === unit.courseId);
      errors.push({
        line: null,
        message: inZip
          ? `${unit.courseId}/kurs.md da xato bor, kurs hali bazada yo'q`
          : `${unit.courseId} kursi bazada yo'q, ZIP ichida ${unit.courseId}/kurs.md ham yo'q`,
      });
    }

    const topicIds: string[] = [];
    for (const ref of unit.data?.topics ?? []) {
      const id = resolveRef(ctx.topics, ref);
      if (!id) errors.push({ line: null, message: `mavzu topilmadi: ${ref}` });
      else if (ctx.topicParents.has(id)) errors.push({ line: null, message: `mavzu guruh: ${ref} (faqat ichki mavzu tanlanadi)` });
      else if (!topicIds.includes(id)) topicIds.push(id);
    }

    const tests: PreparedTest[] = [];
    const own = unit.stages.flatMap((st) => st.points.flatMap((p) => p.steps));
    for (const s of own) {
      if ((s.kind === "problem" || s.kind === "test") && s.ref !== null) {
        const found = (s.kind === "problem" ? problemRefs : testRefs).has(s.ref);
        if (!found) {
          ctx.missingRefs.add(s.ref);
          errors.push({ line: s.line, message: `${s.kind === "problem" ? "masala" : "test"} bankda topilmadi: ${s.ref}` });
        }
        continue;
      }
      if (s.kind !== "test" || !s.test) continue;
      const externalId = stepExtId(unit.id, s.id);
      const t = s.test;
      const old = stored.get(externalId) ?? null;
      const common = {
        bodyMd: t.body.text,
        explanationMd: t.explanation?.text ?? null,
        level: t.level ?? unit.data?.level ?? null,
        topicIds,
        // The file has no age categories: ones set in the panel stay.
        ageCategoryIds: old?.ageCategoryIds ?? [],
      };
      try {
        const input = parseTestInput(
          t.answers
            ? { kind: "open", ...common, answers: t.answers.map((text) => ({ text, matchMode: t.mode, tolerance: t.tolerance })) }
            : { kind: "closed", ...common, options: t.options.map((o) => ({ bodyMd: o.text, isCorrect: o.isCorrect })) }
        );
        if (old?.answered && old.kind !== input.kind) {
          throw new TestRuleError("o'quvchilar bu testga javob bergan, uni ochiq/yopiqqa aylantirib bo'lmaydi: yangi qadam ID'si bering");
        }
        if (old && input.kind === "closed" && old.options.slice(input.options.length).some((o) => o.chosen)) {
          throw new TestRuleError("o'quvchilar tanlagan variantni olib tashlab bo'lmaydi: yangi qadam ID'si bering");
        }
        tests.push({ externalId, input, stored: old });
      } catch (e) {
        if (!(e instanceof TestRuleError)) throw e;
        errors.push({ line: s.line, message: e.message });
      }
    }
    const warnings = [...unit.warnings];
    if (tests.length && unit.data && unit.data.topics.length === 0) {
      warnings.push({ line: null, message: "topics yo'q: yangi testlar mavzusiz yoziladi" });
    }

    const knownKeys = storedTexts(state, tests.flatMap((t) => t.stored ?? [])).flatMap(r2Keys);
    const item: Extract<Prepared, { unit: ChapterUnit }> = {
      unit,
      images,
      knownKeys,
      courseId: course?.id ?? null,
      chapter,
      topicIds,
      tests,
      problemRefs,
      testRefs,
      view: view(unit, unit.data?.title ?? null, !!chapter, errors, {
        stages: unit.stages.length,
        steps: own.length,
        warnings: warnings.map(say),
      }),
    };
    if (item.view.status === "ok" && chapter && state) {
      const keys = await knownImageKeys(item);
      const text = (md: string) => withImages(md, keys);
      const plan = planChapter(unit.id, wantedStages(item, (ext) => stored.get(ext)?.id ?? ext, text), state);
      item.view.hide = plan.stepHides.length;
      item.view.remove = plan.stepDeletes.length;
      item.view.unchanged =
        planIsEmpty(plan) &&
        sameChapter(chapter, unit) &&
        tests.every((t) => t.stored && sameTest(t.stored, mapTestTexts(t.input, text)));
    }
    prepared.push(item);
  }

  // Unchanged courses and programs, for the preview.
  for (const p of prepared) {
    if (p.view.status !== "ok") continue;
    if (p.unit.kind === "programs") {
      const { stored } = p as Extract<Prepared, { unit: ProgramsUnit }>;
      p.view.unchanged = p.unit.data!.every((d) => sameProgram(stored.get(d.id), d));
    } else if (p.unit.kind === "course") {
      const c = p as Extract<Prepared, { unit: CourseUnit }>;
      const keys = await knownImageKeys(c);
      p.view.unchanged = !!c.stored && sameCourse(c.stored, c.unit, c.programId, withImages(c.unit.description.text, keys));
      const missing = c.unit.data!.requires.filter((r) => !bundle.units.some((u) => u.kind === "course" && u.id === r));
      if (missing.length) {
        const known = await tx
          .select({ externalId: courses.externalId })
          .from(courses)
          .where(and(eq(courses.ownerId, ownerId), inArray(courses.externalId, missing)));
        const have = new Set(known.map((k) => k.externalId));
        for (const r of missing) if (!have.has(r)) p.view.warnings.push(`requires: ${r} hali import qilinmagan`);
      }
    }
  }
  return { prepared, missingRefs: [...ctx.missingRefs] };
}

// ---- "nothing changed" checks ---------------------------------------------------

export const positionOf = (order: number) => order - 1;

export function sameProgram(row: CourseProgram | undefined, d: NonNullable<ProgramsUnit["data"]>[number]): boolean {
  return (
    !!row &&
    row.title === d.title &&
    row.grade === d.grade &&
    row.requires === d.requires &&
    row.outcome === d.outcome &&
    row.position === positionOf(d.order)
  );
}

export function sameCourse(row: Course, unit: CourseUnit, programId: string | null, description: string): boolean {
  const d = unit.data!;
  return (
    row.title.trim() === d.title &&
    row.programId === programId &&
    row.outcome === d.outcome &&
    row.position === positionOf(d.order) &&
    row.requires.join() === d.requires.join() &&
    normText(row.descriptionMd) === description
  );
}

export function sameChapter(
  row: { title: string; outcome: string | null; optional: boolean; position: number },
  unit: ChapterUnit
): boolean {
  const d = unit.data!;
  return (
    row.title.trim() === d.title && row.outcome === d.outcome && row.optional === d.optional && row.position === positionOf(d.order)
  );
}

// ---- images -----------------------------------------------------------------------

/**
 * Storage name of an image: a hash of its bytes. The same picture keeps
 * its key across imports, so an unchanged file changes nothing.
 */
export async function contentName(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
  let bin = "";
  for (const b of new Uint8Array(digest).slice(0, 12)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_");
}

const baseName = (path: string) => path.replace(/^.*\//, "").replace(/\.[^.]*$/, "");

/**
 * File name → storage key, for the images the stored rows already use: by
 * content hash, or by the `<key>_<hash>` name an export gives to images
 * uploaded in the panel.
 */
export async function knownImageKeys(p: Prepared): Promise<Map<string, string>> {
  const byBase = new Map(p.knownKeys.map((k) => [baseName(k), k]));
  const out = new Map<string, string>();
  for (const [file, bytes] of p.images.images) {
    const name = await contentName(bytes);
    const base = baseName(file);
    const key = byBase.get(name) ?? (base.endsWith(`_${name}`) ? byBase.get(base.slice(0, -name.length - 1)) : undefined);
    if (key) out.set(file, key);
  }
  return out;
}

/** `images/x.png` → `r2:<key>` for every image that has a key. */
export function withImages(md: string, keys: Map<string, string>): string {
  return md.replace(/(!\[[^\]]*\]\()images\/([^)]+)\)/g, (all, lead: string, file: string) =>
    keys.has(file) ? `${lead}r2:${keys.get(file)})` : all
  );
}

export function mapTestTexts(input: TestInput, f: (md: string) => string): TestInput {
  const common = { bodyMd: f(input.bodyMd), explanationMd: input.explanationMd ? f(input.explanationMd) : null };
  return input.kind === "closed"
    ? { ...input, ...common, options: input.options.map((o) => ({ ...o, bodyMd: f(o.bodyMd) })) }
    : { ...input, ...common };
}
