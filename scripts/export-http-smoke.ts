// HTTP smoke for the temporary admin export (src/lib/export/config.ts):
// guest → 401, non-admin account → 403 on every /api/admin/export/*
// route and sent home from /admin/export; admin → manifest, a part ZIP,
// taxonomy and tests downloads, each leaving exactly one audit_log row
// and no other write. Against the running dev server.
//
// Requires: `npm run dev` at $SMOKE_BASE_URL (default http://localhost:3001).
// Run: NODE_OPTIONS=--conditions=react-server npx tsx scripts/export-http-smoke.ts

import "../src/db/load-env";

import JSZip from "jszip";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "../src/db";
import { ageCategories, auditLog, problemAgeCategories, problemTopics, problems, sessions, sources, topics, users } from "../src/db/schema";
import { createSession, invalidateSession } from "../src/lib/auth/sessions";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth/tokens";
import { formatProblemCode } from "../src/lib/problems/codes";

const BASE = process.env.SMOKE_BASE_URL ?? "http://localhost:3001";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

async function main() {
  const tag = `${Date.now()}`;
  const mk = async (name: string) =>
    (
      await db
        .insert(users)
        .values({ email: `${name}-${tag}@export-http.test`, passwordHash: "x", fullName: `${name} ${tag}` })
        .returning({ id: users.id })
    )[0]!.id;
  // The platform has one admin (unique index): use the seeded account.
  const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.isAdmin, true));
  assert(admin, "seeded admin missing — run npm run db:seed");
  const ADMIN = admin.id;
  const T = await mk("teacher");
  const ids = [T];
  // Fixtures live in the admin's own bank, under one throwaway source.
  const num = `9${tag.slice(-8)}`;
  const started = new Date();
  const tokens: string[] = [];
  try {
    const [s] = await db.insert(sources).values({ ownerId: ADMIN, code: `S${num}`, name: `Manba ${tag}` }).returning();
    const [t] = await db.insert(topics).values({ ownerId: ADMIN, code: `T${num}`, name: `Mavzu ${tag}` }).returning();
    const [a] = await db.insert(ageCategories).values({ ownerId: ADMIN, code: `A${num}`, name: `Yosh ${tag}` }).returning();
    const [row] = await db
      .select({ m: sql<number | null>`max(substr(${problems.code}, 2)::bigint)::float8` })
      .from(problems)
      .where(sql`${problems.code} ~ '^P[0-9]+$'`);
    const codes = [1, 2].map((i) => formatProblemCode((row?.m ?? 0) + i));
    const ps = await db
      .insert(problems)
      .values(codes.map((code) => ({ code, bodyMd: `Shart ${code}: $\\frac{1}{2}$`, sourceId: s!.id, createdBy: ADMIN })))
      .returning({ id: problems.id });
    await db.insert(problemTopics).values(ps.map((p) => ({ problemId: p.id, topicId: t!.id })));
    await db.insert(problemAgeCategories).values(ps.map((p) => ({ problemId: p.id, ageCategoryId: a!.id })));

    const cookie = async (id: string) => {
      const { token } = await createSession(id);
      tokens.push(token);
      return `${SESSION_COOKIE_NAME}=${signSessionToken(token)}`;
    };
    const as = { guest: "", admin: await cookie(ADMIN), teacher: await cookie(T) };
    const get = (path: string, c: string) =>
      fetch(`${BASE}${path}`, { headers: c ? { cookie: c } : {}, redirect: "manual" });

    const q = `source=${s!.id}`;
    const routes = [
      `/api/admin/export/manifest?${q}`,
      `/api/admin/export/part?${q}&from=${codes[0]}&to=${codes[1]}&n=1&total=1`,
      `/api/admin/export/taxonomy?${q}`,
      `/api/admin/export/tests?${q}`,
    ];
    for (const r of routes) {
      const g = await get(r, as.guest);
      assert(g.status === 401, `guest ${r}: ${g.status}`);
      const te = await get(r, as.teacher);
      assert(te.status === 403, `teacher ${r}: ${te.status}`);
    }
    const page = await get("/admin/export", as.teacher);
    // Streamed pages carry the redirect in the body.
    const sentHome = page.status === 307 || /NEXT_REDIRECT;(?:replace|push);\/;/.test(await page.text());
    assert(sentHome, `non-admin is sent home from the page (${page.status})`);
    const writesBefore = await db.select({ n: sql<number>`count(*)::int` }).from(auditLog).where(gte(auditLog.createdAt, started));
    assert(writesBefore[0]!.n === 0, "denied requests leave no audit row");
    console.log("[1] guest → 401, non-admin → 403 on all export routes, home from the page");

    const adminPage = await get(`/admin/export?${q}`, as.admin);
    const html = await adminPage.text();
    assert(adminPage.status === 200 && html.includes("Tayyorlash") && html.includes("Eksport"), `admin page ${adminPage.status}`);

    const m = await get(routes[0]!, as.admin);
    assert(m.status === 200, `manifest ${m.status}`);
    const mj = (await m.json()) as {
      total: number;
      parts: { file: string; from: string; to: string }[];
      index: unknown[];
      missingImages: unknown[];
    };
    assert(mj.total === 2 && mj.parts.length === 1 && mj.index.length === 2 && mj.missingImages.length === 0, JSON.stringify(mj));

    const part = await get(routes[1]!, as.admin);
    assert(part.status === 200 && part.headers.get("content-disposition")?.includes("problems_01.zip"), `part ${part.status}`);
    const z = await JSZip.loadAsync(await part.arrayBuffer());
    const md = await z.file(`problems/OLD-${codes[0]}.md`)!.async("string");
    assert(md.includes(`Shart ${codes[0]}: $\\frac{1}{2}$`), "formula verbatim over HTTP");
    assert(!md.includes("](r2:"), "no r2: ref over HTTP");
    const chk = await get(`${routes[1]}&check=1`, as.admin);
    const cj = (await chk.json()) as { ok: boolean; missing: unknown[] };
    assert(chk.status === 200 && cj.ok && cj.missing.length === 0, `part check ${chk.status} ${JSON.stringify(cj)}`);
    assert((await get(`${routes[1]}&check=1`, as.teacher)).status === 403, "part check is admin-only");

    const tax = await get(routes[2]!, as.admin);
    assert(tax.status === 200 && tax.headers.get("content-disposition")?.includes("taksonomiya.zip"), `taxonomy ${tax.status}`);
    const tz = await JSZip.loadAsync(await tax.arrayBuffer());
    assert(tz.file("taksonomiya.xlsx") && tz.file("taxonomy/1_manbalar.xlsx"), "taxonomy files");
    const one = await get(`${routes[2]}&file=taksonomiya.xlsx`, as.admin);
    assert(one.status === 200 && one.headers.get("content-disposition")?.includes('"taksonomiya.xlsx"'), "single workbook");
    const tests = await get(routes[3]!, as.admin);
    assert(tests.status === 200 && tests.headers.get("content-disposition")?.includes('"tests.xlsx"'), `tests ${tests.status}`);
    console.log("[2] admin: page, manifest (2 problems), problems_01.zip, taksonomiya.zip/.xlsx, tests.xlsx");

    const rows = await db
      .select({ action: auditLog.action, details: auditLog.details, actorId: auditLog.actorId })
      .from(auditLog)
      .where(and(gte(auditLog.createdAt, started), eq(auditLog.actorId, ADMIN)));
    const actions = rows.map((r) => r.action).sort().join();
    assert(actions === "export.part,export.problems,export.taxonomy,export.taxonomy,export.tests", actions);
    const plan = rows.find((r) => r.action === "export.problems")!.details as Record<string, unknown>;
    assert(plan.problems === 2 && plan.filter !== "hammasi", JSON.stringify(plan));
    const nAfter = await db.select({ id: problems.id }).from(problems).where(eq(problems.sourceId, s!.id));
    assert(nAfter.length === 2, "no problem rows written");
    console.log("[3] one audit row per export request (who, filter, count); nothing else written");

    // Filter by source over HTTP + a foreign id is refused.
    const bad = await get(`/api/admin/export/manifest?source=00000000-0000-4000-8000-000000000000`, as.admin);
    assert(bad.status === 400, `foreign source id → ${bad.status}`);
    console.log("[4] a source id that isn't the owner's → 400");

    console.log("\nSmoke: PASSED");
  } finally {
    const [src] = await db.select({ id: sources.id }).from(sources).where(eq(sources.name, `Manba ${tag}`));
    if (src) await db.delete(problems).where(eq(problems.sourceId, src.id));
    await db.delete(sources).where(eq(sources.name, `Manba ${tag}`));
    await db.delete(topics).where(eq(topics.name, `Mavzu ${tag}`));
    await db.delete(ageCategories).where(eq(ageCategories.name, `Yosh ${tag}`));
    await db.delete(auditLog).where(and(eq(auditLog.actorId, ADMIN), gte(auditLog.createdAt, started)));
    await db.delete(sessions).where(inArray(sessions.userId, ids));
    for (const t of tokens) await invalidateSession(t);
    await db.delete(users).where(inArray(users.id, ids));
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    console.log("Smoke: FAILED");
    process.exit(1);
  });
