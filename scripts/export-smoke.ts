// Smoke for the temporary admin export (src/lib/export): export → import
// round trip. A throw-away teacher A gets a small bank (plain, formula,
// image problems, empty sections, a slug-less taxonomy), it is exported
// with the real lib code (images through an in-memory store, R2 is never
// touched), and the files are imported with the real importers into a
// second, empty teacher B — the "clean database". Then every field is
// compared, the import is repeated (must only update), the 500-split and
// the byte-split are checked, and the export is checked to write nothing.
// Cleans up what it creates.
//
// Run: NODE_OPTIONS="--conditions=react-server" npx tsx scripts/export-smoke.ts

import "../src/db/load-env";

import { createHash } from "node:crypto";
import JSZip from "jszip";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../src/db";
import {
  ageCategories,
  auditLog,
  images,
  methods,
  problemAgeCategories,
  problemMethods,
  problemSolutions,
  problemTopics,
  problems,
  sources,
  topics,
  users,
} from "../src/db/schema";
import { parseBundle } from "../src/lib/import/parse";
import { validateBundle } from "../src/lib/import/validate";
import { executeImport, type ImageUploader } from "../src/lib/import/execute";
import {
  executeTaxonomyImport,
  parseTaxonomyXlsx,
  validateTaxonomyBundle,
  type TaxonomyKind,
} from "../src/lib/taxonomy/taxonomy-xlsx";
import { validateTestsXlsx } from "../src/lib/tests/tests-xlsx";
import { insertTestsBulk } from "../src/lib/tests/mutations";
import { parseTestInput } from "../src/lib/tests/validate";
import { testQuestions } from "../src/db/schema";
import { formatProblemCode } from "../src/lib/problems/codes";
import {
  buildManifest,
  buildPart,
  EXPORT_ERROR_FILE,
  ExportImageError,
  streamPart,
  type FetchBytes,
  type SizeOf,
} from "../src/lib/export/problems";
import { streamToBytes } from "../src/lib/export/zip-stream";
import { MAX_PLAN_LOOKUPS, PART_LIMITS } from "../src/lib/export/config";
import { verifyPartZip } from "../src/lib/export/verify";
import { buildTaxonomyExport } from "../src/lib/export/taxonomy";
import { buildTestsExport } from "../src/lib/export/tests";
import { assertNoStorageRefs, ExportIntegrityError, hasStorageRef, indexCsv, problemMarkdown } from "../src/lib/export/format";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}
const sha1 = (b: Uint8Array | string) => createHash("sha1").update(b).digest("hex");

// ---------------------------------------------------------------- fixtures

const png = (seed: number, size = 64) => {
  const b = new Uint8Array(size);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  for (let i = 8; i < size; i++) b[i] = (seed * 31 + i * 7) & 0xff;
  return b;
};

/** "R2" of the source bank: storage key → bytes. */
const store = new Map<string, Uint8Array>();
const fetchBytes: FetchBytes = async (k) => {
  const b = store.get(k);
  if (!b) throw new Error(`not found ${k}`);
  return b;
};
const sizeOf: SizeOf = async (k) => store.get(k)?.byteLength ?? null;

/** "R2" of the target bank: what the importer uploaded. */
const uploaded = new Map<string, Uint8Array>();
const upload: ImageUploader = async (bytes, prefix) => {
  const storageKey = `${prefix}/up${uploaded.size}_${Math.random().toString(36).slice(2, 8)}.png`;
  uploaded.set(storageKey, bytes);
  return { storageKey, sizeBytes: bytes.byteLength, mimeType: "image/png" };
};

/** Image refs → content hashes, so texts from both banks compare exactly. */
function normalize(md: string | null, bytesOf: (k: string) => Uint8Array | undefined): string | null {
  if (md === null) return null;
  return md.replace(/!\[([^\]]*)\]\(r2:([^)\s]+)\)/g, (_, alt: string, k: string) => {
    const b = bytesOf(k);
    return `![${alt}](IMG:${b ? sha1(b) : `missing:${k}`})`;
  });
}

async function makeTeacher(tag: string, name: string): Promise<string> {
  const [u] = await db
    .insert(users)
    .values({ email: `${name}-${tag}@export-smoke.test`.toLowerCase(), passwordHash: "x", fullName: `${name} ${tag}`, isTeacher: true })
    .returning({ id: users.id });
  return u!.id;
}

async function nextProblemCodes(n: number): Promise<string[]> {
  const [row] = await db
    .select({ m: sql<number | null>`max(substr(${problems.code}, 2)::bigint)::float8` })
    .from(problems)
    .where(sql`${problems.code} ~ '^P[0-9]+$'`);
  const base = (row?.m ?? 0) + 1;
  return Array.from({ length: n }, (_, i) => formatProblemCode(base + i));
}

async function counts() {
  const c = async (t: string) =>
    Number(((await db.execute(sql`SELECT count(*)::int AS n FROM ${sql.identifier(t)}`)) as unknown as { n: number }[])[0]!.n);
  return {
    problems: await c("problems"),
    topics: await c("topics"),
    sources: await c("sources"),
    age_categories: await c("age_categories"),
    images: await c("images"),
    problem_solutions: await c("problem_solutions"),
    audit_log: await c("audit_log"),
  };
}

// ---------------------------------------------------------------- main

async function main() {
  const tag = `${Date.now()}`;
  const A = await makeTeacher(tag, "ExportA");
  const B = await makeTeacher(tag, "ExportB");
  const C = await makeTeacher(tag, "ExportC");
  const owners = [A, B, C];
  try {
    // ---- Source bank A: taxonomy (mostly slug-less) -------------------
    const [sRoot] = await db.insert(sources).values({ ownerId: A, code: "S000001", name: "OLD" }).returning();
    const [sBook] = await db
      .insert(sources)
      .values({ ownerId: A, code: "S000002", name: "Kitob", parentId: sRoot!.id, description: "Tavsif: oʻ gʻ ʼ" })
      .returning();
    const [sLeaf] = await db
      .insert(sources)
      .values({ ownerId: A, code: "S000003", name: "Лагерь-2022", parentId: sBook!.id })
      .returning();
    const [sLeaf2] = await db
      .insert(sources)
      .values({ ownerId: A, code: "S000004", name: "M3781 to'plam", parentId: sRoot!.id, slug: "M3781" })
      .returning();
    const [tRoot] = await db.insert(topics).values({ ownerId: A, code: "T000001", name: "Algebra" }).returning();
    const [tLeaf] = await db
      .insert(topics)
      .values({ ownerId: A, code: "T000002", name: "Tenglamalar", parentId: tRoot!.id })
      .returning();
    const [tLeaf2] = await db
      .insert(topics)
      .values({ ownerId: A, code: "T000003", name: "EKUB", parentId: tRoot!.id, slug: "N1.5" })
      .returning();
    const [a1] = await db.insert(ageCategories).values({ ownerId: A, code: "A000001", name: "7-sinf" }).returning();
    const [a2] = await db
      .insert(ageCategories)
      .values({ ownerId: A, code: "A000002", name: "Olimpiada", slug: "olimp" })
      .returning();
    const [m1] = await db.insert(methods).values({ ownerId: A, code: "M000001", name: "Induksiya" }).returning();

    // ---- Problems ------------------------------------------------------
    const codes = await nextProblemCodes(5);
    const imgBody = "problems/smoke/body.png";
    // Shaped like the rows an outside (MCP) upload left: an `images` row
    // under problems/mcp/, not referenced in the body.
    const imgLoose = "problems/mcp/aB3xYz9QwErTy12.png";
    const imgSol = "problems/smoke/sol.png";
    store.set(imgBody, png(1));
    store.set(imgLoose, png(2, 80));
    store.set(imgSol, png(3, 96));

    const specs = [
      {
        // plain, Uzbek letters, answer, level, no solution
        code: codes[0]!,
        bodyMd: "Oʻquvchi gʻildirakni 3 marta aylantirdi. Necha metr yoʻl bosdi? Ma’lumot: “qavs”, ʼ belgisi.",
        answerMd: "12 m",
        level: 2,
        sourceId: sLeaf!.id,
        topics: [tLeaf!.id],
        ages: [a1!.id],
        solutions: [] as string[],
      },
      {
        // formulas + Cyrillic + two solutions + original text
        code: codes[1]!,
        bodyMd:
          "Решите систему:\n\n$$\n\\begin{cases}\n x + y = 5 \\\\\n \\frac{x}{y} = \\frac{2}{3}\n\\end{cases}\n$$\n\nva $\\sqrt{x^2}\\le |x|$ ni isbotlang.",
        answerMd: null,
        originalMd: "Решите систему $\\frac{a}{b}$ \\\\ ещё строка",
        originalLang: "ru",
        level: 5,
        sourceId: sLeaf2!.id,
        topics: [tLeaf!.id, tLeaf2!.id],
        ages: [a1!.id, a2!.id],
        solutions: ["Birinchi usul: $x = 2$, $y = 3$.", "Ikkinchi usul:\n\n```\n# Javob bu kod ichida\n```\n\n$\\frac{2}{3}$"],
        methods: [m1!.id],
        externalId: "BANK-7/x",
      },
      {
        // images: inline in body, a standalone `images` row, one in a solution
        code: codes[2]!,
        bodyMd: `Chizmaga qarang:\n\n![Chizma 1](r2:${imgBody})\n\nUchburchak yuzi?`,
        answerMd: "$S = 6$",
        level: null,
        sourceId: sLeaf!.id,
        topics: [tLeaf2!.id],
        ages: [a2!.id],
        solutions: [`Yechim rasm bilan: ![](r2:${imgSol})`],
        imageRows: [
          { storageKey: imgBody, sizeBytes: 64 },
          { storageKey: imgLoose, sizeBytes: 80 },
        ],
      },
      {
        // only a statement
        code: codes[3]!,
        bodyMd: "Faqat shart, boshqa bo'lim yo'q.",
        answerMd: "   ",
        level: 0,
        sourceId: sLeaf!.id,
        topics: [tLeaf!.id],
        ages: [a1!.id],
        solutions: ["  "],
      },
    ];
    for (const s of specs) {
      const [p] = await db
        .insert(problems)
        .values({
          code: s.code,
          bodyMd: s.bodyMd,
          answerMd: s.answerMd,
          originalMd: "originalMd" in s ? s.originalMd : null,
          originalLang: "originalLang" in s ? s.originalLang : null,
          level: s.level,
          sourceId: s.sourceId,
          createdBy: A,
          externalId: "externalId" in s ? s.externalId : null,
        })
        .returning({ id: problems.id });
      await db.insert(problemTopics).values(s.topics.map((topicId) => ({ problemId: p!.id, topicId })));
      await db.insert(problemAgeCategories).values(s.ages.map((ageCategoryId) => ({ problemId: p!.id, ageCategoryId })));
      if ("methods" in s && s.methods) {
        await db.insert(problemMethods).values(s.methods.map((methodId) => ({ problemId: p!.id, methodId })));
      }
      if (s.solutions.length) {
        await db.insert(problemSolutions).values(s.solutions.map((bodyMd, position) => ({ problemId: p!.id, bodyMd, position })));
      }
      if ("imageRows" in s && s.imageRows) {
        await db.insert(images).values(
          s.imageRows.map((r) => ({ ...r, problemId: p!.id, originalFilename: "x.png", mimeType: "image/png" }))
        );
      }
    }
    console.log(`[setup] teacher A: ${specs.length} problems, slug-less taxonomy, 3 images`);

    // ---- Export (must not write) ---------------------------------------
    const before = await counts();
    const manifest = await buildManifest({ ownerId: A, filter: {}, baseUrl: "", sizeOf, deep: true });
    const tax = await buildTaxonomyExport(A);
    const tst = await buildTestsExport({ ownerId: A, baseUrl: "", fetchBytes });
    const builtParts: Awaited<ReturnType<typeof buildPart>>[] = [];
    for (const pt of manifest.parts) {
      builtParts.push(await buildPart({ ownerId: A, filter: {}, baseUrl: "", from: pt.from, to: pt.to, fetchBytes }));
    }
    const after = await counts();
    assert(JSON.stringify(before) === JSON.stringify(after), `export wrote to the DB: ${JSON.stringify({ before, after })}`);
    console.log("[1] export reads only (row counts unchanged, no audit rows from the lib)");

    assert(manifest.total === specs.length, `total ${manifest.total}`);
    assert(manifest.parts.length === 1 && manifest.parts[0]!.file === "problems_01.zip", JSON.stringify(manifest.parts));
    assert(manifest.index.length === specs.length, "index rows");
    assert(manifest.index.map((r) => r.platform_code).join() === codes.slice(0, 4).join(), "index sorted by code");
    const csv = indexCsv(manifest.index);
    assert(csv.startsWith("platform_code,external_id,zip_file,source_slug,topic_slugs,age_slugs,level,image_count,"), "index header");
    const idx = new Map(manifest.index.map((r) => [r.platform_code, r]));
    assert(idx.get(codes[1]!)!.external_id === "BANK-7/x", "own external_id kept");
    assert(idx.get(codes[0]!)!.external_id === `OLD-${codes[0]}`, "OLD- external_id");
    assert(idx.get(codes[2]!)!.image_count === 3, `image_count ${idx.get(codes[2]!)!.image_count}`);
    assert(idx.get(codes[1]!)!.solution_count === 2 && !idx.get(codes[1]!)!.has_answer, "solution/answer counts");
    assert(manifest.withMethods === 1, "methods counted");
    const errs = manifest.warnings.filter((w) => w.level === "xato");
    assert(errs.length === 0, `unexpected export errors: ${JSON.stringify(errs)}`);
    assert(
      manifest.warnings.some((w) => w.ref === codes[2] && /havolasiz/.test(w.message)),
      "standalone image warned"
    );
    console.log(`[2] manifest: ${manifest.total} problems, 1 part, index.csv ok, ${manifest.warnings.length} notes`);

    // ---- Files: slugs, sections, bytes --------------------------------
    const zipA = await JSZip.loadAsync(builtParts[0]!.zip);
    const mdNames = Object.keys(zipA.files).filter((n) => n.startsWith("problems/") && !zipA.files[n]!.dir).sort();
    assert(mdNames.length === 4, `md files ${mdNames}`);
    assert(zipA.file(`problems/OLD-${codes[0]}.md`), "problems/<external_id>.md naming");
    assert(zipA.file("problems/BANK-7_x.md"), "unsafe external_id → safe file name");
    const imgs = Object.keys(zipA.files).filter((n) => n.startsWith("images/") && !zipA.files[n]!.dir);
    assert(imgs.length === 3 && imgs.every((n) => n.startsWith(`images/OLD-${codes[2]}_`)), `images ${imgs}`);
    for (const [k, n] of [[imgBody, 1], [imgLoose, 2], [imgSol, 3]] as const) {
      const b = await zipA.file(`images/OLD-${codes[2]}_${n}.png`)!.async("uint8array");
      assert(sha1(b) === sha1(store.get(k)!), `image ${n} bytes unchanged`);
    }
    const raw0 = await zipA.file(`problems/OLD-${codes[0]}.md`)!.async("uint8array");
    assert(!(raw0[0] === 0xef && raw0[1] === 0xbb && raw0[2] === 0xbf), "no BOM");
    const md0 = new TextDecoder().decode(raw0);
    assert(md0.includes(Buffer.from(specs[0]!.bodyMd, "utf8").toString("utf8")), "Uzbek text verbatim");
    assert(md0.includes('source: "old-S000003"') && md0.includes('topics: ["old-T000002"]'), "old- slugs");
    assert(md0.includes("# Javob") && !md0.includes("# Yechim") && !md0.includes("# Asl matn"), "empty sections left out");
    assert(md0.includes('platform_code: "') && md0.includes('created_at: "'), "extra frontmatter");
    const md1 = await zipA.file("problems/BANK-7_x.md")!.async("string");
    assert(md1.includes(specs[1]!.bodyMd), "formula body byte-exact in file");
    assert(md1.includes('source: "M3781"') && md1.includes('"N1.5"') && md1.includes('"olimp"'), "own slugs kept");
    assert(md1.includes("# Yechim\n") && md1.includes("# Yechim 2\n") && md1.includes('original_lang: "ru"'), "solutions + original");
    assert(md1.includes('methods: ["old-M000001"]') && !/^# Javob$/m.test(md1), "methods / no answer");
    const md3 = await zipA.file(`problems/OLD-${codes[3]}.md`)!.async("string");
    assert(!md3.includes("# Javob") && !md3.includes("# Yechim"), "blank sections dropped");
    assert(md3.includes("level: 0"), "level 0 kept");
    const mdNoLevel = await zipA.file(`problems/OLD-${codes[2]}.md`)!.async("string");
    assert(!mdNoLevel.includes("level:"), "null level not written");
    // The loose (unreferenced) image: its own file, an images/ ref at the end of # Shart.
    assert(
      /\n\n!\[\]\(images\/OLD-P\d+_2\.png\)\n\n# Javob/.test(mdNoLevel) || /\n\n!\[\]\(images\/OLD-P\d+_2\.png\)\n*$/.test(mdNoLevel.split("# Yechim")[0]!),
      `loose image ref:\n${mdNoLevel}`
    );
    for (const n of mdNames) {
      const t = await zipA.file(n)!.async("string");
      assert(!hasStorageRef(t) && !t.includes("](r2:"), `${n} still has an r2: ref`);
    }
    // index.csv image_count = the image files of that problem in its ZIP.
    for (const r of manifest.index) {
      const stem = r.external_id.replace(/[^A-Za-z0-9._-]/g, "_");
      const files = imgs.filter((n) => n.startsWith(`images/${stem}_`)).length;
      assert(r.image_count === files, `${r.platform_code} image_count ${r.image_count} ≠ ${files} files`);
    }
    await verifyPartZip(zipA, { file: "problems_01.zip", problems: manifest.parts[0]!.count, images: manifest.parts[0]!.imageCount });
    assert(manifest.missingImages.length === 0, "nothing missing");
    console.log("[3] files: <external_id>.md, images/<external_id>_<n>.png, old- slugs, empty sections omitted, no BOM");

    // ---- Taxonomy files -----------------------------------------------
    assert(tax.files.has("taksonomiya.xlsx"), "taksonomiya.xlsx");
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(tax.files.get("taksonomiya.xlsx")!).buffer as ArrayBuffer);
    assert(wb.worksheets.map((w) => w.name).join("|") === "mavzular|manbalar|yosh toifalari|metodlar", "sheets");
    const sSheet = wb.getWorksheet("manbalar")!;
    const head = (sSheet.getRow(1).values as unknown[]).slice(1).join(",");
    assert(head === "slug,name,parent_slug,description,code,full_path,problem_count", `headers ${head}`);
    const sRows = [2, 3, 4, 5].map((r) => (sSheet.getRow(r).values as unknown[]).slice(1));
    assert(sRows[0]![0] === "old-S000001" && sRows[1]![0] === "old-S000002" && sRows[1]![2] === "old-S000001", "parent first, old- slug");
    assert(sRows[2]![5] === "OLD › Kitob › Лагерь-2022" && Number(sRows[2]![6]) === 3, `full_path/count ${sRows[2]}`);
    assert(sRows[3]![0] === "M3781", "own slug kept");
    assert(tax.warnings.length === 0, JSON.stringify(tax.warnings));
    console.log("[4] taksonomiya.xlsx: 4 sheets, import columns + code/full_path/problem_count, parents first");

    // ---- Tests export (empty) ------------------------------------------
    assert(tst.count === 0 && tst.files.has("tests.xlsx"), "tests.xlsx even when empty");
    const tr = await validateTestsXlsx(tst.files.get("tests.xlsx")!, A);
    assert(tr.bundleErrors.join() === "Faylda hech qanday qator topilmadi", `empty tests.xlsx: ${tr.bundleErrors}`);
    console.log("[5] tests.xlsx: header row only, readable by the tests importer");

    // ---- Round trip into the empty bank B ------------------------------
    const kinds: [string, TaxonomyKind][] = [
      ["taxonomy/1_manbalar.xlsx", "sources"],
      ["taxonomy/2_mavzular.xlsx", "topics"],
      ["taxonomy/3_yosh_toifalari.xlsx", "age_categories"],
    ];
    const importTaxonomy = async () => {
      const res: { created: number; updated: number }[] = [];
      for (const [file, kind] of kinds) {
        const parsed = await parseTaxonomyXlsx(tax.files.get(file)!, kind);
        const report = await validateTaxonomyBundle(parsed, B);
        assert(report.bundleErrors.length === 0 && report.errorCount === 0, `${file}: ${JSON.stringify(report)}`);
        const rows = await executeTaxonomyImport(kind, report, B);
        res.push({
          created: rows.filter((r) => r.status === "created").length,
          updated: rows.filter((r) => r.status === "updated").length,
        });
      }
      return res;
    };
    const t1 = await importTaxonomy();
    assert(t1.every((r) => r.updated === 0) && t1.map((r) => r.created).join() === "4,3,2", JSON.stringify(t1));

    const importProblems = async () => {
      const bundle = await parseBundle(builtParts[0]!.zip);
      assert(bundle.bundleErrors.length === 0, JSON.stringify(bundle.bundleErrors));
      const validation = await validateBundle(bundle, B);
      assert(validation.errorCount === 0, JSON.stringify(validation.problems.filter((p) => p.status === "error")));
      return { validation, result: await executeImport({ bundle, validation, uploadedBy: B, upload }) };
    };
    const first = await importProblems();
    assert(first.result.createdCodes.length === 4 && first.result.updatedCodes.length === 0, JSON.stringify(first.result));
    console.log("[6] taxonomy XLSX + problems ZIP import into an empty bank without errors");

    // ---- Compare field by field -----------------------------------------
    const load = async (owner: string) => {
      const ps = await db.select().from(problems).where(eq(problems.createdBy, owner)).orderBy(asc(problems.code));
      const ids = ps.map((p) => p.id);
      const [sol, pt, pa, im, src, tp, ag] = await Promise.all([
        db.select().from(problemSolutions).where(inArray(problemSolutions.problemId, ids)).orderBy(asc(problemSolutions.position)),
        db.select().from(problemTopics).where(inArray(problemTopics.problemId, ids)),
        db.select().from(problemAgeCategories).where(inArray(problemAgeCategories.problemId, ids)),
        db.select().from(images).where(inArray(images.problemId, ids)),
        db.select().from(sources).where(eq(sources.ownerId, owner)),
        db.select().from(topics).where(eq(topics.ownerId, owner)),
        db.select().from(ageCategories).where(eq(ageCategories.ownerId, owner)),
      ]);
      const path = (list: { id: string; name: string; parentId: string | null }[], id: string): string => {
        const n = list.find((x) => x.id === id)!;
        return n.parentId ? `${path(list, n.parentId)} › ${n.name}` : n.name;
      };
      return { ps, sol, pt, pa, im, src, tp, ag, path };
    };
    const SA = await load(A);
    const SB = await load(B);
    const byExt = new Map(SB.ps.map((p) => [p.externalId, p]));
    const bytesA = (k: string) => store.get(k);
    const bytesB = (k: string) => uploaded.get(k);
    for (const pa of SA.ps) {
      const ext = pa.externalId ?? `OLD-${pa.code}`;
      const pb = byExt.get(ext);
      assert(pb, `imported ${ext}`);
      const solsA = SA.sol.filter((s) => s.problemId === pa.id && s.bodyMd.trim()).map((s) => normalize(s.bodyMd, bytesA));
      const solsB = SB.sol.filter((s) => s.problemId === pb.id).map((s) => normalize(s.bodyMd, bytesB));
      const loose = SA.im.filter((i) => i.problemId === pa.id && !pa.bodyMd.includes(i.storageKey));
      const expectedBody = normalize([pa.bodyMd, ...loose.map((i) => `![](r2:${i.storageKey})`)].join("\n\n"), bytesA);
      assert(normalize(pb.bodyMd, bytesB) === expectedBody, `${ext} body:\n${pb.bodyMd}\n---\n${expectedBody}`);
      assert(normalize(pb.answerMd, bytesB) === (pa.answerMd?.trim() ? normalize(pa.answerMd, bytesA) : null), `${ext} answer`);
      assert(pb.originalMd === pa.originalMd && pb.originalLang === pa.originalLang, `${ext} original`);
      assert(JSON.stringify(solsB) === JSON.stringify(solsA), `${ext} solutions ${JSON.stringify({ solsA, solsB })}`);
      assert(pb.level === pa.level, `${ext} level`);
      assert((pa.sourceId && SA.path(SA.src, pa.sourceId)) === (pb.sourceId && SB.path(SB.src, pb.sourceId)), `${ext} source`);
      const names = (S: typeof SA, list: { topicId?: string; ageCategoryId?: string }[], kind: "tp" | "ag") =>
        list
          .map((x) => S.path((kind === "tp" ? S.tp : S.ag.map((a) => ({ ...a, parentId: null }))), (x.topicId ?? x.ageCategoryId)!))
          .sort()
          .join("|");
      assert(
        names(SA, SA.pt.filter((x) => x.problemId === pa.id), "tp") === names(SB, SB.pt.filter((x) => x.problemId === pb.id), "tp"),
        `${ext} topics`
      );
      assert(
        names(SA, SA.pa.filter((x) => x.problemId === pa.id), "ag") === names(SB, SB.pa.filter((x) => x.problemId === pb.id), "ag"),
        `${ext} ages`
      );
      const imgCount = (md: (string | null)[]) => new Set(md.flatMap((m) => [...(m ?? "").matchAll(/\(r2:([^)\s]+)\)/g)].map((x) => x[1]))).size;
      const all = (p: typeof pa, sol: typeof SA.sol) => [p.bodyMd, p.answerMd, p.originalMd, ...sol.filter((s) => s.problemId === p.id).map((s) => s.bodyMd)];
      assert(imgCount(all(pb, SB.sol)) === new Set([...SA.im.filter((i) => i.problemId === pa.id).map((i) => i.storageKey), ...all(pa, SA.sol).flatMap((m) => [...(m ?? "").matchAll(/\(r2:([^)\s]+)\)/g)].map((x) => x[1]))]).size, `${ext} image count`);
    }
    // Byte level: formula / Cyrillic / Uzbek statements identical.
    for (const i of [0, 1, 3]) {
      const pa = SA.ps.find((p) => p.code === codes[i])!;
      const pb = byExt.get(pa.externalId ?? `OLD-${pa.code}`)!;
      assert(Buffer.from(pb.bodyMd, "utf8").equals(Buffer.from(pa.bodyMd, "utf8")), `${pa.code} body bytes`);
    }
    console.log("[7] round trip: statement, answer, solutions, original, images, source, topics, ages, level identical");

    // ---- Second import: upsert only ------------------------------------
    const t2 = await importTaxonomy();
    assert(t2.every((r) => r.created === 0), `taxonomy re-import created rows: ${JSON.stringify(t2)}`);
    const second = await importProblems();
    assert(second.validation.problems.every((p) => p.action === "update"), "second import = updates");
    assert(second.result.createdCodes.length === 0 && second.result.updatedCodes.length === 4, JSON.stringify(second.result));
    const nB = (await db.select({ id: problems.id }).from(problems).where(eq(problems.createdBy, B))).length;
    assert(nB === 4, `bank B has ${nB} problems after re-import`);
    console.log("[8] re-import: 0 new problems / taxonomy rows (upsert by external_id and slug)");

    // ---- Tests with rows -------------------------------------------------
    await db.transaction((tx) =>
      insertTestsBulk(
        tx,
        [
          parseTestInput({
            kind: "closed",
            bodyMd: "$\\frac{1}{2}$ nimaga teng? Ответ:",
            explanationMd: "Izoh",
            topicIds: [tLeaf!.id],
            ageCategoryIds: [a1!.id],
            level: 1,
            sourceId: sLeaf!.id,
            options: [
              { bodyMd: "0.5", isCorrect: true },
              { bodyMd: "2", isCorrect: false },
            ],
          }),
          parseTestInput({
            kind: "open",
            bodyMd: "2+2?",
            topicIds: [tLeaf2!.id],
            ageCategoryIds: [],
            answers: [
              { text: "4", matchMode: "number", tolerance: 0.1 },
              { text: "4.0", matchMode: "number", tolerance: 0.1 },
            ],
          }),
        ],
        A
      )
    );
    const tst2 = await buildTestsExport({ ownerId: A, baseUrl: "", fetchBytes });
    assert(tst2.count === 2 && tst2.files.has("tests.xlsx") && tst2.warnings.length === 0, JSON.stringify(tst2.warnings));
    const tv = await validateTestsXlsx(tst2.files.get("tests.xlsx")!, B);
    assert(tv.bundleErrors.length === 0 && tv.okCount === 2, `tests.xlsx into bank B: ${JSON.stringify(tv.rows)}`);
    const [closedIn, openIn] = tv.items.map((i) => i.input);
    assert(closedIn!.kind === "closed" && closedIn!.options[0]!.isCorrect && closedIn!.bodyMd === "$\\frac{1}{2}$ nimaga teng? Ответ:", "closed test");
    assert(openIn!.kind === "open" && openIn!.answers.length === 2 && openIn!.answers[0]!.matchMode === "number" && openIn!.answers[0]!.tolerance === 0.1, "open test");
    assert(tv.rows.every((r) => r.externalId?.startsWith("OLD-T")), "tests external_id OLD-<code>");
    await db.delete(testQuestions).where(eq(testQuestions.ownerId, A));
    console.log("[8b] tests.xlsx with a closed and an open question validates against the target bank");

    // ---- Filters -------------------------------------------------------
    const bySource = await buildManifest({ ownerId: A, filter: { sourceId: sBook!.id }, baseUrl: "", sizeOf });
    assert(bySource.total === 3, `source subtree filter ${bySource.total}`);
    const byTopic = await buildManifest({ ownerId: A, filter: { topicId: tLeaf2!.id }, baseUrl: "", sizeOf });
    assert(byTopic.total === 2, `topic filter ${byTopic.total}`);
    const byTopicRoot = await buildManifest({ ownerId: A, filter: { topicId: tRoot!.id }, baseUrl: "", sizeOf });
    assert(byTopicRoot.total === 4, `topic subtree filter ${byTopicRoot.total}`);
    const byAge = await buildManifest({ ownerId: A, filter: { ageCategoryId: a2!.id }, baseUrl: "", sizeOf });
    assert(byAge.total === 2, `age filter ${byAge.total}`);
    console.log("[9] filters: source/topic subtree and age category");

    // ---- Byte split -----------------------------------------------------
    // Only the solution image's size is asked from storage (the others are
    // `images` rows); pretend it is 30 MB: its problem gets a part of its
    // own (and an error: it can't fit any ZIP), neighbours go around it.
    const huge: SizeOf = async () => 30 * 1024 * 1024;
    const split = await buildManifest({ ownerId: A, filter: {}, baseUrl: "", sizeOf: huge });
    assert(split.parts.map((p) => p.count).join() === "2,1,1", `byte split ${JSON.stringify(split.parts)}`);
    assert(split.warnings.some((w) => w.ref === codes[2] && w.level === "xato" && /MB/.test(w.message)), "oversize warned");
    console.log("[10] parts also split by size (24 MB budget)");

    // ---- 500 split --------------------------------------------------------
    const [cs] = await db.insert(sources).values({ ownerId: C, code: "S000001", name: "Bank" }).returning();
    const [ct] = await db.insert(topics).values({ ownerId: C, code: "T000001", name: "Mavzu" }).returning();
    const [ca] = await db.insert(ageCategories).values({ ownerId: C, code: "A000001", name: "Hamma" }).returning();
    const many = await nextProblemCodes(1001);
    for (let i = 0; i < many.length; i += 250) {
      const ins = await db
        .insert(problems)
        .values(many.slice(i, i + 250).map((code) => ({ code, bodyMd: `Masala ${code}`, sourceId: cs!.id, createdBy: C })))
        .returning({ id: problems.id });
      await db.insert(problemTopics).values(ins.map((p) => ({ problemId: p.id, topicId: ct!.id })));
      await db.insert(problemAgeCategories).values(ins.map((p) => ({ problemId: p.id, ageCategoryId: ca!.id })));
    }
    const big = await buildManifest({ ownerId: C, filter: {}, baseUrl: "", sizeOf });
    assert(big.total === 1001 && big.index.length === 1001, "1001 problems");
    assert(
      big.parts.map((p) => `${p.file}:${p.count}`).join() === "problems_01.zip:500,problems_02.zip:500,problems_03.zip:1",
      JSON.stringify(big.parts)
    );
    const p2 = await buildPart({ ownerId: C, filter: {}, baseUrl: "", from: big.parts[1]!.from, to: big.parts[1]!.to, fetchBytes });
    assert(p2.count === 500, `part 2 ${p2.count}`);
    const b2 = await parseBundle(p2.zip);
    assert(b2.problems.length === 500 && b2.bundleErrors.length === 0, "part 2 parses (≤ 500)");
    assert(big.index[500]!.zip_file === "problems_02.zip", "index zip_file");
    console.log("[11] 1001 problems → 500 + 500 + 1, each part parses");

    // ---- Streaming: images are fetched as the ZIP is read ----------------
    {
      const keys = Array.from({ length: 40 }, (_, i) => `problems/stream/${i}.png`);
      keys.forEach((k, i) => store.set(k, png(100 + i, 512 * 1024)));
      const many2 = await nextProblemCodes(4);
      const ins = await db
        .insert(problems)
        .values(
          many2.map((code, j) => ({
            code,
            bodyMd: keys.slice(j * 10, j * 10 + 10).map((k) => `![](r2:${k})`).join("\n\n"),
            sourceId: cs!.id,
            createdBy: C,
          }))
        )
        .returning({ id: problems.id });
      await db.insert(problemTopics).values(ins.map((p) => ({ problemId: p.id, topicId: ct!.id })));
      await db.insert(problemAgeCategories).values(ins.map((p) => ({ problemId: p.id, ageCategoryId: ca!.id })));
      let fetchedN = 0;
      const counting: FetchBytes = async (k) => {
        fetchedN++;
        return fetchBytes(k);
      };
      const sp = await streamPart({ ownerId: C, filter: {}, baseUrl: "", from: many2[0]!, to: many2[3]!, fetchBytes: counting });
      assert(sp.count === 4 && sp.plannedImages === 40, `stream plan ${sp.count}/${sp.plannedImages}`);
      const reader = sp.stream.getReader();
      const first = await reader.read();
      const ahead = fetchedN;
      assert(ahead <= 6, `only a few images fetched ahead (${ahead})`);
      const chunks: Uint8Array[] = [first.value!];
      for (;;) {
        const r = await reader.read();
        if (r.done) break;
        chunks.push(r.value);
      }
      const zipBytes = Buffer.concat(chunks);
      const sb = await parseBundle(new Uint8Array(zipBytes));
      assert(sb.bundleErrors.length === 0 && sb.problems.length === 4 && sb.images.size === 40, `streamed zip parses: ${sb.bundleErrors}`);
      const z = await JSZip.loadAsync(zipBytes);
      const b0 = await z.file(`images/OLD-${many2[0]}_1.png`)!.async("uint8array");
      assert(sha1(b0) === sha1(store.get(keys[0]!)!), "streamed image bytes");
      assert((await sp.done).imageCount === 40, "done count");
      console.log(`[11b] part streams: 40 × 512 KB images, ${ahead} fetched before the first chunk, ZIP parses`);
    }

    // ---- Images that must never be lost ----------------------------------
    {
      const [okCode, lostCode] = await nextProblemCodes(2);
      const [cs2] = await db.insert(sources).values({ ownerId: C, code: "S000002", name: "Rasmlar" }).returning();
      // A key the ref regex can't match (space, parentheses): still a file.
      const odd = "problems/mcp/Rasm (1) a.png";
      const lost = "problems/mcp/yoq-rasm.png";
      store.set(odd, png(7, 70));
      const ins = await db
        .insert(problems)
        .values([
          { code: okCode!, bodyMd: "Havolasiz rasm bor.", sourceId: cs2!.id, createdBy: C },
          { code: lostCode!, bodyMd: "Rasmi omborda yo'q.", sourceId: cs2!.id, createdBy: C },
        ])
        .returning({ id: problems.id });
      await db.insert(problemTopics).values(ins.map((p) => ({ problemId: p.id, topicId: ct!.id })));
      await db.insert(problemAgeCategories).values(ins.map((p) => ({ problemId: p.id, ageCategoryId: ca!.id })));
      await db.insert(images).values([
        { problemId: ins[0]!.id, storageKey: odd, sizeBytes: 70, originalFilename: "a.png", mimeType: "image/png" },
        { problemId: ins[1]!.id, storageKey: lost, sizeBytes: 50, originalFilename: "b.png", mimeType: "image/png" },
      ]);

      const okPart = await buildPart({ ownerId: C, filter: {}, baseUrl: "", from: okCode!, to: okCode!, fetchBytes });
      const zo = await JSZip.loadAsync(okPart.zip);
      const mdOk = await zo.file(`problems/OLD-${okCode}.md`)!.async("string");
      assert(mdOk.includes(`Havolasiz rasm bor.\n\n![](images/OLD-${okCode}_1.png)\n`) && !hasStorageRef(mdOk), mdOk);
      assert(sha1(await zo.file(`images/OLD-${okCode}_1.png`)!.async("uint8array")) === sha1(store.get(odd)!), "odd-key image bytes");
      const ob = await parseBundle(okPart.zip);
      assert(ob.bundleErrors.length === 0 && ob.images.size === 1, `odd-key part parses: ${ob.bundleErrors}`);

      // An image storage can't give: the part fails, no ZIP is completed.
      let failed: unknown = null;
      try {
        await buildPart({ ownerId: C, filter: {}, baseUrl: "", from: lostCode!, to: lostCode!, fetchBytes });
      } catch (e) {
        failed = e;
      }
      assert(failed instanceof ExportImageError && failed.key === lost && failed.code === lostCode, `missing image stops: ${failed}`);
      // Over HTTP the part still closes as a valid ZIP, ending with the error file.
      const fz = await JSZip.loadAsync(
        await streamToBytes((await streamPart({ ownerId: C, filter: {}, baseUrl: "", from: okCode!, to: lostCode!, fetchBytes })).stream)
      );
      const fnames = Object.keys(fz.files);
      assert(
        fnames.at(-1) === EXPORT_ERROR_FILE && !fnames.some((n) => n.includes(lostCode!)),
        `failed part ends with the error file, nothing of the failed problem: ${fnames}`
      );
      assert((await fz.file(EXPORT_ERROR_FILE)!.async("string")).includes(lost), "error file names the key");
      let told: unknown = null;
      try {
        await verifyPartZip(fz, { file: "problems_01.zip", problems: 2, images: 2 });
      } catch (e) {
        told = e;
      }
      assert(told instanceof ExportIntegrityError && told.message.includes(lost), `browser check reports the reason: ${told}`);
      // A body ref to a missing key is caught already at plan time.
      await db.update(problems).set({ bodyMd: "Rasm: ![](r2:problems/mcp/yoq-2.png)" }).where(eq(problems.id, ins[1]!.id));
      const m2 = await buildManifest({ ownerId: C, filter: { sourceId: cs2!.id }, baseUrl: "", sizeOf });
      assert(
        m2.missingImages.length === 1 && m2.missingImages[0]!.code === lostCode && m2.missingImages[0]!.key === "problems/mcp/yoq-2.png",
        `missingImages ${JSON.stringify(m2.missingImages)}`
      );

      // The guard itself, and the part check.
      let guard: unknown = null;
      try {
        assertNoStorageRefs("x.md", "Matn\n\n![](r2:problems/mcp/k.png)\n");
      } catch (e) {
        guard = e;
      }
      assert(guard instanceof ExportIntegrityError, "](r2: in an .md stops the export");
      let short: unknown = null;
      try {
        await verifyPartZip(zo, { file: "p.zip", problems: 1, images: 2 });
      } catch (e) {
        short = e;
      }
      assert(short instanceof ExportIntegrityError, "fewer image files than planned stops the export");
      // Plan requests stay inside a Worker's subrequest budget: at most
      // MAX_PLAN_LOOKUPS storage lookups; parts hold ≤ PART_LIMITS.maxImages.
      let lookups = 0;
      const counted: SizeOf = async (k) => {
        lookups++;
        return sizeOf(k);
      };
      const mC = await buildManifest({ ownerId: C, filter: {}, baseUrl: "", sizeOf: counted });
      assert(lookups <= MAX_PLAN_LOOKUPS, `plan made ${lookups} lookups`);
      assert(mC.parts.every((pt) => pt.imageCount <= PART_LIMITS.maxImages), `part images ${mC.parts.map((p) => p.imageCount)}`);
      assert(mC.parts.filter((pt) => pt.imageCount > 0).length >= 2, "40+ images split over parts");
      await db.delete(problems).where(inArray(problems.id, ins.map((p) => p.id)));
      console.log("[11c] loose image under any key → images/ file + ref; missing image or r2: ref → export stops");
    }

    // ---- Pure doc builder ---------------------------------------------
    const doc = problemMarkdown({
      externalId: "x", level: null, sourceSlug: "1.50", ageSlugs: ["a"], topicSlugs: ["t"], methodSlugs: [],
      originalLang: "ru", platformCode: "P1", createdAt: new Date(0), body: "b", answer: "", solutions: [""], original: null,
    });
    assert(doc.includes('source: "1.50"') && !doc.includes("original_lang") && !doc.includes("# Javob") && !doc.includes("# Yechim"), doc);
    console.log("[12] numeric-looking slugs quoted; original_lang only with # Asl matn");

    console.log("\nSmoke: PASSED");
  } finally {
    // Cleanup: problems (junctions cascade), taxonomy, users.
    await db.delete(problems).where(inArray(problems.createdBy, owners));
    await db.delete(testQuestions).where(inArray(testQuestions.ownerId, owners));
    for (const t of [topics, sources, methods] as const) {
      await db.update(t).set({ parentId: null }).where(inArray(t.ownerId, owners));
      await db.delete(t).where(inArray(t.ownerId, owners));
    }
    await db.delete(ageCategories).where(inArray(ageCategories.ownerId, owners));
    await db.delete(auditLog).where(inArray(auditLog.actorId, owners));
    await db.delete(users).where(inArray(users.id, owners));
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    console.log("Smoke: FAILED");
    process.exit(1);
  });
