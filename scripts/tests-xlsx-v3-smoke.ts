// Smoke for the v3 test XLSX columns: external_id upsert (code and
// option ids kept), daraja, taxonomy refs by slug, duplicate ids in one
// file, the 500-row limit, and the template. Cleans up what it creates.
//
// Run: NODE_OPTIONS="--conditions=react-server" npx tsx scripts/tests-xlsx-v3-smoke.ts

import "../src/db/load-env";

import ExcelJS from "exceljs";
import { and, asc, eq, inArray, like } from "drizzle-orm";
import { db } from "../src/db";
import { testOptions, testQuestions, testQuestionTopics, topics } from "../src/db/schema";
import { testsTemplateXlsx, validateTestsXlsx, MAX_ROWS } from "../src/lib/tests/tests-xlsx";
import { executeTestsImport } from "../src/lib/tests/import";
import { parentIdSet } from "../src/lib/taxonomy/hierarchy";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

const HEADERS = ["turi", "savol", "a", "b", "c", "javob", "mavzular", "external_id", "daraja"];

async function xlsx(rows: unknown[][], headers = HEADERS): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("Testlar");
  sheet.addRow(headers);
  for (const r of rows) sheet.addRow(r);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

async function main() {
  const OWNER = (await db.query.users.findFirst({
    where: (u, { eq }) => eq(u.email, "admin@example.com"),
  }))?.id;
  assert(OWNER, "seeded admin missing — run npm run db:seed");
  const all = await db
    .select({ id: topics.id, code: topics.code, parentId: topics.parentId, slug: topics.slug })
    .from(topics)
    .where(eq(topics.ownerId, OWNER));
  const parents = parentIdSet(all);
  const leaf = all.find((t) => !parents.has(t.id));
  assert(leaf, "taxonomy empty — run npm run db:seed");
  const tag = `TV3${Date.now()}`;
  const leafSlug = `${tag}.leaf`;
  const oldSlug = leaf.slug;
  await db.update(topics).set({ slug: leafSlug }).where(eq(topics.id, leaf.id));

  try {
    // [1] create with external_id, daraja, topic by slug.
    const first = await validateTestsXlsx(
      await xlsx([
        ["yopiq", `${tag} closed`, "1", "2", "3", "B", leafSlug.toUpperCase(), `${tag}-1`, 2],
        ["ochiq", `${tag} open`, "", "", "", "42", "", `${tag}-2`, ""],
      ]),
      OWNER
    );
    assert(first.errorCount === 0, JSON.stringify(first.rows));
    assert(first.rows.every((r) => r.action === "create"), "create actions");
    const created = await executeTestsImport(first.items, OWNER);
    assert(created.every((r) => r.status === "created"), JSON.stringify(created));
    const closed = await db.query.testQuestions.findFirst({
      where: and(eq(testQuestions.ownerId, OWNER), eq(testQuestions.externalId, `${tag}-1`)),
    });
    assert(closed && closed.level === 2 && closed.code === created[0]!.code, "closed stored");
    const link = await db.select().from(testQuestionTopics).where(eq(testQuestionTopics.questionId, closed.id));
    assert(link.length === 1 && link[0]!.topicId === leaf.id, "topic by slug");
    const optsBefore = await db
      .select({ id: testOptions.id })
      .from(testOptions)
      .where(eq(testOptions.questionId, closed.id))
      .orderBy(asc(testOptions.position));
    console.log("[1] created with external_id, daraja and slug topic ref");

    // [2] re-import: update in place, code and option ids kept.
    const second = await validateTestsXlsx(
      await xlsx([["yopiq", `${tag} closed v2`, "1", "2", "4", "C", "", `${tag}-1`, 5]]),
      OWNER
    );
    assert(second.errorCount === 0, JSON.stringify(second.rows));
    assert(second.rows[0]!.action === "update" && second.rows[0]!.existing?.code === closed.code, "update action");
    const updated = await executeTestsImport(second.items, OWNER);
    assert(updated[0]!.status === "updated" && updated[0]!.code === closed.code, JSON.stringify(updated));
    const after = await db.query.testQuestions.findFirst({ where: eq(testQuestions.id, closed.id) });
    assert(after!.bodyMd === `${tag} closed v2` && after!.level === 5, "body/level updated");
    const optsAfter = await db
      .select({ id: testOptions.id, bodyMd: testOptions.bodyMd, isCorrect: testOptions.isCorrect })
      .from(testOptions)
      .where(eq(testOptions.questionId, closed.id))
      .orderBy(asc(testOptions.position));
    assert(
      optsAfter.map((o) => o.id).join() === optsBefore.map((o) => o.id).join(),
      "option ids kept by position"
    );
    assert(optsAfter[2]!.bodyMd === "4" && optsAfter[2]!.isCorrect, "option body + correct moved");
    const linkAfter = await db.select().from(testQuestionTopics).where(eq(testQuestionTopics.questionId, closed.id));
    assert(linkAfter.length === 0, "topics replaced (empty cell clears them)");
    console.log("[2] re-import updated in place; code and option ids kept");

    // [3] duplicate ids, bad level, unknown slug, long id.
    const bad = await validateTestsXlsx(
      await xlsx([
        ["ochiq", `${tag} d1`, "", "", "", "1", "", `${tag}-dup`, ""],
        ["ochiq", `${tag} d2`, "", "", "", "1", "", `${tag}-dup`, ""],
        ["ochiq", `${tag} lvl`, "", "", "", "1", "", "", 9],
        ["ochiq", `${tag} slug`, "", "", "", "1", "no-such-slug", "", ""],
        ["ochiq", `${tag} long`, "", "", "", "1", "", "x".repeat(65), ""],
      ]),
      OWNER
    );
    const err = (i: number) => bad.rows[i]!.errors.join(" | ");
    assert(err(0).includes("takrorlangan") && err(1).includes("takrorlangan"), err(0));
    assert(/daraja/i.test(err(2)), err(2));
    assert(err(3).includes("no-such-slug"), err(3));
    assert(/external_id/.test(err(4)), err(4));
    console.log("[3] duplicate id, bad daraja, unknown slug, long id reported");

    // [4] row limit (500) and template.
    const many = Array.from({ length: MAX_ROWS + 1 }, (_, i) => ["ochiq", `q${i}`, "", "", "", "1"]);
    const tooMany = await validateTestsXlsx(await xlsx(many), OWNER);
    assert(MAX_ROWS === 500 && tooMany.bundleErrors.some((e) => e.includes("500")), `${tooMany.bundleErrors}`);
    const tpl = await validateTestsXlsx(await testsTemplateXlsx(), OWNER);
    assert(tpl.bundleErrors.length === 0, `${tpl.bundleErrors}`);
    console.log("[4] 500-row limit enforced; template parses");
  } finally {
    await db
      .delete(testQuestions)
      .where(and(eq(testQuestions.ownerId, OWNER), like(testQuestions.bodyMd, `${tag}%`)));
    await db.update(topics).set({ slug: oldSlug }).where(inArray(topics.id, [leaf.id]));
  }

  console.log("\nTests XLSX v3 smoke: PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error("Tests XLSX v3 smoke FAILED:", e);
  process.exit(1);
});
