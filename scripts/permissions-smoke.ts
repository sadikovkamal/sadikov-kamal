// Permission matrix (roadmap 9.1.2): every web page / API route group ×
// every role — guest, admin (not a teacher), teacher A (owner), teacher B
// (another tenant), and on the Mini App side the student, a foreign
// student and both teachers' Telegram accounts. HTTP against the running
// dev server, so the proxy, layouts and route handlers are all in play.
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
  courses,
  problems,
  rateLimits,
  sessions,
  sources,
  students,
  submissions,
  testQuestions,
  topics,
  users,
} from "../src/db/schema";
import { createSession } from "../src/lib/auth/sessions";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth/tokens";
import { createProblemTx } from "../src/lib/problems/mutations";
import { createTestTx } from "../src/lib/tests/mutations";
import { addNode, addSteps, createCourse, enrollStudents, updateCourse } from "../src/lib/courses/mutations";
import { addStudent } from "../src/lib/students/mutations";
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

async function makeUser(n: number, flags: { isTeacher: boolean; isAdmin: boolean }) {
  const [u] = await db
    .insert(users)
    .values({
      email: `perm-smoke-${n}-${TAG}@local.test`,
      passwordHash: "!unusable",
      fullName: `Perm smoke ${n}`,
      telegramId: flags.isTeacher ? tg(n) : null,
      ...flags,
    })
    .returning({ id: users.id });
  return u!.id;
}

async function main() {
  const userIds: string[] = [];
  const tgIds: number[] = [];
  let failures = 0;
  let checks = 0;
  try {
    // ---- fixtures: A owns everything below; B is another tenant ----------
    const A = await makeUser(1, { isTeacher: true, isAdmin: false });
    const B = await makeUser(2, { isTeacher: true, isAdmin: false });
    const ADMIN = await makeUser(3, { isTeacher: false, isAdmin: true });
    userIds.push(A, B, ADMIN);
    tgIds.push(tg(1), tg(2));
    const tax = {
      topicIds: [await createTopic({ name: "T", parentId: null, description: null }, A)],
      ageCategoryIds: [await createAgeCategory({ name: "A", description: null }, A)],
    };
    const sourceId = await createSource({ name: "S", parentId: null, logoStorageKey: null, description: null }, A);
    const problem = await createProblemTx({ bodyMd: "Perm masala", sourceId, ...tax }, A);
    const [problemRow] = await db.select({ code: problems.code }).from(problems).where(eq(problems.id, problem.id));
    const test = await createTestTx(
      { kind: "closed", bodyMd: "?", options: [{ bodyMd: "a", isCorrect: true }, { bodyMd: "b", isCorrect: false }] },
      A
    );
    const C = await createCourse(A, "Perm kursi");
    const point = await addNode(A, "point", await addNode(A, "stage", await addNode(A, "chapter", C, "1"), "s"), "p");
    const [step] = await addSteps(A, point, null, [{ kind: "problem", problemId: problem.id }]);
    await updateCourse(A, C, { status: "published", sequentialUnlock: false });
    const s1 = tg(11), s3 = tg(13);
    tgIds.push(s1, s3);
    const S1 = await addStudent(A, { telegramId: s1, fullName: "Ali" });
    await addStudent(B, { telegramId: s3, fullName: "Bek" });
    await enrollStudents(A, C, [S1]);
    const [sub] = await db
      .insert(submissions)
      .values({ stepId: step!, studentId: S1, attemptNo: 1, kind: "problem" })
      .returning({ id: submissions.id });

    const cookie = async (userId: string) => {
      const { token } = await createSession(userId);
      return { cookie: `${SESSION_COOKIE_NAME}=${signSessionToken(token)}` };
    };
    const web = { guest: {}, admin: await cookie(ADMIN), A: await cookie(A), B: await cookie(B) };

    async function check(label: string, path: string, headers: Record<string, string>, expect: Expect) {
      checks++;
      const o = await outcome(path, headers);
      if (!matches(o, expect)) {
        failures++;
        console.log(`  ✗ ${label} ${path}: expected ${expect}, got ${JSON.stringify(o)}`);
      }
    }

    // ---- web: path × (guest, admin, A, B) --------------------------------
    type Row = [path: string, guest: Expect, admin: Expect, a: Expect, b: Expect];
    const W: Row[] = [
      ["/admin", "login", "home", "ok", "ok"],
      ["/admin/platform", "login", "ok", "home", "home"],
      ["/admin/audit", "login", "ok", "home", "home"],
      ["/admin/teachers", "login", "ok", "home", "home"],
      ["/admin/courses", "login", "home", "ok", "ok"],
      [`/admin/courses/${C}`, "login", "home", "ok", "deny"],
      [`/admin/courses/${C}/gradebook`, "login", "home", "ok", "deny"],
      [`/admin/courses/${C}/students`, "login", "home", "ok", "deny"],
      [`/admin/courses/${C}/settings`, "login", "home", "ok", "deny"],
      ["/admin/submissions", "login", "home", "ok", "ok"],
      [`/admin/submissions/${sub!.id}`, "login", "home", "ok", "deny"],
      ["/admin/students", "login", "home", "ok", "ok"],
      [`/admin/students/${S1}`, "login", "home", "ok", "deny"],
      [`/admin/problems/${problemRow!.code}`, "login", "home", "ok", "deny"],
      [`/admin/tests/${test.code}`, "login", "home", "ok", "deny"],
      ["/admin/topics", "login", "home", "ok", "ok"],
      ["/api/tests-import-template", "login", "home", "ok", "ok"],
      ["/api/topics-import-template", "login", "home", "ok", "ok"],
      [`/api/files/submissions/${sub!.id}`, 401, "deny", "deny", "deny"],
      ["/api/cron/due-reminders", 401, 401, 401, 401],
      ["/api/cron/teacher-digest", 401, 401, 401, 401],
    ];
    for (const [path, ...exp] of W) {
      const roles = ["guest", "admin", "A", "B"] as const;
      for (let i = 0; i < roles.length; i++) await check(roles[i]!, path, web[roles[i]!], exp[i]!);
    }
    console.log(`[1] web: ${W.length} paths × 4 roles`);

    // ---- Mini App: path × (none, student, foreign student, teacher A, teacher B)
    if (!TG_TOKEN) {
      console.log("[2] Mini App rows SKIPPED (set SMOKE_TG_BOT_TOKEN to the dev server's bot token)");
    } else {
      const tma = (id: number) => ({ authorization: `tma ${initData(id)}` });
      const mini = { none: {}, S1: tma(s1), S3: tma(s3), A: tma(tg(1)), B: tma(tg(2)) };
      type MRow = [path: string, none: Expect, s1: Expect, s3: Expect, a: Expect, b: Expect];
      const M: MRow[] = [
        ["/api/tg/me", 401, "ok", "ok", "ok", "ok"],
        ["/api/tg/student/courses", 401, "ok", "ok", 403, 403],
        [`/api/tg/student/courses/${C}`, 401, "ok", "deny", 403, 403],
        [`/api/tg/student/steps/${step}`, 401, "ok", "deny", 403, 403],
        ["/api/tg/student/grades", 401, "ok", "ok", 403, 403],
        ["/api/tg/teacher/submissions", 401, 403, 403, "ok", "ok"],
        [`/api/tg/teacher/submissions/${sub!.id}`, 401, 403, 403, "ok", "deny"],
        [`/api/files/submissions/${sub!.id}`, 401, "deny", "deny", "deny", "deny"],
      ];
      for (const [path, ...exp] of M) {
        const roles = ["none", "S1", "S3", "A", "B"] as const;
        for (let i = 0; i < roles.length; i++) await check(`tg:${roles[i]}`, path, mini[roles[i]!], exp[i]!);
      }
      console.log(`[2] Mini App: ${M.length} paths × 5 roles`);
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
    if (userIds.length) {
      await db.delete(sessions).where(inArray(sessions.userId, userIds));
      await db.delete(courses).where(inArray(courses.ownerId, userIds));
      await db.delete(problems).where(inArray(problems.createdBy, userIds));
      await db.delete(testQuestions).where(inArray(testQuestions.ownerId, userIds));
      await db.delete(topics).where(inArray(topics.ownerId, userIds));
      await db.delete(sources).where(inArray(sources.ownerId, userIds));
      await db.delete(ageCategories).where(inArray(ageCategories.ownerId, userIds));
      await db.delete(users).where(inArray(users.id, userIds));
    }
  }
  console.log("\nPermissions smoke: PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
