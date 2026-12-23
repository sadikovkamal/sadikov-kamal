import "server-only";

import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  courseChapters,
  coursePrograms,
  courses,
  problems,
  testQuestions,
  topics,
  type Course,
} from "@/db/schema";
import type { ZipEntry } from "@/lib/export/zip-stream";
import { readImageBytes } from "@/lib/export/storage";
import { looksLikeSvg, sanitizeSvg } from "@/lib/import/svg-sanitize";
import { COURSE_IMAGE_KEY_RE } from "@/lib/problems/orphans";
import { PROGRAMS_FILE } from "./bundle";
import { compareIds, pointExtId, stageExtId, stepExtId, type ProgramData } from "./format";
import type { ChapterState, StepRow } from "./plan";
import { chapterFile, courseFile, programsFile, type OutStage, type OutStep } from "./serialize";
import { loadChapterStates, loadTests, type StoredTest } from "./state";
import { contentName } from "./validate";
import type { Tx } from "./write";

const byPosition = (a: { position: number; id: string }, b: { position: number; id: string }) =>
  a.position - b.position || (a.id < b.id ? -1 : 1);

/** Largest `n` among ids of the form `<prefix><n>`. */
function maxSuffix(ids: Iterable<string | null>, prefix: string): number {
  let max = 0;
  for (const id of ids) {
    const n = id?.startsWith(prefix) ? id.slice(prefix.length) : "";
    if (/^\d{1,6}$/.test(n)) max = Math.max(max, Number(n));
  }
  return max;
}

/**
 * The part of a stored chapter a file shows: hidden steps are left out,
 * and so is a point or stage that has nothing but hidden steps.
 */
function visibleTree(state: ChapterState) {
  const steps = (pointId: string) => state.steps.filter((s) => s.pointId === pointId);
  const shown = (list: StepRow[]) => list.length === 0 || list.some((s) => !s.hidden);
  return [...state.stages].sort(byPosition).flatMap((st) => {
    const points = state.points.filter((p) => p.stageId === st.id).sort(byPosition);
    if (!shown(points.flatMap((p) => steps(p.id)))) return [];
    return [
      {
        ...st,
        points: points.map((p) => ({
          ...p,
          shown: shown(steps(p.id)),
          steps: steps(p.id).filter((s) => !s.hidden).sort(byPosition),
        })),
      },
    ];
  });
}

const STEP_PREFIX = { text: "d", test: "t", problem: "m", video: "v" } as const;

async function setExternalIds(tx: Tx, table: string, list: { id: string; ext: string | null }[]) {
  if (list.length === 0) return;
  await tx.execute(sql`
    UPDATE ${sql.raw(table)} t SET external_id = v.ext
    FROM jsonb_to_recordset(${JSON.stringify(list)}::jsonb) AS v(id uuid, ext text) WHERE t.id = v.id
  `);
}

/**
 * Give every exported row without an id one, and store it: the ZIP can
 * then be imported back onto the same rows. Point ids follow the order of
 * the points (that is how a file is read), so they are renewed here.
 */
async function assignIds(tx: Tx, ownerId: string, courseId: string): Promise<Course> {
  // One export (or id assignment) at a time.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('course-external-ids'))`);
  const [course] = await tx
    .select()
    .from(courses)
    .where(and(eq(courses.id, courseId), eq(courses.ownerId, ownerId)));
  if (!course) throw new Error("course not found");
  if (!course.externalId) {
    const [program] = course.programId
      ? await tx.select({ ext: coursePrograms.externalId }).from(coursePrograms).where(eq(coursePrograms.id, course.programId))
      : [];
    const prefix = `${program?.ext ?? "K0"}.`;
    const taken = await tx.select({ ext: courses.externalId }).from(courses).where(eq(courses.ownerId, ownerId));
    course.externalId = `${prefix}${maxSuffix(taken.map((t) => t.ext), prefix) + 1}`;
    await tx.update(courses).set({ externalId: course.externalId }).where(eq(courses.id, courseId));
  }

  const chapters = await tx
    .select()
    .from(courseChapters)
    .where(eq(courseChapters.courseId, courseId))
    .orderBy(asc(courseChapters.position), asc(courseChapters.id))
    .for("update");
  let nextChapter = maxSuffix(chapters.map((c) => c.externalId), `${course.externalId}.`);
  const newChapters: { id: string; ext: string }[] = [];
  for (const c of chapters) {
    if (!c.externalId) newChapters.push({ id: c.id, ext: (c.externalId = `${course.externalId}.${++nextChapter}`) });
  }
  await setExternalIds(tx, "course_chapters", newChapters);
  // `order` comes from the position: two chapters must not share one.
  if (chapters.some((c, i) => i > 0 && c.position <= chapters[i - 1]!.position)) {
    await tx.execute(sql`
      UPDATE course_chapters t SET position = v.position
      FROM jsonb_to_recordset(${JSON.stringify(chapters.map((c, position) => ({ id: c.id, position })))}::jsonb) AS v(id uuid, position int)
      WHERE t.id = v.id
    `);
  }

  const states = await loadChapterStates(tx, chapters.map((c) => c.id));
  const bank = chapters.length
    ? await tx
        .select({ ext: testQuestions.externalId })
        .from(testQuestions)
        .where(and(eq(testQuestions.ownerId, ownerId), sql`${testQuestions.externalId} LIKE ${`${course.externalId}.%`}`))
    : [];
  const newStages: { id: string; ext: string }[] = [];
  const freedPoints: { id: string; ext: null }[] = [];
  const newPoints: { id: string; ext: string }[] = [];
  const newSteps: { id: string; ext: string }[] = [];
  for (const c of chapters) {
    const chapterId = c.externalId!;
    const state = states.get(c.id)!;
    let nextStage = maxSuffix(state.stages.map((s) => s.externalId), `${chapterId}-`);
    // A removed step's test keeps its id in the bank: don't take it again.
    const takenSteps = [...state.steps.map((s) => s.externalId), ...bank.map((b) => b.ext)];
    const nextStep = new Map<string, number>();
    for (const st of visibleTree(state)) {
      const stageId = st.externalId ?? stageExtId(chapterId, ++nextStage);
      if (!st.externalId) newStages.push({ id: st.id, ext: stageId });
      let n = 0;
      for (const p of st.points) {
        const ext = p.shown ? pointExtId(stageId, ++n) : null;
        if (ext !== p.externalId) {
          if (p.externalId) freedPoints.push({ id: p.id, ext: null });
          if (ext) newPoints.push({ id: p.id, ext });
        }
        for (const s of p.steps) {
          if (s.externalId) continue;
          const letter = STEP_PREFIX[s.kind];
          const num = (nextStep.get(letter) ?? maxSuffix(takenSteps, stepExtId(chapterId, letter))) + 1;
          nextStep.set(letter, num);
          newSteps.push({ id: s.id, ext: stepExtId(chapterId, `${letter}${num}`) });
        }
      }
    }
  }
  await setExternalIds(tx, "course_stages", newStages);
  // Two passes: a swap must not meet the unique index half-way.
  await setExternalIds(tx, "course_points", freedPoints);
  await setExternalIds(tx, "course_points", newPoints);
  await setExternalIds(tx, "course_steps", newSteps);
  return course;
}

/** Most frequent value (first one wins a tie). */
function mostCommon<T>(values: T[]): T | undefined {
  const count = new Map<T, number>();
  for (const v of values) count.set(v, (count.get(v) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** Can the file format say everything about these answers? */
function plainAnswers(t: StoredTest): boolean {
  const [first] = t.answers;
  return (
    !!first &&
    t.answers.every(
      (a) => a.matchMode === first.matchMode && a.tolerance === first.tolerance && !/[\r\n]/.test(a.text) && !a.text.endsWith("\\")
    )
  );
}

export interface CourseExport {
  filename: string;
  /** Files one by one: images are read only when their turn comes. */
  entries: AsyncIterable<ZipEntry>;
}

/**
 * The course in the import format (docs/course-format.md). Tests the
 * course import created are written out; everything else from the bank is
 * a `ref`. Null when the course isn't the owner's.
 */
export async function exportCourse(
  ownerId: string,
  courseId: string,
  readImage: (key: string) => Promise<Uint8Array> = readImageBytes
): Promise<CourseExport | null> {
  if (!/^[0-9a-f-]{36}$/i.test(courseId)) return null;
  const [exists] = await db
    .select({ id: courses.id })
    .from(courses)
    .where(and(eq(courses.id, courseId), eq(courses.ownerId, ownerId)));
  if (!exists) return null;
  const course = await db.transaction((tx) => assignIds(tx, ownerId, courseId));

  const [program] = course.programId
    ? await db.select().from(coursePrograms).where(eq(coursePrograms.id, course.programId))
    : [];
  const chapters = await db
    .select()
    .from(courseChapters)
    .where(eq(courseChapters.courseId, courseId))
    .orderBy(asc(courseChapters.position), asc(courseChapters.id));
  const states = await loadChapterStates(db, chapters.map((c) => c.id));
  const steps = [...states.values()].flatMap((s) => s.steps.filter((x) => !x.hidden));
  const tests = await loadTests(db, ownerId, steps.flatMap((s) => (s.kind === "test" && s.externalId ? [s.externalId] : [])));
  const testRefs = await bankRefs(testQuestions, steps.flatMap((s) => s.testQuestionId ?? []));
  const problemRefs = await bankRefs(problems, steps.flatMap((s) => s.problemId ?? []));
  const topicIds = [...new Set([...tests.values()].flatMap((t) => t.topicIds))];
  const topicCode = new Map(
    topicIds.length
      ? (await db.select({ id: topics.id, code: topics.code }).from(topics).where(inArray(topics.id, topicIds))).map((t) => [t.id, t.code])
      : []
  );

  const dir = course.externalId!;
  async function* entries(): AsyncGenerator<ZipEntry> {
    const enc = new TextEncoder();
    const names = new Map<string, string>();
    /** Emit the images of a text not written yet, then rewrite its refs. */
    async function* images(texts: (string | null)[]): AsyncGenerator<ZipEntry> {
      for (const md of texts) {
        for (const m of (md ?? "").matchAll(IMAGE_REF)) {
          const key = m[2]!;
          if (names.has(key)) continue;
          let bytes = await readImage(key);
          if (looksLikeSvg(bytes)) bytes = sanitizeSvg(bytes);
          const file = key.replace(/^.*\//, "");
          const dot = file.lastIndexOf(".");
          const hash = await contentName(bytes);
          // Imported images are already named after their bytes. The rest
          // get `<name>_<hash>`, by which an import knows the picture is
          // the stored one (validate.ts knownImageKeys).
          const own = COURSE_IMAGE_KEY_RE.test(key) && file.slice(0, dot) === hash;
          const name = own ? file : `${file.slice(0, dot)}_${hash}${file.slice(dot)}`;
          names.set(key, name);
          yield { name: `images/${name}`, data: bytes };
        }
      }
    }
    const text = (md: string) =>
      md.replace(IMAGE_REF, (all, lead: string, key: string) => (names.has(key) ? `${lead}images/${names.get(key)})` : all));

    if (program?.externalId) {
      const data: ProgramData = {
        id: program.externalId,
        order: program.position + 1,
        title: program.title,
        grade: program.grade,
        requires: program.requires,
        outcome: program.outcome,
      };
      yield { name: PROGRAMS_FILE, data: enc.encode(programsFile([data])) };
    }
    yield* images([course.descriptionMd]);
    yield {
      name: `${dir}/kurs.md`,
      data: enc.encode(
        courseFile(
          {
            id: dir,
            program: program?.externalId ?? null,
            order: Math.max(0, course.position) + 1,
            title: course.title,
            outcome: course.outcome,
            requires: course.requires,
          },
          text(course.descriptionMd)
        )
      ),
    };

    for (const ch of [...chapters].sort((a, b) => compareIds(a.externalId!, b.externalId!))) {
      const tree = visibleTree(states.get(ch.id)!);
      const own = tree.flatMap((st) =>
        st.points.flatMap((p) =>
          p.steps.flatMap((s) => {
            const t = s.kind === "test" ? tests.get(s.externalId!) : undefined;
            return t && t.id === s.testQuestionId ? [t] : [];
          })
        )
      );
      // The file names topics and level once per chapter. A test edited to
      // other topics can't be written out; it goes as a `ref` to itself.
      const topicKey = (t: StoredTest) => [...t.topicIds].sort().join();
      const chapterTopics = mostCommon(own.map(topicKey));
      const levels = own.map((t) => t.level);
      const chapterLevel = levels.includes(null) ? null : (mostCommon(levels) ?? null);
      const full = new Map(
        own.filter((t) => topicKey(t) === chapterTopics && (t.kind === "closed" || plainAnswers(t))).map((t) => [t.id, t])
      );
      yield* images(
        tree.flatMap((st) =>
          st.points.flatMap((p) =>
            p.steps.flatMap((s) => {
              const t = s.testQuestionId ? full.get(s.testQuestionId) : undefined;
              return [s.bodyMd, ...(t ? [t.bodyMd, t.explanationMd, ...t.options.map((o) => o.bodyMd)] : [])];
            })
          )
        )
      );

      const outStep = (s: StepRow): OutStep => {
        const id = s.externalId!.slice(ch.externalId!.length + 1);
        if (s.kind === "text") return { id, kind: "text", bodyMd: text(s.bodyMd ?? "") };
        if (s.kind === "video") return { id, kind: "video", url: s.videoUrl! };
        if (s.kind === "problem") return { id, kind: "problem", ref: problemRefs.get(s.problemId!)!, ball: s.maxPoints };
        const t = tests.get(s.externalId!)?.id === s.testQuestionId ? full.get(s.testQuestionId!) : undefined;
        if (!t) return { id, kind: "ref-test", ref: testRefs.get(s.testQuestionId!)!, ball: s.maxPoints };
        return {
          id,
          kind: "test",
          ball: s.maxPoints,
          bodyMd: text(t.bodyMd),
          explanationMd: t.explanationMd ? text(t.explanationMd) : null,
          level: t.level === chapterLevel ? null : t.level,
          options: t.kind === "closed" ? t.options.map((o) => ({ bodyMd: text(o.bodyMd), isCorrect: o.isCorrect })) : null,
          answers:
            t.kind === "open"
              ? { texts: t.answers.map((a) => a.text), mode: t.answers[0]!.matchMode, tolerance: t.answers[0]!.tolerance }
              : null,
        };
      };
      const stages: OutStage[] = tree.map((st) => ({
        number: Number(st.externalId!.slice(ch.externalId!.length + 1)),
        title: st.title,
        points: st.points.filter((p) => p.shown).map((p) => ({ title: p.title, steps: p.steps.map(outStep) })),
      }));
      yield {
        name: `${dir}/${ch.externalId}.md`,
        data: enc.encode(
          chapterFile(
            {
              id: ch.externalId!,
              order: Math.max(0, ch.position) + 1,
              title: ch.title,
              outcome: ch.outcome,
              optional: ch.optional,
              topics: (chapterTopics ? chapterTopics.split(",") : []).map((id) => topicCode.get(id)!),
              level: chapterLevel,
            },
            stages
          )
        ),
      };
    }
  }
  return { filename: `kurs-${dir}.zip`, entries: entries() };
}

/** `![alt](r2:<key>)` */
const IMAGE_REF = /(!\[[^\]]*\]\()r2:([^)\s]+)\)/g;

/** Bank id → what `ref=` says: the external id, or the code without one. */
async function bankRefs(table: typeof problems | typeof testQuestions, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: table.id, code: table.code, externalId: table.externalId })
    .from(table)
    .where(inArray(table.id, [...new Set(ids)]));
  return new Map(rows.map((r) => [r.id, r.externalId && /^\S+$/.test(r.externalId) ? r.externalId : r.code]));
}
