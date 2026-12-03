// Load test (roadmap 9.1.4): N students answer the same test step at the
// same moment through the real Mini App API, then everyone reads the
// course page. Reports latency percentiles and any non-2xx answers.
//
// Locally this measures the app + Postgres path, not Workers: on the
// deployed Worker, run it against a staging URL and watch Workers CPU
// time and Hyperdrive connections in the Cloudflare dashboard meanwhile.
//
// Requires a server at $SMOKE_BASE_URL whose TELEGRAM_BOT_TOKEN equals
// $SMOKE_TG_BOT_TOKEN, and DATABASE_URL pointing at the same database
// (fixtures are written directly and deleted afterwards).
//
// Run: SMOKE_TG_BOT_TOKEN=... LOAD_STUDENTS=200 \
//      NODE_OPTIONS=--conditions=react-server npx tsx scripts/load-test.ts

import "../src/db/load-env";

import { createHmac } from "node:crypto";
import { inArray } from "drizzle-orm";
import { db } from "../src/db";
import { courses, rateLimits, students, teacherStudents, testQuestions, users } from "../src/db/schema";
import { createTestTx } from "../src/lib/tests/mutations";
import { getTestByCode } from "../src/lib/tests/queries";
import { addNode, addSteps, createCourse, enrollStudents, updateCourse } from "../src/lib/courses/mutations";

const BASE = process.env.SMOKE_BASE_URL ?? "http://localhost:3001";
const TOKEN = process.env.SMOKE_TG_BOT_TOKEN;
const N = Number(process.env.LOAD_STUDENTS ?? 200);
/**
 * Max p95 (ms) for a PASS. The default fits local runs: PGlite executes
 * every query on one thread and `next dev` is far slower than a build
 * (200 answers ≈ 7.5 s wall, all 200 OK on a laptop, 2026-12-03). Against
 * staging pass a real budget, e.g. LOAD_P95_MS=1500.
 */
const P95_BUDGET = Number(process.env.LOAD_P95_MS ?? 15000);
const TAG = Date.now();
const tg = (n: number) => 7_400_000_000_000 + (TAG % 1_000_000_000) * 1000 + n;

function initData(telegramId: number): string {
  const fields: Record<string, string> = {
    auth_date: String(Math.floor(Date.now() / 1000)),
    user: JSON.stringify({ id: telegramId, first_name: "Load" }),
  };
  const dcs = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(TOKEN!).digest();
  const hash = createHmac("sha256", secret).update(dcs).digest("hex");
  return new URLSearchParams({ ...fields, hash }).toString();
}

const pct = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!;

async function wave(label: string, reqs: (() => Promise<Response>)[]) {
  const times: number[] = [];
  const statuses = new Map<number | string, number>();
  const t0 = performance.now();
  await Promise.all(
    reqs.map(async (r) => {
      const s = performance.now();
      let key: number | string;
      try {
        const res = await r();
        await res.arrayBuffer();
        key = res.status;
      } catch (e) {
        key = e instanceof Error ? e.message.slice(0, 40) : "error";
      }
      times.push(performance.now() - s);
      statuses.set(key, (statuses.get(key) ?? 0) + 1);
    })
  );
  const wall = performance.now() - t0;
  times.sort((a, b) => a - b);
  const ok = statuses.get(200) ?? 0;
  console.log(
    `${label}: ${reqs.length} req in ${(wall / 1000).toFixed(1)}s — p50 ${pct(times, 50).toFixed(0)}ms, ` +
      `p95 ${pct(times, 95).toFixed(0)}ms, max ${times.at(-1)!.toFixed(0)}ms; statuses ${JSON.stringify(Object.fromEntries(statuses))}`
  );
  return { ok, p95: pct(times, 95), total: reqs.length };
}

async function main() {
  if (!TOKEN) throw new Error("SMOKE_TG_BOT_TOKEN is required (the server's TELEGRAM_BOT_TOKEN)");
  const tgIds = Array.from({ length: N }, (_, i) => tg(i + 1));
  let teacherId: string | null = null;
  try {
    const [t] = await db
      .insert(users)
      .values({ email: `load-${TAG}@local.test`, passwordHash: "!unusable", fullName: "Load teacher", isTeacher: true })
      .returning({ id: users.id });
    teacherId = t!.id;
    const test = await createTestTx(
      { kind: "closed", bodyMd: "$2+2=?$", options: [{ bodyMd: "4", isCorrect: true }, { bodyMd: "5", isCorrect: false }] },
      teacherId
    );
    const q = (await getTestByCode(teacherId, test.code))!;
    const C = await createCourse(teacherId, "Load kursi");
    const point = await addNode(teacherId, "point", await addNode(teacherId, "stage", await addNode(teacherId, "chapter", C, "1"), "s"), "p");
    const [step] = await addSteps(teacherId, point, null, [{ kind: "test", testQuestionId: q.id }]);
    await updateCourse(teacherId, C, { status: "published", sequentialUnlock: false });
    // Bulk fixtures: one insert per table instead of N addStudent calls.
    const rows = await db
      .insert(students)
      .values(tgIds.map((id, i) => ({ telegramId: id, firstName: `Load ${i}` })))
      .returning({ id: students.id });
    await db.insert(teacherStudents).values(rows.map((r, i) => ({ teacherId: teacherId!, studentId: r.id, fullName: `Load ${i}` })));
    await enrollStudents(teacherId, C, rows.map((r) => r.id));
    console.log(`fixtures: ${N} students enrolled in a 1-step test course (base ${BASE})`);

    // Warm-up so `next dev` compiles the routes before the clock starts.
    await fetch(`${BASE}/api/tg/student/steps/${step}`, { headers: { authorization: `tma ${initData(tgIds[0]!)}` } });

    const answer = await wave(
      `answer x${N}`,
      tgIds.map((id, i) => () =>
        fetch(`${BASE}/api/tg/student/steps/${step}/answer`, {
          method: "POST",
          headers: { authorization: `tma ${initData(id)}`, "content-type": "application/json" },
          body: JSON.stringify({ optionId: q.options[i % 2]!.id }),
        })
      )
    );
    const read = await wave(
      `course x${N}`,
      tgIds.map((id) => () => fetch(`${BASE}/api/tg/student/courses/${C}`, { headers: { authorization: `tma ${initData(id)}` } }))
    );

    const failed = answer.total - answer.ok + (read.total - read.ok);
    if (failed > 0 || answer.p95 > P95_BUDGET || read.p95 > P95_BUDGET) {
      throw new Error(`load test failed: ${failed} non-200, p95 answer ${answer.p95.toFixed(0)}ms / course ${read.p95.toFixed(0)}ms (budget ${P95_BUDGET}ms)`);
    }
  } finally {
    const sids = (await db.select({ id: students.id }).from(students).where(inArray(students.telegramId, tgIds))).map((r) => r.id);
    if (sids.length) {
      await db.delete(rateLimits).where(
        inArray(rateLimits.key, [...tgIds.map((t) => `api:tg${t}`), ...sids.map((id) => `answer:${id}`)])
      );
      await db.delete(students).where(inArray(students.id, sids)); // cascades submissions
    }
    if (teacherId) {
      await db.delete(courses).where(inArray(courses.ownerId, [teacherId]));
      await db.delete(testQuestions).where(inArray(testQuestions.ownerId, [teacherId]));
      await db.delete(users).where(inArray(users.id, [teacherId]));
    }
  }
  console.log("\nLoad test: PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
