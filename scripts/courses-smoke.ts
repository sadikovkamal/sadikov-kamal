// Phase 5 course builder, against a real DB (no R2, no Telegram):
//   - build a course: 2 chapters, 3 stages, 10 steps of all four kinds,
//     bank steps inserted after a text step
//   - reorder renumbers 0..n-1, stale/foreign orders refused
//   - CHECK constraint rejects mismatched step rows
//   - a problem/test used by a step can't be deleted (friendly error,
//     FK RESTRICT behind it); list rows show the course count
//   - owner isolation: another teacher can't read or modify
//   - settings, publish, enroll/remove, point due date, hide, delete
//   - course invite redemption enrolls; group removal unenrolls
//   - YouTube URL validation
// Throwaway rows are deleted in `finally`.
//
// Run: NODE_OPTIONS=--conditions=react-server npx tsx scripts/courses-smoke.ts

import "../src/db/load-env";

import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "../src/db";
import {
  ageCategories,
  auditLog,
  courseEnrollments,
  courses,
  courseSteps,
  methods,
  problems,
  sources,
  students,
  testQuestions,
  topics,
  users,
} from "../src/db/schema";
import { createProblemTx, deleteProblemTx, ProblemRuleError } from "../src/lib/problems/mutations";
import { createTestTx, deleteTestTx } from "../src/lib/tests/mutations";
import { TestRuleError } from "../src/lib/tests/validate";
import { listProblems } from "../src/lib/problems/queries";
import { listTests } from "../src/lib/tests/queries";
import {
  addNode,
  addSteps,
  copyCourse,
  createCourse,
  CourseRuleError,
  deleteNode,
  enrollStudents,
  renameNode,
  reorderChildren,
  setPointDueDate,
  setStepHidden,
  unenrollStudent,
  updateCourse,
  updateStep,
} from "../src/lib/courses/mutations";
import { getCourseTree, listCourses, listEnrollments } from "../src/lib/courses/queries";
import { parseYouTubeId } from "../src/lib/courses/youtube";
import { fromDueInput, toDueInput } from "../src/lib/courses/due";
import { addStudent, createInvite, redeemInvite, removeStudent } from "../src/lib/students/mutations";
import { listActiveInvites } from "../src/lib/students/queries";
import { createAgeCategory, createSource, createTopic } from "../src/lib/taxonomy/mutations";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

async function rejects(fn: () => Promise<unknown>, label: string, check?: (e: unknown) => boolean) {
  try {
    await fn();
  } catch (e) {
    if (check) assert(check(e), `${label}: wrong error ${e}`);
    return;
  }
  throw new Error(`expected rejection: ${label}`);
}

const TAG = Date.now();

async function makeTeacher(n: number) {
  const [u] = await db
    .insert(users)
    .values({
      email: `courses-smoke-${n}-${TAG}@local.test`,
      passwordHash: "!unusable",
      fullName: `Courses smoke ${n}`,
      isTeacher: true,
    })
    .returning({ id: users.id });
  const id = u!.id;
  const topicId = await createTopic({ name: `T${n}`, parentId: null, description: null }, id);
  const sourceId = await createSource(
    { name: `S${n}`, parentId: null, logoStorageKey: null, description: null },
    id
  );
  const ageId = await createAgeCategory({ name: `A${n}`, description: null }, id);
  const problem = async (body: string) =>
    (await createProblemTx({ bodyMd: body, sourceId, topicIds: [topicId], ageCategoryIds: [ageId] }, id)).id;
  const test = async (body: string) =>
    (
      await createTestTx(
        {
          kind: "closed",
          bodyMd: body,
          topicIds: [topicId],
          ageCategoryIds: [ageId],
          options: [
            { bodyMd: "1", isCorrect: true },
            { bodyMd: "2", isCorrect: false },
          ],
        },
        id
      )
    ).id;
  return { id, problem, test };
}

const stepIdsOf = async (pointId: string) =>
  (
    await db
      .select({ id: courseSteps.id, position: courseSteps.position, kind: courseSteps.kind })
      .from(courseSteps)
      .where(eq(courseSteps.pointId, pointId))
      .orderBy(courseSteps.position)
  );

async function main() {
  const teacherIds: string[] = [];
  const tgIds: number[] = [];
  try {
    const A = await makeTeacher(1);
    const B = await makeTeacher(2);
    teacherIds.push(A.id, B.id);
    const [p1, p2, p3] = [await A.problem("Masala 1 $x$"), await A.problem("Masala 2"), await A.problem("Masala 3")];
    const [t1, t2] = [await A.test("Test 1"), await A.test("Test 2")];
    const bProblem = await B.problem("B masalasi");

    // ---- [1] build: 2 chapters, 3 stages, 10 steps -----------------------
    const c = await createCourse(A.id, "Algebra asoslari");
    const ch1 = await addNode(A.id, "chapter", c, "1-bob");
    const ch2 = await addNode(A.id, "chapter", c, "2-bob");
    const st1 = await addNode(A.id, "stage", ch1, "Stage 1.1");
    const st2 = await addNode(A.id, "stage", ch1, "Stage 1.2");
    const st3 = await addNode(A.id, "stage", ch2, "Stage 2.1");
    const pt1 = await addNode(A.id, "point", st1, "Point A");
    const pt2 = await addNode(A.id, "point", st2, "Point B");
    const pt3 = await addNode(A.id, "point", st3, "Point C");
    const video = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
    const [txt1] = await addSteps(A.id, pt1, null, [{ kind: "text", bodyMd: "Kirish $a^2$" }]);
    await addSteps(A.id, pt1, null, [{ kind: "video", videoUrl: video }]);
    // "+" under the text step: two bank items land right after it, in order.
    await addSteps(A.id, pt1, txt1!, [
      { kind: "problem", problemId: p1 },
      { kind: "test", testQuestionId: t1 },
    ]);
    const order1 = await stepIdsOf(pt1);
    assert(
      order1.map((s) => s.kind).join() === "text,problem,test,video" &&
        order1.map((s) => s.position).join() === "0,1,2,3",
      `insert after text step (${order1.map((s) => `${s.kind}@${s.position}`)})`
    );
    await addSteps(A.id, pt2, null, [
      { kind: "text", bodyMd: "Nazariya" },
      { kind: "problem", problemId: p2 },
      { kind: "test", testQuestionId: t2 },
    ]);
    await addSteps(A.id, pt3, null, [
      { kind: "problem", problemId: p3 },
      { kind: "video", videoUrl: "https://www.youtube.com/watch?v=aqz-KE-bpKQ" },
      { kind: "text", bodyMd: "Xulosa" },
    ]);
    const tree = await getCourseTree(A.id, c);
    assert(tree, "tree");
    const all = tree.chapters.flatMap((x) => x.stages.flatMap((s) => s.points.flatMap((p) => p.steps)));
    assert(tree.chapters.length === 2 && tree.chapters.flatMap((x) => x.stages).length === 3, "2 chapters, 3 stages");
    assert(all.length === 10, `10 steps (${all.length})`);
    assert(new Set(all.map((s) => s.kind)).size === 4, "all four kinds");
    const pStep = all.find((s) => s.problemId === p1)!;
    assert(pStep.problem?.bodyMd === "Masala 1 $x$" && pStep.maxPoints === 5, "problem step links bank row");
    assert(all.find((s) => s.testQuestionId === t1)!.maxPoints === 1, "test step default 1 point");
    await rejects(() => addSteps(A.id, pt1, null, [{ kind: "problem", problemId: bProblem }]), "foreign problem", (e) => e instanceof CourseRuleError);
    console.log("[1] built 2 chapters / 3 stages / 10 steps; insert-after-text ok");

    // ---- [2] reorder ------------------------------------------------------
    const ids1 = order1.map((s) => s.id);
    await reorderChildren(A.id, "point", pt1, [ids1[3]!, ids1[0]!, ids1[2]!, ids1[1]!]);
    const re = await stepIdsOf(pt1);
    assert(re.map((s) => s.id).join() === [ids1[3], ids1[0], ids1[2], ids1[1]].join(), "steps reordered");
    assert(re.map((s) => s.position).join() === "0,1,2,3", "positions renumbered 0..n-1");
    await reorderChildren(A.id, "course", c, [ch2, ch1]);
    assert((await getCourseTree(A.id, c))!.chapters[0]!.id === ch2, "chapters reordered");
    await rejects(() => reorderChildren(A.id, "point", pt1, ids1.slice(0, 3)), "missing id", (e) => e instanceof CourseRuleError);
    await rejects(() => reorderChildren(A.id, "point", pt1, [...ids1.slice(0, 3), ids1[0]!]), "duplicate id");
    await rejects(() => reorderChildren(A.id, "point", pt2, ids1), "ids of another point");
    console.log("[2] reorder renumbers; stale lists refused");

    // ---- [3] CHECK constraint ---------------------------------------------
    const bad = async (row: Record<string, unknown>) =>
      rejects(
        () => db.insert(courseSteps).values({ pointId: pt1, position: 9, ...row } as typeof courseSteps.$inferInsert),
        `check ${JSON.stringify(row)}`,
        (e) => String((e as { cause?: unknown }).cause ?? e).includes("course_steps_kind_check")
      );
    await bad({ kind: "text" });
    await bad({ kind: "text", bodyMd: "x", problemId: p1 });
    await bad({ kind: "problem", bodyMd: "x", maxPoints: 1 });
    await bad({ kind: "problem", problemId: p1 }); // no max_points
    await bad({ kind: "test", testQuestionId: t1, videoUrl: video, maxPoints: 1 });
    await bad({ kind: "video", videoUrl: video, maxPoints: 3 });
    console.log("[3] CHECK rejects mismatched step rows");

    // ---- [4] RESTRICT + friendly error + usage badge ------------------------
    await rejects(() => deleteProblemTx(p1, A.id), "used problem", (e) => e instanceof ProblemRuleError && /1 ta kursda/.test((e as Error).message));
    await rejects(() => deleteTestTx(t1, A.id), "used test", (e) => e instanceof TestRuleError && /kursda/.test((e as Error).message));
    await rejects(
      () => db.delete(problems).where(eq(problems.id, p1)),
      "FK restrict on raw delete",
      (e) => /foreign key|violates/i.test(String((e as { cause?: unknown }).cause ?? e))
    );
    const c2 = await createCourse(A.id, "Ikkinchi kurs");
    const c2pt = await addNode(A.id, "point", await addNode(A.id, "stage", await addNode(A.id, "chapter", c2, "b"), "s"), "p");
    await addSteps(A.id, c2pt, null, [{ kind: "problem", problemId: p1 }]);
    const plist = await listProblems(A.id, {}, { field: "createdAt", direction: "desc" }, 1, 10);
    assert(plist.rows.find((r) => r.id === p1)?.courseCount === 2, "problem used in 2 courses");
    assert(plist.rows.find((r) => r.id === p2)?.courseCount === 1, "p2 in 1 course");
    const tlist = await listTests(A.id, {}, 1, 10);
    assert(tlist.rows.find((r) => r.id === t1)?.courseCount === 1, "test used in 1 course");
    const free = await A.problem("bo'sh");
    await deleteProblemTx(free, A.id);
    console.log("[4] used problem/test can't be deleted; course counts");

    // ---- [5] owner isolation --------------------------------------------------
    assert((await getCourseTree(B.id, c)) === null, "B can't read A's course");
    assert(!(await listCourses(B.id)).some((x) => x.id === c), "B's list excludes A's course");
    const isRule = (e: unknown) => e instanceof CourseRuleError;
    await rejects(() => addNode(B.id, "chapter", c, "hack"), "B add chapter", isRule);
    await rejects(() => renameNode(B.id, "stage", st1, "hack"), "B rename", isRule);
    await rejects(() => deleteNode(B.id, "point", pt1), "B delete", isRule);
    await rejects(() => reorderChildren(B.id, "course", c, [ch1, ch2]), "B reorder", isRule);
    await rejects(() => addSteps(B.id, pt1, null, [{ kind: "text", bodyMd: "x" }]), "B add step", isRule);
    await rejects(() => updateStep(B.id, txt1!, { bodyMd: "hack" }), "B edit step", isRule);
    await rejects(() => updateCourse(B.id, c, { status: "archived" }), "B archive", isRule);
    await rejects(() => setPointDueDate(B.id, pt1, new Date()), "B due date", isRule);
    await rejects(() => createInvite(B.id, { days: 1, maxUses: 1, courseId: c }), "B course invite");
    const [stillA] = await db.select().from(courses).where(eq(courses.id, c));
    assert(stillA!.status === "draft", "A's course untouched");
    console.log("[5] owner isolation");

    // ---- [6] settings, steps, due dates, hide, delete -----------------------
    await updateCourse(A.id, c, {
      title: "Algebra",
      descriptionMd: "Tavsif",
      sequentialUnlock: true,
      solutionVisibility: "after_submit",
      maxAttempts: 3,
    });
    await renameNode(A.id, "point", pt1, "Point A'");
    await updateStep(A.id, txt1!, { bodyMd: "Yangi matn", maxPoints: 99 });
    await updateStep(A.id, pStep.id, { maxPoints: 10, dueAt: new Date("2027-01-01T10:00:00Z"), bodyMd: "ignored" });
    const due = fromDueInput("2027-02-01T09:30")!;
    assert(due.toISOString() === "2027-02-01T04:30:00.000Z" && toDueInput(due) === "2027-02-01T09:30", "Tashkent due input");
    assert(fromDueInput("") === null && fromDueInput("bad") === undefined, "due input edge cases");
    assert((await setPointDueDate(A.id, pt1, due)) === 2, "point due date sets the 2 graded steps");
    await setStepHidden(A.id, txt1!, true);
    let t = (await getCourseTree(A.id, c))!;
    const steps1 = t.chapters.flatMap((x) => x.stages.flatMap((s) => s.points)).find((p) => p.id === pt1)!.steps;
    const txt = steps1.find((s) => s.id === txt1)!;
    assert(t.course.sequentialUnlock && t.course.maxAttempts === 3 && t.course.solutionVisibility === "after_submit", "settings saved");
    assert(txt.bodyMd === "Yangi matn" && txt.maxPoints === null && txt.hiddenAt, "text step: body saved, points ignored, hidden");
    const graded = steps1.filter((s) => s.kind === "problem" || s.kind === "test");
    assert(graded.every((s) => s.dueAt?.getTime() === due.getTime()), "graded steps share the due date");
    assert(steps1.filter((s) => s.kind === "video").every((s) => s.dueAt === null), "video has no due date");
    assert(graded.find((s) => s.kind === "problem")!.maxPoints === 10, "problem max points");
    assert((await deleteNode(A.id, "step", txt1!)) === "deleted", "step without submissions is deleted");
    assert((await deleteNode(A.id, "stage", st2)) === "deleted", "stage deleted with its subtree");
    t = (await getCourseTree(A.id, c))!;
    assert(t.chapters.flatMap((x) => x.stages).length === 2, "2 stages left");
    console.log("[6] settings, step edits, point due date, hide, delete");

    // ---- [7] publish + enroll + remove ---------------------------------------
    const tg = (n: number) => 8_000_000_000_000 + (TAG % 1_000_000_000) * 100 + n;
    tgIds.push(tg(1), tg(2), tg(3), tg(4));
    await updateCourse(A.id, c, { status: "published" });
    const s1 = await addStudent(A.id, { telegramId: tg(1), fullName: "Ali" });
    const s2 = await addStudent(A.id, { telegramId: tg(2), fullName: "Vali" });
    const sB = await addStudent(B.id, { telegramId: tg(3), fullName: "B o'quvchisi" });
    await enrollStudents(A.id, c, [s1, s2]);
    await enrollStudents(A.id, c, [s1]); // idempotent
    assert((await listEnrollments(A.id, c)).map((e) => e.fullName).join() === "Ali,Vali", "2 enrolled");
    await rejects(() => enrollStudents(A.id, c, [sB]), "student of another teacher", isRule);
    await rejects(() => enrollStudents(B.id, c, [sB]), "B enrolls into A's course", isRule);
    assert((await listEnrollments(B.id, c)).length === 0, "B can't list A's enrollments");
    await unenrollStudent(A.id, c, s2);
    assert((await listEnrollments(A.id, c)).map((e) => e.id).join() === s1, "Vali removed");
    await rejects(() => unenrollStudent(A.id, c, s2), "double remove", isRule);
    await enrollStudents(A.id, c, [s2]);
    assert((await listEnrollments(A.id, c)).length === 2, "re-enroll");
    const listed = (await listCourses(A.id)).find((x) => x.id === c)!;
    assert(listed.status === "published" && listed.studentCount === 2 && listed.stepCount === 6, `list counts ${JSON.stringify(listed)}`);
    // Leaving the teacher's group also leaves their courses.
    await removeStudent(A.id, s2);
    assert((await listEnrollments(A.id, c)).length === 1, "group removal unenrolls");
    console.log("[7] publish, enroll, remove, group removal");

    // ---- [8] course invite ----------------------------------------------------
    const token = await createInvite(A.id, { days: 1, maxUses: 5, courseId: c });
    assert((await listActiveInvites(A.id, c)).some((i) => i.token === token), "listed on the course");
    assert(!(await listActiveInvites(A.id)).some((i) => i.token === token), "not listed as group invite");
    const r = await redeemInvite(token, { id: tg(4), first_name: "Yangi" });
    assert(r.ok && r.joined, "new student joins via course invite");
    const enrolledIds = (await listEnrollments(A.id, c)).map((e) => e.id);
    assert(enrolledIds.includes(r.studentId), "course invite enrolls");
    const again = await redeemInvite(token, { id: tg(4), first_name: "Yangi" });
    assert(again.ok && !again.joined, "re-open is idempotent");
    // An existing group member not yet in the course gets enrolled too.
    const c3 = await createCourse(A.id, "Uchinchi");
    const tok3 = await createInvite(A.id, { days: 1, maxUses: 5, courseId: c3 });
    const r3 = await redeemInvite(tok3, { id: tg(1), first_name: "Ali" });
    assert(r3.ok && (await listEnrollments(A.id, c3)).map((e) => e.id).join() === s1, "member enrolled via course invite");
    // A group invite enrolls in nothing.
    const g = await createInvite(A.id, { days: 1, maxUses: 5 });
    await redeemInvite(g, { id: tg(3), first_name: "B" });
    const extra = await db
      .select()
      .from(courseEnrollments)
      .where(and(eq(courseEnrollments.studentId, sB), isNull(courseEnrollments.removedAt)));
    assert(extra.length === 0, "group invite enrolls nowhere");
    console.log("[8] course invite redemption enrolls");

    // ---- [9] YouTube URL validation -----------------------------------------
    const ok = [
      ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s", "dQw4w9WgXcQ"],
      ["https://youtu.be/dQw4w9WgXcQ?si=abc", "dQw4w9WgXcQ"],
      ["https://m.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"],
      ["https://www.youtube.com/shorts/aqz-KE-bpKQ", "aqz-KE-bpKQ"],
      ["https://www.youtube.com/embed/aqz-KE-bpKQ", "aqz-KE-bpKQ"],
      ["https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ", "aqz-KE-bpKQ"],
      [" https://www.youtube.com/live/aqz-KE-bpKQ ", "aqz-KE-bpKQ"],
    ];
    for (const [url, id] of ok) assert(parseYouTubeId(url!) === id, `valid ${url}`);
    for (const url of [
      "",
      "not a url",
      "https://vimeo.com/123",
      "https://www.youtube.com/watch?v=short",
      "https://evil.com/watch?v=dQw4w9WgXcQ",
      "https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ",
      "javascript:alert(1)//youtu.be/dQw4w9WgXcQ",
      "https://www.youtube.com/channel/dQw4w9WgXcQ",
    ]) {
      assert(parseYouTubeId(url) === null, `invalid ${url}`);
    }
    console.log("[9] YouTube URL validation");

    // ---- [10] copy course (5.1.2) -------------------------------------------
    const shape = (t: NonNullable<Awaited<ReturnType<typeof getCourseTree>>>, all: boolean) =>
      JSON.stringify(
        t.chapters.map((ch) => [
          ch.title,
          ch.stages.map((st) => [
            st.title,
            st.points.map((p) => [
              p.title,
              p.steps
                .filter((x) => all || !x.hiddenAt)
                .map((x) => [x.kind, x.problemId ?? x.testQuestionId ?? x.bodyMd ?? x.videoUrl, x.maxPoints]),
            ]),
          ]),
        ])
      );
    const orig = (await getCourseTree(A.id, c))!;
    const cp = await copyCourse(A.id, c);
    const copied = (await getCourseTree(A.id, cp))!;
    assert(copied.course.title === `${orig.course.title} (nusxa)` && copied.course.status === "draft", "draft named (nusxa)");
    assert(copied.course.sequentialUnlock === orig.course.sequentialUnlock && copied.course.maxAttempts === orig.course.maxAttempts, "settings copied");
    assert(shape(copied, true) === shape(orig, false), "same tree, hidden steps left out");
    const copiedSteps = copied.chapters.flatMap((ch) => ch.stages.flatMap((st) => st.points.flatMap((p) => p.steps)));
    assert(copiedSteps.length > 0 && copiedSteps.every((x) => x.dueAt === null && !x.hiddenAt), "no deadlines, nothing hidden");
    assert((await listEnrollments(A.id, cp)).length === 0, "no students copied");
    let foreignCopy = false;
    try {
      await copyCourse(B.id, c);
    } catch (e) {
      foreignCopy = e instanceof CourseRuleError;
    }
    assert(foreignCopy, "another teacher can't copy it");
    console.log("[10] copy course: tree + settings, no students/deadlines/hidden steps");
  } finally {
    if (teacherIds.length) {
      await db.delete(auditLog).where(inArray(auditLog.actorId, teacherIds));
      await db.delete(courses).where(inArray(courses.ownerId, teacherIds));
      await db.delete(problems).where(inArray(problems.createdBy, teacherIds));
      await db.delete(testQuestions).where(inArray(testQuestions.ownerId, teacherIds));
      await db.delete(topics).where(inArray(topics.ownerId, teacherIds));
      await db.delete(sources).where(inArray(sources.ownerId, teacherIds));
      await db.delete(methods).where(inArray(methods.ownerId, teacherIds));
      await db.delete(ageCategories).where(inArray(ageCategories.ownerId, teacherIds));
      await db.delete(users).where(inArray(users.id, teacherIds));
    }
    if (tgIds.length) await db.delete(students).where(inArray(students.telegramId, tgIds));
  }
  console.log("\nCourses smoke: PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error("Courses smoke FAILED:", e);
  process.exit(1);
});
