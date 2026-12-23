import { sql, type SQL } from "drizzle-orm";

/**
 * The one place that says what counts in a course and what blocks what.
 *
 *  - An optional chapter ("qo'shimcha kichik kurs") is not part of the
 *    course percent, and leaving it unfinished blocks nothing after it.
 *  - Sequential courses: a step opens once every step before it is done or
 *    past its deadline. Inside an optional chapter the same holds for the
 *    chapter's own steps.
 *
 * Used by the student app, the mentor view and the gradebook. The SQL form
 * is for queries that count steps in the database; it expects the usual
 * aliases `s` (course_steps) and `ch` (course_chapters).
 */
export const countsInProgress = (step: { optional: boolean }): boolean => !step.optional;
export const COUNTED_STEP: SQL = sql.raw("(s.hidden_at IS NULL AND NOT ch.optional)");

export const percent = (done: number, total: number) => (total ? Math.round((100 * done) / total) : 0);

export function courseProgress(steps: readonly { optional: boolean; completed: boolean }[]) {
  const counted = steps.filter(countsInProgress);
  const completed = counted.filter((s) => s.completed).length;
  return { total: counted.length, completed, percent: percent(completed, counted.length) };
}

/** Steps in course order → one entry per chapter that has steps. */
export function chapterProgress<S extends { chapterId: string; optional: boolean; completed: boolean }>(
  steps: readonly S[]
) {
  const chapters: { id: string; optional: boolean; steps: S[]; completed: number; done: boolean }[] = [];
  for (const s of steps) {
    let ch = chapters.at(-1);
    if (ch?.id !== s.chapterId) {
      chapters.push((ch = { id: s.chapterId, optional: s.optional, steps: [], completed: 0, done: false }));
    }
    ch.steps.push(s);
    if (s.completed) ch.completed++;
    ch.done = ch.completed === ch.steps.length;
  }
  return chapters;
}

/** For steps in course order: is each one locked? */
export function lockedSteps(
  steps: readonly { chapterId: string; optional: boolean; completed: boolean; pastDue: boolean }[],
  sequential: boolean
): boolean[] {
  let courseBlocked = false;
  let blockedChapter: string | null = null;
  return steps.map((s) => {
    const locked = sequential && (courseBlocked || blockedChapter === s.chapterId);
    // A step past its deadline takes no more answers, so waiting for it to
    // be "completed" would lock the rest of the course for good.
    if (!s.completed && !s.pastDue) {
      if (countsInProgress(s)) courseBlocked = true;
      else blockedChapter = s.chapterId;
    }
    return locked;
  });
}
