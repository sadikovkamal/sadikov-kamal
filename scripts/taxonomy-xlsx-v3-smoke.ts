// Smoke for the v3 taxonomy XLSX import: slug / parent_slug in any row
// order, cycles, upsert by slug, the leaf-only and sibling-name rules,
// and the sources / age-categories importers and templates. Cleans up.
//
// Run: NODE_OPTIONS="--conditions=react-server" npx tsx scripts/taxonomy-xlsx-v3-smoke.ts

import "../src/db/load-env";

import ExcelJS from "exceljs";
import { and, eq, inArray, like } from "drizzle-orm";
import { db } from "../src/db";
import { ageCategories, problemTopics, sources, topics } from "../src/db/schema";
import {
  executeTaxonomyImport,
  parseTaxonomyXlsx,
  taxonomyTemplateXlsx,
  validateTaxonomyBundle,
  type TaxonomyKind,
} from "../src/lib/taxonomy/taxonomy-xlsx";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

async function xlsx(headers: string[], rows: unknown[][]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("x");
  sheet.addRow(headers);
  for (const r of rows) sheet.addRow(r);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

async function check(kind: TaxonomyKind, bytes: Uint8Array, owner: string) {
  return validateTaxonomyBundle(await parseTaxonomyXlsx(bytes, kind), owner);
}

const H = ["name", "parent_id", "description", "slug", "parent_slug"];

async function main() {
  const OWNER = (await db.query.users.findFirst({
    where: (u, { eq }) => eq(u.email, "admin@example.com"),
  }))?.id;
  assert(OWNER, "seeded admin missing — run npm run db:seed");
  const tag = `TX${Date.now()}`;
  const s = (x: string) => `${tag}.${x}`;

  try {
    // [1] child rows before their parents, chained through parent_slug.
    const report = await check(
      "topics",
      await xlsx(H, [
        [`${tag} EKUB`, "", "", s("N1.5"), s("N1")],
        [`${tag} Bo'linish`, "", "", s("N1"), s("N")],
        [`${tag} Sonlar`, 0, "ildiz", s("N"), ""],
      ]),
      OWNER
    );
    assert(report.errorCount === 0, JSON.stringify(report.rows));
    const rows = await executeTaxonomyImport("topics", report, OWNER);
    assert(rows.every((r) => r.status === "created"), JSON.stringify(rows));
    const stored = await db
      .select({ id: topics.id, slug: topics.slug, parentId: topics.parentId, description: topics.description })
      .from(topics)
      .where(and(eq(topics.ownerId, OWNER), like(topics.slug, `${tag}.%`)));
    const bySlug = new Map(stored.map((t) => [t.slug, t]));
    assert(bySlug.get(s("N"))!.parentId === null, "root parent");
    assert(bySlug.get(s("N1"))!.parentId === bySlug.get(s("N"))!.id, "N1 under N");
    assert(bySlug.get(s("N1.5"))!.parentId === bySlug.get(s("N1"))!.id, "N1.5 under N1");
    console.log("[1] parent_slug resolved in any order, parents written first");

    // [2] same slugs again (case changed) → update name/description, no duplicates.
    const again = await check(
      "topics",
      await xlsx(H, [
        [`${tag} Sonlar nazariyasi`, "", "yangi ta'rif", s("N").toUpperCase(), ""],
        [`${tag} Yangi bola`, "", "", s("N2"), s("n")],
      ]),
      OWNER
    );
    assert(again.errorCount === 0, JSON.stringify(again.rows));
    assert(again.rows[0]!.action === "update" && again.rows[1]!.action === "create", "actions");
    await executeTaxonomyImport("topics", again, OWNER);
    const root = await db.query.topics.findFirst({ where: eq(topics.id, bySlug.get(s("N"))!.id) });
    assert(root!.name === `${tag} Sonlar nazariyasi` && root!.description === "yangi ta'rif", "root not updated");
    const n2 = await db.query.topics.findFirst({
      where: and(eq(topics.ownerId, OWNER), eq(topics.slug, s("N2"))),
    });
    assert(n2 && n2.parentId === root!.id, "new child under updated row");
    console.log("[2] existing slug updated in place (case-insensitive), child added under it");

    // [3] cycles, self-parent, duplicates, unknown parent, parent move, bad slug.
    const bad = await check(
      "topics",
      await xlsx(H, [
        [`${tag} A`, "", "", s("A"), s("B")],
        [`${tag} B`, "", "", s("B"), s("A")],
        [`${tag} C`, "", "", s("C"), s("C")],
        [`${tag} D`, "", "", s("D"), "no-such"],
        [`${tag} E`, "", "", s("E"), ""],
        [`${tag} E2`, "", "", s("E"), ""],
        [`${tag} Moved`, "", "", s("N1.5"), s("N")],
        [`${tag} F`, "", "", "bad slug!", ""],
        [`${tag} G`, "T000001", "", "", s("N")],
        [`${tag} Under A`, "", "", s("UA"), s("A")],
      ]),
      OWNER
    );
    const e = (row: number) => bad.rows.find((r) => r.excelRow === row)!.errors.join(" | ");
    assert(e(2).includes("sikl") && e(3).includes("sikl"), `${e(2)} / ${e(3)}`);
    assert(e(4).includes("o'ziga"), e(4));
    assert(e(5).includes("parent_slug topilmadi"), e(5));
    assert(e(6).includes("takrorlangan") && e(7).includes("takrorlangan"), e(6));
    assert(e(8).includes("ota-elementni import orqali"), e(8));
    assert(e(9).includes("slug noto'g'ri"), e(9));
    assert(e(10).includes("bittasini"), e(10));
    assert(e(11).includes("Ota qator xato") || e(11).includes("sikl"), e(11));
    assert(bad.okCount === 0, `ok=${bad.okCount}`);
    console.log("[3] cycle, self-parent, duplicate slug, unknown parent, move, bad slug reported");

    // [4] leaf-only rule + sibling names (file and DB).
    const leaf = await db.query.topics.findFirst({
      where: and(eq(topics.ownerId, OWNER), eq(topics.slug, s("N1.5"))),
    });
    const anyProblemLink = await db.select().from(problemTopics).limit(1);
    if (anyProblemLink[0]) {
      // Borrow a problem: link it to the leaf, then try to add a child.
      await db.insert(problemTopics).values({ problemId: anyProblemLink[0].problemId, topicId: leaf!.id });
      const busy = await check("topics", await xlsx(H, [[`${tag} child`, "", "", "", s("N1.5")]]), OWNER);
      await db
        .delete(problemTopics)
        .where(and(eq(problemTopics.problemId, anyProblemLink[0].problemId), eq(problemTopics.topicId, leaf!.id)));
      assert(busy.rows[0]!.errors.some((x) => x.includes("biriktirilgan")), JSON.stringify(busy.rows));
    }
    const dupName = await check(
      "topics",
      await xlsx(H, [
        [`${tag} Bo'linish`, "", "", "", s("N")],
        [`${tag} X`, "", "", "", s("N2")],
        [`${tag} x`, "", "", "", s("N2")],
      ]),
      OWNER
    );
    assert(dupName.rows[0]!.errors.includes("Bazada allaqachon bor"), JSON.stringify(dupName.rows[0]));
    assert(dupName.rows[1]!.errors.includes("Fayl ichida dublikat"), JSON.stringify(dupName.rows[1]));
    console.log("[4] leaf-only rule and sibling-name rule hold");

    // [5] sources: S-code parent and slug upsert; age categories: flat.
    const srcReport = await check(
      "sources",
      await xlsx(H, [
        [`${tag} Bank`, 0, "", s("BANK"), ""],
        [`${tag} M3781`, "", "tashqi", s("M3781"), s("BANK")],
      ]),
      OWNER
    );
    assert(srcReport.errorCount === 0, JSON.stringify(srcReport.rows));
    await executeTaxonomyImport("sources", srcReport, OWNER);
    const m = await db.query.sources.findFirst({
      where: and(eq(sources.ownerId, OWNER), eq(sources.slug, s("M3781"))),
    });
    assert(m && m.parentId !== null && m.description === "tashqi", "source import");
    const ageReport = await check(
      "age_categories",
      await xlsx(["name", "slug", "description"], [
        [`${tag} Abituriyent`, s("abit"), "d"],
        [`${tag} Abituriyent 2`, s("abit2"), ""],
      ]),
      OWNER
    );
    assert(ageReport.errorCount === 0, JSON.stringify(ageReport.rows));
    const ageRows = await executeTaxonomyImport("age_categories", ageReport, OWNER);
    assert(ageRows.every((r) => r.status === "created" && /^A\d{6}$/.test(r.code!)), JSON.stringify(ageRows));
    const ageUp = await check(
      "age_categories",
      await xlsx(["name", "slug"], [[`${tag} Abituriyent (yangi)`, s("ABIT")]]),
      OWNER
    );
    assert(ageUp.rows[0]!.action === "update", "age upsert");
    console.log("[5] sources (nested) and age categories (flat) import and upsert");

    // [6] templates parse cleanly; the v2 topics header still works.
    for (const kind of ["topics", "sources", "age_categories"] as const) {
      const parsed = await parseTaxonomyXlsx(await taxonomyTemplateXlsx(kind), kind);
      assert(parsed.bundleErrors.length === 0 && parsed.rows.length >= 2, `${kind} template`);
    }
    const v2 = await check(
      "topics",
      await xlsx(["name", "parent_id", "description"], [[`${tag} v2`, 0, ""]]),
      OWNER
    );
    assert(v2.errorCount === 0 && v2.rows[0]!.action === "create", "v2 header");
    console.log("[6] templates parse; v2 header still accepted");
  } finally {
    // Children first (parent FK is SET NULL, but keep the tree tidy).
    for (let i = 0; i < 5; i++) {
      const left = await db
        .select({ id: topics.id, parentId: topics.parentId })
        .from(topics)
        .where(and(eq(topics.ownerId, OWNER), like(topics.name, `${tag}%`)));
      if (!left.length) break;
      const parents = new Set(left.map((t) => t.parentId));
      const leaves = left.filter((t) => !parents.has(t.id)).map((t) => t.id);
      await db.delete(topics).where(inArray(topics.id, leaves));
    }
    await db.delete(sources).where(and(eq(sources.ownerId, OWNER), like(sources.slug, `${tag}.M%`)));
    await db.delete(sources).where(and(eq(sources.ownerId, OWNER), like(sources.name, `${tag}%`)));
    await db.delete(ageCategories).where(and(eq(ageCategories.ownerId, OWNER), like(ageCategories.name, `${tag}%`)));
  }

  console.log("\nTaxonomy XLSX v3 smoke: PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error("Taxonomy XLSX v3 smoke FAILED:", e);
  process.exit(1);
});
