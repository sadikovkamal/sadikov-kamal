// The one-page course editor, against a real DB (no R2, no Telegram):
//   - every edit gives the same course in the browser (applyOp) and in the
//     database (applyDocOp), and repeating it changes nothing
//   - client-made ids, placed adds, moves across parents
//   - other courses / other owners refused; results keep a step from deletion
//   - lesson markdown survives the visual editor, or is left to the source one
// Throwaway rows are deleted in `finally`.
//
// Run: NODE_OPTIONS=--conditions=react-server npx tsx scripts/course-doc-smoke.ts

import "../src/db/load-env";

import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db } from "../src/db";
import { coursePoints, courses, students, submissions, testQuestions, users } from "../src/db/schema";
import { docToMarkdown, toVisual } from "../src/components/rich-editor/markdown";
import { applyOp, type CourseDocData, type DocOp, type DocStep } from "../src/lib/courses/doc";
import { applyDocOp, docOpSchema, getCourseDoc, loadBankViews } from "../src/lib/courses/doc-ops";
import { createCourse, CourseRuleError } from "../src/lib/courses/mutations";
import { createTestTx } from "../src/lib/tests/mutations";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}
async function refused(fn: () => Promise<unknown>, label: string) {
  try {
    await fn();
  } catch (e) {
    assert(e instanceof CourseRuleError, `${label}: wrong error ${e}`);
    return;
  }
  throw new Error(`expected refusal: ${label}`);
}

const TAG = Date.now();
const makeOwner = async (n: number) =>
  (
    await db
      .insert(users)
      .values({ email: `course-doc-${n}-${TAG}@local.test`, passwordHash: "!unusable", fullName: `Doc ${n}` })
      .returning({ id: users.id })
  )[0]!.id;

const step = (patch: Partial<DocStep>): DocStep => ({
  id: randomUUID(),
  kind: "text",
  bodyMd: "",
  videoUrl: null,
  bank: null,
  maxPoints: null,
  dueAt: null,
  hidden: false,
  ...patch,
});

async function main() {
  // ---- [1] lesson markdown -------------------------------------------------
  const visual = [
    "Salom **qalin** va *kursiv* $x^2$, [havola](https://a.uz), ~~x~~ `kod`",
    "## Sarlavha\n\nMatn\nikkinchi qator\n\n- a\n- b\n  1. c\n  2. d\n\n> iqtibos",
    "$$\n\\frac{1}{2}\n$$\n\n![rasm](r2:courses/a/b.png)\n\n---\n\na_b * c < 5 \\$3",
    "$$x^2$$",
  ];
  for (const md of visual) {
    const doc = toVisual(md);
    assert(doc, `visual: ${md}`);
    const once = docToMarkdown(doc);
    assert(toVisual(once) && docToMarkdown(toVisual(once)!) === once, `stable: ${md}`);
  }
  for (const md of ["| a | b |\n|---|---|\n| 1 | 2 |", "```js\nx\n```", "<b>x</b>", "- [ ] x", "a ![i](x.png) b"]) {
    assert(toVisual(md) === null, `source only: ${md}`);
  }
  console.log("[1] lesson markdown: kept whole or left to the source editor");

  const owners: string[] = [];
  let studentId: string | null = null;
  try {
    const A = await makeOwner(1);
    const B = await makeOwner(2);
    owners.push(A, B);
    const test = await createTestTx(
      { kind: "closed", bodyMd: "1+1?", options: [{ bodyMd: "2", isCorrect: true }, { bodyMd: "3", isCorrect: false }] },
      A
    );
    const bank = (await loadBankViews(A, { testIds: [test.id] })).get(test.id)!;
    assert(bank.test?.options.length === 2 && bank.test.options[0]!.isCorrect, "bank view has the key");
    assert((await loadBankViews(B, { testIds: [test.id] })).size === 0, "bank view is the owner's only");

    const courseId = await createCourse(A, "Hujjat");
    let doc: CourseDocData = (await getCourseDoc(A, courseId))!;
    const save = (op: DocOp, owner = A) => applyDocOp(owner, docOpSchema.parse(op));
    const same = async (label: string) => {
      const stored = JSON.stringify(await getCourseDoc(A, courseId));
      assert(stored === JSON.stringify(doc), `${label}\n  db:   ${stored}\n  page: ${JSON.stringify(doc)}`);
    };
    /** Apply on both sides — twice in the database, as after a lost answer. */
    const both = async (op: DocOp, repeat = true) => {
      doc = applyOp(doc, op);
      await save(op);
      await same(JSON.stringify(op));
      if (!repeat) return;
      await save(op);
      await same(`again: ${JSON.stringify(op)}`);
    };

    // ---- [2] same on the page and in the database --------------------------
    const [c1, c2, c3, s1, s2, s3, p1, p2, p3] = Array.from({ length: 9 }, () => randomUUID()) as [string, string, string, string, string, string, string, string, string];
    await both({ type: "add", level: "chapter", id: c1, parentId: courseId, after: null, title: "Bir" });
    await both({ type: "add", level: "chapter", id: c3, parentId: courseId, after: null, title: "" });
    await both({ type: "add", level: "chapter", id: c2, parentId: courseId, after: c1, title: "Ikki" });
    await both({ type: "add", level: "stage", id: s1, parentId: c1, after: null, title: "Mavzu" });
    await both({ type: "add", level: "stage", id: s2, parentId: c1, after: "start", title: "Oldingi" });
    await both({ type: "add", level: "stage", id: s3, parentId: c2, after: null, title: "Uch" });
    await both({ type: "add", level: "point", id: p1, parentId: s1, after: null, title: "P1" });
    await both({ type: "add", level: "point", id: p2, parentId: s1, after: p1, title: "P2" });
    await both({ type: "add", level: "point", id: p3, parentId: s3, after: null, title: "P3" });
    const text = step({ bodyMd: "Kirish" });
    const video = step({ kind: "video", videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
    const quiz = step({ kind: "test", bank, maxPoints: 1 });
    await both({ type: "addSteps", pointId: p1, after: null, steps: [text, quiz] });
    await both({ type: "addSteps", pointId: p1, after: "start", steps: [video] });
    await both({ type: "rename", level: "chapter", id: c1, title: "Birinchi" });
    await both({ type: "rename", level: "point", id: p2, title: "" });
    await both({ type: "chapter", id: c1, outcome: "Biladi", optional: true });
    await both({ type: "step", id: text.id, bodyMd: "Kirish $a^2$" });
    await both({ type: "step", id: quiz.id, maxPoints: 4, dueAt: "2030-01-02T03:04:00.000Z" });
    await both({ type: "due", pointId: p1, dueAt: "2031-01-02T03:04:00.000Z" });
    await both({ type: "hide", id: text.id, hidden: true });
    await both({ type: "hide", id: text.id, hidden: false });
    console.log("[2] adds, edits and repeats: page and database agree");

    // ---- [3] moves ----------------------------------------------------------
    await both({ type: "move", level: "step", id: quiz.id, parentId: p1, after: "start" });
    await both({ type: "move", level: "step", id: quiz.id, parentId: p3, after: null });
    await both({ type: "move", level: "point", id: p1, parentId: s3, after: "start" });
    await both({ type: "move", level: "stage", id: s3, parentId: c1, after: s2 });
    await both({ type: "move", level: "chapter", id: c3, parentId: courseId, after: "start" });
    const other = await createCourse(A, "Boshqa");
    const oc = randomUUID();
    await save({ type: "add", level: "chapter", id: oc, parentId: other, after: null, title: "X" });
    await refused(() => save({ type: "move", level: "stage", id: s1, parentId: oc, after: null }), "move to another course");
    await db.update(coursePoints).set({ externalId: "B1" }).where(inArray(coursePoints.id, [p1, p2]));
    await refused(() => save({ type: "move", level: "point", id: p1, parentId: s1, after: null }), "same import ID there");
    await same("after refusals");
    console.log("[3] moves keep ids across parents; another course refused");

    // ---- [4] owner isolation, bad input -------------------------------------
    for (const op of [
      { type: "add", level: "stage", id: randomUUID(), parentId: c1, after: null, title: "x" },
      { type: "add", level: "stage", id: s1, parentId: oc, after: null, title: "x" },
      { type: "rename", level: "stage", id: s1, title: "x" },
      { type: "step", id: text.id, bodyMd: "x" },
      { type: "move", level: "stage", id: s1, parentId: c2, after: null },
      { type: "addSteps", pointId: p1, after: null, steps: [step({ bodyMd: "x" })] },
    ] as DocOp[]) {
      await refused(() => save(op, B), `B: ${op.type}`);
    }
    await save({ type: "delete", level: "stage", id: s1 }, B);
    await same("B's delete changed nothing");
    assert(!docOpSchema.safeParse({ type: "step", id: text.id, videoUrl: "https://example.com" }).success, "bad video");
    assert(!docOpSchema.safeParse({ type: "step", id: text.id, maxPoints: -1 }).success, "bad points");
    assert((await getCourseDoc(B, courseId)) === null, "B can't read it");
    console.log("[4] another owner refused");

    // ---- [5] delete -----------------------------------------------------------
    const [st] = await db.insert(students).values({ telegramId: 9e9 + (TAG % 1e6), firstName: "Doc" }).returning({ id: students.id });
    studentId = st!.id;
    await db.insert(submissions).values({ studentId, stepId: quiz.id, attemptNo: 1, kind: "test", optionId: bank.test.options[0]!.id, isCorrect: true, score: 4 });
    assert((await save({ type: "delete", level: "step", id: quiz.id })) === true, "a step with results is hidden: reload");
    await refused(() => save({ type: "delete", level: "chapter", id: c1 }), "chapter with results");
    doc = applyOp(doc, { type: "hide", id: quiz.id, hidden: true });
    await same("only hidden");
    await both({ type: "delete", level: "step", id: text.id });
    await both({ type: "delete", level: "stage", id: s1 });
    await both({ type: "delete", level: "chapter", id: c3 });
    console.log("[5] deletes; results are never lost");
  } finally {
    if (studentId) {
      await db.delete(submissions).where(eq(submissions.studentId, studentId));
      await db.delete(students).where(eq(students.id, studentId));
    }
    if (owners.length) {
      await db.delete(courses).where(inArray(courses.ownerId, owners));
      await db.delete(testQuestions).where(inArray(testQuestions.ownerId, owners));
      await db.delete(users).where(inArray(users.id, owners));
    }
  }
  console.log("\nCourse doc smoke: PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error("Course doc smoke FAILED:", e);
  process.exit(1);
});
