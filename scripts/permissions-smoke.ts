// Permission matrix (roadmap 9.1.2): web pages / API routes × guest, the
// admin (owner) and a leftover non-admin account; Mini App routes × no
// auth, the student, a stranger and the student's mentor. HTTP against
// the running dev server, so the proxy, layouts and route handlers are
// all in play.
//
// Requires: `npm run dev` at $SMOKE_BASE_URL (default http://localhost:3001).
// Mini App rows need SMOKE_TG_BOT_TOKEN = the dev server's TELEGRAM_BOT_TOKEN;
// without it they are skipped.
//
// Run: NODE_OPTIONS=--conditions=react-server npx tsx scripts/permissions-smoke.ts

import "../src/db/load-env";

import { createHmac } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db } from "../src/db";
import {
  ageCategories,
  courseEnrollments,
  courses,
  exams,
  problems,
  rateLimits,
  sources,
  students,
  testQuestions,
  topics,
  users,
} from "../src/db/schema";
import { createSession, invalidateSession } from "../src/lib/auth/sessions";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth/tokens";
import { createProblemTx } from "../src/lib/problems/mutations";
import { createTestTx } from "../src/lib/tests/mutations";
import { createExam } from "../src/lib/exams/admin";
import { addNode, addSteps, createCourse, enrollStudents, updateCourse } from "../src/lib/courses/mutations";
import { addStudent, ensureStudent } from "../src/lib/students/mutations";
import { createAgeCategory, createSource, createTopic } from "../src/lib/taxonomy/mutations";

const BASE = process.env.SMOKE_BASE_URL ?? "http://localhost:3001";
const TG_TOKEN = process.env.SMOKE_TG_BOT_TOKEN;
const TAG = Date.now();
const tg = (n: number) => 7_300_000_000_000 + (TAG % 1_000_000_000) * 100 + n;

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

/** What a response amounts to, seen through Next's streamed redirects / 404s. */
type Outcome = { kind: "ok" } | { kind: "status"; status: number } | { kind: "redirect"; to: string } | { kind: "notFound" };

async function fetchRetry(url: string, init: RequestInit): Promise<Response> {
  for (let i = 0; ; i++) {
    try {
      return await fetch(url, init);
    } catch (e) {
      // The dev server restarts itself when it nears its memory limit.
      if (i >= 4) throw e;
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

async function outcome(path: string, headers: Record<string, string>): Promise<Outcome> {
  const r = await fetchRetry(`${BASE}${path}`, { headers, redirect: "manual" });
  if (r.status >= 300 && r.status < 400) return { kind: "redirect", to: r.headers.get("location") ?? "" };
  if (r.status !== 200) {
    await r.arrayBuffer();
    return r.status === 404 ? { kind: "notFound" } : { kind: "status", status: r.status };
  }
  const type = r.headers.get("content-type") ?? "";
  if (!type.includes("html")) {
    await r.arrayBuffer();
    return { kind: "ok" };
  }
  // Pages stream (admin/loading.tsx), so a redirect()/notFound() thrown
  // after the shell is flushed arrives as a 200 carrying Next's markers.
  const body = await r.text();
  const redirect = /NEXT_REDIRECT;(?:replace|push);([^;]+);/.exec(body);
  if (redirect) return { kind: "redirect", to: redirect[1]! };
  if (body.includes("NEXT_HTTP_ERROR_FALLBACK;404")) return { kind: "notFound" };
  return { kind: "ok" };
}

type Expect = "ok" | "login" | "home" | "deny" | 401 | 403;

function matches(o: Outcome, e: Expect): boolean {
  switch (e) {
    case "ok":
      return o.kind === "ok";
    case "login":
      return (o.kind === "redirect" && o.to.includes("/login")) || (o.kind === "status" && o.status === 401);
    case "home":
      return o.kind === "redirect" && !o.to.includes("/login");
    case "deny":
      return o.kind === "notFound" || (o.kind === "status" && (o.status === 403 || o.status === 404));
    default:
      return o.kind === "status" && o.status === e;
  }
}

function initData(telegramId: number): string {
  const fields: Record<string, string> = {
    auth_date: String(Math.floor(Date.now() / 1000)),
    user: JSON.stringify({ id: telegramId, first_name: "Perm" }),
  };
  const dcs = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(TG_TOKEN!).digest();
  const hash = createHmac("sha256", secret).update(dcs).digest("hex");
  return new URLSearchParams({ ...fields, hash }).toString();
}

async function main() {
  const userIds: string[] = [];
  const tgIds: number[] = [];
  const tokens: string[] = [];
  const made: { exam?: string; course?: string; problem?: string; test?: string } = {};
  let failures = 0;
  let checks = 0;
  try {
    // ---- fixtures, owned by the platform's one admin ----------------------
    const [adminRow] = await db.select({ id: users.id }).from(users).where(eq(users.isAdmin, true));
    assert(adminRow, "seeded admin missing — run npm run db:seed");
    const A = adminRow.id;
    const [plain] = await db
      .insert(users)
      .values({ email: `perm-smoke-${TAG}@local.test`, passwordHash: "!unusable", fullName: "Perm smoke" })
      .returning({ id: users.id });
    userIds.push(plain!.id);
    const tax = {
      topicIds: [await createTopic({ name: `Perm ${TAG}`, parentId: null, description: null }, A)],
      ageCategoryIds: [await createAgeCategory({ name: `Perm ${TAG}`, description: null }, A)],
    };
    const sourceId = await createSource({ name: `Perm ${TAG}`, parentId: null, logoStorageKey: null, description: null }, A);
    const problem = await createProblemTx({ bodyMd: "Perm masala", sourceId, ...tax }, A);
    made.problem = problem.id;
    const [problemRow] = await db.select({ code: problems.code }).from(problems).where(eq(problems.id, problem.id));
    const test = await createTestTx(
      { kind: "closed", bodyMd: "?", options: [{ bodyMd: "a", isCorrect: true }, { bodyMd: "b", isCorrect: false }] },
      A
    );
    made.test = test.id;
    const exam = await createExam(A, "test");
    made.exam = exam;
    const C = await createCourse(A, "Perm kursi");
    made.course = C;
    const point = await addNode(A, "point", await addNode(A, "stage", await addNode(A, "chapter", C, "1"), "s"), "p");
    const [step] = await addSteps(A, point, null, [{ kind: "problem", problemId: problem.id }]);
    await updateCourse(A, C, { status: "published", sequentialUnlock: false });
    const [s1, stranger, mentor] = [tg(11), tg(12), tg(13)];
    tgIds.push(s1, stranger, mentor);
    const S1 = await addStudent(A, { telegramId: s1, fullName: "Ali" });
    await enrollStudents(A, C, [S1]);
    const M1 = await ensureStudent({ id: mentor, first_name: "Ustoz" });
    await db.update(courseEnrollments).set({ mentorId: M1 }).where(eq(courseEnrollments.studentId, S1));

    const cookie = async (userId: string) => {
      const { token } = await createSession(userId);
      tokens.push(token);
      return { cookie: `${SESSION_COOKIE_NAME}=${signSessionToken(token)}` };
    };
    const web = { guest: {}, admin: await cookie(A), plain: await cookie(plain!.id) };

    async function check(label: string, path: string, headers: Record<string, string>, expect: Expect) {
      checks++;
      const o = await outcome(path, headers);
      if (!matches(o, expect)) {
        failures++;
        console.log(`  ✗ ${label} ${path}: expected ${expect}, got ${JSON.stringify(o)}`);
      }
    }

    // ---- web: path × (guest, admin, leftover non-admin) --------------------------------
    type Row = [path: string, guest: Expect, admin: Expect, plain: Expect];
    const pages = [
      "/admin",
      "/admin/audit",
      "/admin/orders",
      "/admin/promo-codes",
      "/admin/settings",
      "/admin/courses",
      "/admin/courses/import",
      `/admin/courses/${C}`,
      `/admin/courses/${C}/gradebook`,
      `/admin/courses/${C}/students`,
      `/admin/courses/${C}/settings`,
      `/admin/courses/${C}/preview`,
      "/admin/students",
      `/admin/students/${S1}`,
      "/admin/problems",
      `/admin/problems/${problemRow!.code}`,
      `/admin/tests/${test.code}`,
      "/admin/exams",
      `/admin/exams/${exam}`,
      `/admin/exams/${exam}/results`,
      "/admin/topics",
    ];
    const W: Row[] = [
      ...pages.map((p): Row => [p, "login", "ok", "home"]),
      ["/api/tests-import-template", "login", "ok", "home"],
      ["/api/topics-import-template", "login", "ok", "home"],
      [`/api/admin/courses/${C}/export`, "login", "ok", 403],
      // Gone with the teachers.
      ["/admin/teachers", "login", "deny", "deny"],
      ["/admin/platform", "login", "deny", "deny"],
      ["/admin/submissions", "login", "deny", "deny"],
      ["/api/cron/due-reminders", 401, 401, 401],
      ["/api/cron/mentor-digest", 401, 401, 401],
      ["/api/cron/exams", 401, 401, 401],
    ];
    for (const [path, ...exp] of W) {
      const roles = ["guest", "admin", "plain"] as const;
      for (let i = 0; i < roles.length; i++) await check(roles[i]!, path, web[roles[i]!], exp[i]!);
    }
    console.log(`[1] web: ${W.length} paths × 3 roles`);

    // ---- Mini App: path × (none, student, stranger, mentor)
    if (!TG_TOKEN) {
      console.log("[2] Mini App rows SKIPPED (set SMOKE_TG_BOT_TOKEN to the dev server's bot token)");
    } else {
      const tma = (id: number) => ({ authorization: `tma ${initData(id)}` });
      const mini = { none: {}, student: tma(s1), stranger: tma(stranger), mentor: tma(mentor) };
      type MRow = [path: string, none: Expect, student: Expect, stranger: Expect, mentor: Expect];
      const mentee = `/api/tg/mentor/${S1}/${C}`;
      const M: MRow[] = [
        ["/api/tg/me", 401, "ok", "ok", "ok"],
        ["/api/tg/shop", 401, "ok", "ok", "ok"],
        ["/api/tg/student/courses", 401, "ok", "ok", "ok"],
        [`/api/tg/student/courses/${C}`, 401, "ok", "deny", "deny"],
        [`/api/tg/student/steps/${step}`, 401, "ok", "deny", "deny"],
        ["/api/tg/student/grades", 401, "ok", "ok", "ok"],
        ["/api/tg/mentor", 401, "ok", "ok", "ok"],
        ["/api/tg/home", 401, "ok", "ok", "ok"],
        ["/api/tg/exams", 401, "ok", "ok", "ok"],
        ["/api/tg/bank", 401, "ok", "ok", "ok"],
        ["/api/tg/bank?kind=test", 401, "ok", "ok", "ok"],
        ["/api/tg/ranking", 401, "ok", "ok", "ok"],
        ["/api/tg/profile", 401, "ok", "ok", "ok"],
        // Private items and a draft exam are nobody's business.
        [`/api/tg/bank/${problemRow!.code}`, 401, "deny", "deny", "deny"],
        [`/api/tg/bank/${test.code}`, 401, "deny", "deny", "deny"],
        [`/api/tg/exams/${exam}`, 401, "deny", "deny", "deny"],
        [`/api/tg/exams/${exam}/ranking`, 401, "deny", "deny", "deny"],
        // The student must not reach their own answers this way.
        [mentee, 401, "deny", "deny", "ok"],
        [`${mentee}/${step}`, 401, "deny", "deny", "ok"],
      ];
      for (const [path, ...exp] of M) {
        const roles = ["none", "student", "stranger", "mentor"] as const;
        for (let i = 0; i < roles.length; i++) await check(`tg:${roles[i]}`, path, mini[roles[i]!], exp[i]!);
      }
      console.log(`[2] Mini App: ${M.length} paths × 4 roles`);
    }

    assert(failures === 0, `${failures} of ${checks} permission checks failed (see ✗ above)`);
    console.log(`[3] all ${checks} checks match the matrix`);
  } finally {
    if (tgIds.length) {
      const sids = (await db.select({ id: students.id }).from(students).where(inArray(students.telegramId, tgIds))).map((r) => r.id);
      await db.delete(rateLimits).where(
        inArray(rateLimits.key, [...tgIds.map((t) => `api:tg${t}`), ...sids.map((id) => `answer:${id}`)])
      );
      await db.delete(students).where(inArray(students.telegramId, tgIds)); // cascades submissions
    }
    // The admin is a real (seeded) account: delete only what was made here.
    for (const t of tokens) await invalidateSession(t);
    if (made.course) await db.delete(courses).where(eq(courses.id, made.course));
    if (made.problem) await db.delete(problems).where(eq(problems.id, made.problem));
    if (made.exam) await db.delete(exams).where(eq(exams.id, made.exam));
    if (made.test) await db.delete(testQuestions).where(eq(testQuestions.id, made.test));
    await db.delete(topics).where(eq(topics.name, `Perm ${TAG}`));
    await db.delete(sources).where(eq(sources.name, `Perm ${TAG}`));
    await db.delete(ageCategories).where(eq(ageCategories.name, `Perm ${TAG}`));
    if (userIds.length) await db.delete(users).where(inArray(users.id, userIds));
  }
  console.log("\nPermissions smoke: PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
