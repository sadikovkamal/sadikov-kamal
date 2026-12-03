// Smoke for the test XLSX import (roadmap 3.2.5): validation errors per
// row, all-or-nothing, and a clean import of one closed + one open
// question that the checker then grades. Cleans up what it creates.
//
// Run: NODE_OPTIONS="--conditions=react-server" npx tsx scripts/tests-xlsx-smoke.ts

import "../src/db/load-env";

import ExcelJS from "exceljs";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../src/db";
import { testQuestions, topics, ageCategories } from "../src/db/schema";
import { validateTestsXlsx, testsTemplateXlsx } from "../src/lib/tests/tests-xlsx";
import { bulkCreateTestsTx } from "../src/lib/tests/mutations";
import { getTestByCode, toCheckable } from "../src/lib/tests/queries";
import { checkAnswer } from "../src/lib/tests/check-answer";
import { parentIdSet } from "../src/lib/taxonomy/hierarchy";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

const HEADERS = ["turi", "savol", "a", "b", "c", "javob", "rejim", "xatolik", "izoh", "mavzular", "yosh"];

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
  const allTopics = await db
    .select({ id: topics.id, code: topics.code, parentId: topics.parentId })
    .from(topics)
    .where(eq(topics.ownerId, OWNER));
  const parents = parentIdSet(allTopics);
  const leaf = allTopics.find((t) => !parents.has(t.id));
  const parent = allTopics.find((t) => parents.has(t.id));
  const [age] = await db.select({ code: ageCategories.code }).from(ageCategories).where(eq(ageCategories.ownerId, OWNER)).limit(1);
  assert(leaf && age, "taxonomy empty — run npm run db:seed");
  const tag = `XLSXSMOKE${Date.now()}`;

  // [1] missing headers
  const noHead = await validateTestsXlsx(await xlsx([["yopiq", "x"]], ["turi", "savol"]), OWNER);
  assert(noHead.bundleErrors.some((e) => e.includes("javob")), `headers: ${noHead.bundleErrors}`);
  console.log("[1] missing column reported");

  // [2] row errors, nothing ready to insert
  const bad = await validateTestsXlsx(
    await xlsx([
      ["yopiq", `${tag} ok`, "1", "2", "", "B", "", "", "", leaf.code, age.code],
      ["yopiq", `${tag} bad letter`, "1", "2", "", "C"],
      ["ochiq", `${tag} bad number`, "", "", "", "abc", "son"],
      ["kim", `${tag} bad kind`, "", "", "", "x"],
      ["ochiq", `${tag} bad math $\\frac{1}{$`, "", "", "", "1"],
      ["ochiq", `${tag} bad codes`, "", "", "", "1", "", "", "", `T999999${parent ? `, ${parent.code}` : ""}`, "A999999"],
    ]),
    OWNER
  );
  assert(bad.okCount === 1 && bad.errorCount === 5, `ok=${bad.okCount} err=${bad.errorCount}`);
  assert(bad.inputs.length === 0, "inputs must be empty when any row fails");
  const errs = (row: number) => bad.rows.find((r) => r.excelRow === row)!.errors.join(" | ");
  assert(errs(3).includes("javob"), errs(3));
  assert(errs(4).includes("Son rejimida"), errs(4));
  assert(errs(5).includes("turi"), errs(5));
  assert(errs(6).includes("Formula xato"), errs(6));
  assert(errs(7).includes("Mavzu topilmadi: T999999") && errs(7).includes("Yosh toifasi topilmadi"), errs(7));
  if (parent) assert(errs(7).includes("Parent mavzu"), errs(7));
  console.log("[2] row errors reported, nothing importable");

  // [3] clean file imports, codes in order, checker agrees
  const good = await validateTestsXlsx(
    await xlsx([
      ["yopiq", `${tag} closed $x^2$`, "1", "2", "3", "b", "", "", "izoh", leaf.code, age.code],
      ["ochiq", `${tag} open`, "", "", "", "0.5; 1/3", "son", 0.01],
    ]),
    OWNER
  );
  assert(good.errorCount === 0 && good.inputs.length === 2, JSON.stringify(good.rows));
  const codes = await bulkCreateTestsTx(good.inputs, OWNER);
  assert(codes.length === 2 && codes[0]! < codes[1]!, `codes ${codes}`);
  const closed = await getTestByCode(OWNER, codes[0]!);
  const open = await getTestByCode(OWNER, codes[1]!);
  assert(closed && open, "imported tests missing");
  assert(closed.options.length === 3 && closed.options[1]!.isCorrect, "closed options wrong");
  assert(closed.topicIds.includes(leaf.id) && closed.ageCategoryIds.length === 1, "links missing");
  assert(closed.explanationMd === "izoh", "explanation missing");
  assert(checkAnswer(toCheckable(closed), { optionId: closed.options[1]!.id }), "closed check failed");
  assert(checkAnswer(toCheckable(open), { text: "0,505" }), "open tolerance check failed");
  assert(!checkAnswer(toCheckable(open), { text: "0.6" }), "open wrong answer accepted");
  console.log(`[3] imported ${codes.join(", ")}; answers graded correctly`);

  // [4] template validates cleanly once its codes are the owner's
  const tpl = await validateTestsXlsx(await testsTemplateXlsx(), OWNER);
  assert(tpl.errorCount === 0 && tpl.okCount === 2, JSON.stringify(tpl.rows));
  console.log("[4] template file is valid");

  await db.delete(testQuestions).where(and(eq(testQuestions.ownerId, OWNER), inArray(testQuestions.code, codes)));
  console.log("\nTests XLSX smoke: PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
