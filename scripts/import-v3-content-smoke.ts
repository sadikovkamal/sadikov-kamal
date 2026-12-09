// Smoke for import v3 content (items 5–8): `# Javob` / `# Asl matn`
// sections and original_lang, up to 10 images per problem incl. sanitized
// SVG, the tests ZIP (tests.xlsx + images/) with manba / rasm / asl_matn /
// asl_til, and the source leaf rule counting tests. Stub uploader: R2 is
// never touched. Cleans up what it creates.
//
// Run: NODE_OPTIONS="--conditions=react-server" npx tsx scripts/import-v3-content-smoke.ts

import "../src/db/load-env";

import ExcelJS from "exceljs";
import JSZip from "jszip";
import { and, eq, like } from "drizzle-orm";
import { db } from "../src/db";
import { ageCategories, problems, sources, testQuestions, topics } from "../src/db/schema";
import { parseBundle, splitSections } from "../src/lib/import/parse";
import { validateBundle } from "../src/lib/import/validate";
import { executeImport, type ImageUploader } from "../src/lib/import/execute";
import { validateTestsXlsx } from "../src/lib/tests/tests-xlsx";
import { executeTestsImport } from "../src/lib/tests/import";
import { hasAttachments } from "../src/lib/taxonomy/mutations";
import { parentIdSet } from "../src/lib/taxonomy/hierarchy";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const GIF = new TextEncoder().encode("GIF89a....");
const SVG = new TextEncoder().encode(
  '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script><circle r="4"/></svg>'
);
const BAD_SVG = new TextEncoder().encode('<!DOCTYPE svg [<!ENTITY x "y">]><svg>&x;</svg>');

/** Records what reached "storage" so SVG sanitizing can be checked. */
const stored = new Map<string, Uint8Array>();
const recordingUpload: ImageUploader = async (bytes, prefix) => {
  const isSvg = bytes[0] === 0x3c;
  const key = `${prefix}/stub${Math.random().toString(36).slice(2, 10)}.${isSvg ? "svg" : "png"}`;
  stored.set(key, bytes);
  return { storageKey: key, sizeBytes: bytes.byteLength, mimeType: isSvg ? "image/svg+xml" : "image/png" };
};

async function zipOf(files: Record<string, string | Uint8Array>): Promise<Uint8Array> {
  const z = new JSZip();
  for (const [name, body] of Object.entries(files)) z.file(name, body);
  return new Uint8Array(await z.generateAsync({ type: "uint8array" }));
}

async function sheet(headers: string[], rows: unknown[][]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Testlar");
  ws.addRow(headers);
  for (const r of rows) ws.addRow(r);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

async function main() {
  const OWNER = (await db.query.users.findFirst({
    where: (u, { eq }) => eq(u.email, "admin@example.com"),
  }))?.id;
  assert(OWNER, "seeded admin missing — run npm run db:seed");
  const tag = `V3C${Date.now()}`;

  const allSources = await db
    .select({ id: sources.id, code: sources.code, parentId: sources.parentId, slug: sources.slug })
    .from(sources)
    .where(eq(sources.ownerId, OWNER));
  const src = allSources.find((s) => !parentIdSet(allSources).has(s.id));
  const allTopics = await db
    .select({ id: topics.id, code: topics.code, parentId: topics.parentId })
    .from(topics)
    .where(eq(topics.ownerId, OWNER));
  const leaf = allTopics.find((t) => !parentIdSet(allTopics).has(t.id));
  const [age] = await db.select().from(ageCategories).where(eq(ageCategories.ownerId, OWNER)).limit(1);
  assert(src && leaf && age, "taxonomy empty — run npm run db:seed");
  const srcSlug = `${tag}.src`;
  const oldSlug = src.slug;
  await db.update(sources).set({ slug: srcSlug }).where(eq(sources.id, src.id));
  const fm = (extra = "") =>
    `---\n${extra}source: ${src.code}\nage_categories: [${age.code}]\ntopics: [${leaf.code}]\n---\n\n`;

  try {
    // [1] sections
    const s = splitSections(
      "# Shart\n\nB\n\n# Javob\n\n$42$\n\n# Yechim\n\nS1\n\n# Yechim 2\n\nS2\n\n# Asl matn\n\nНайдите\n"
    );
    assert(s.body === "B" && s.answer === "$42$" && s.original === "Найдите", JSON.stringify(s));
    assert(s.solutions.join("|") === "S1|S2" && s.errors.length === 0, JSON.stringify(s));
    const late = splitSections("# Shart\n\nB\n\n# Yechim\n\nS\n\n# Javob\n\nA\n\n# Javob\n\nA2\n");
    assert(late.errors.some((e) => e.includes("oldin")) && late.errors.some((e) => e.includes("ortiq")), JSON.stringify(late.errors));
    const v2 = splitSections("# Shart\n\nB\n\n# Yechim (1-usul)\n\nS1\n\n# Yechimlar\n\nnot a heading\n");
    assert(v2.solutions.length === 1 && v2.solutions[0]!.includes("# Yechimlar"), JSON.stringify(v2));
    assert(splitSections("# Shart\n\nB\n```\n# Javob\n```\n").answer === null, "fenced # Javob");
    console.log("[1] # Shart / # Javob / # Yechim N / # Asl matn split; order errors; v2 headings unchanged");

    // [2] problem with answer, original, 3 images (PNG, sanitized SVG, GIF).
    const good = await parseBundle(
      await zipOf({
        "problems.md":
          `${fm(`external_id: ${tag}-1\noriginal_lang: ru\n`)}# Shart\n\n${tag} body ![a](images/a.png)\n\n` +
          `# Javob\n\n$x=2$ ![s](images/s.svg)\n\n# Yechim\n\nsol ![g](images/g.gif)\n\n# Asl matn\n\nНайдите $x$.\n`,
        "images/a.png": PNG,
        "images/s.svg": SVG,
        "images/g.gif": GIF,
      })
    );
    const svgClean = new TextDecoder().decode(good.images.get("s.svg"));
    assert(!svgClean.includes("script") && !svgClean.includes("onload") && svgClean.includes("<circle"), svgClean);
    const gv = await validateBundle(good, OWNER);
    assert(gv.errorCount === 0, JSON.stringify(gv.problems[0]!.errors));
    stored.clear();
    const res = await executeImport({ bundle: good, validation: gv, uploadedBy: OWNER, upload: recordingUpload });
    assert(res.createdCodes.length === 1, JSON.stringify(res));
    const p = await db.query.problems.findFirst({ where: eq(problems.code, res.createdCodes[0]!) });
    assert(p!.answerMd!.startsWith("$x=2$ ![s](r2:") && p!.originalMd === "Найдите $x$." && p!.originalLang === "ru", JSON.stringify(p));
    assert(!p!.bodyMd.includes("Javob") && !p!.bodyMd.includes("Найдите"), p!.bodyMd);
    const svgKey = [...stored.keys()].find((k) => k.endsWith(".svg"))!;
    assert(!new TextDecoder().decode(stored.get(svgKey)).includes("script"), "raw SVG reached storage");
    console.log("[2] answer, original text + lang stored; images rewritten; SVG stored sanitized");

    // [3] errors: >10 images, bad SVG, unknown format, lang without text, bad lang.
    const many = Array.from({ length: 11 }, (_, i) => `![](images/i${i}.png)`).join(" ");
    const files: Record<string, string | Uint8Array> = {
      "problems/1.md": `${fm()}# Shart\n\n${many}\n`,
      "problems/2.md": `${fm()}# Shart\n\nx ![](images/bad.svg)\n`,
      "problems/3.md": `${fm()}# Shart\n\nx\n\n# Javob\n\n![](images/note.png)\n`,
      "problems/4.md": `${fm("original_lang: ru\n")}# Shart\n\nx\n`,
      "problems/5.md": `${fm("original_lang: Russian\n")}# Shart\n\nx\n\n# Asl matn\n\ny\n`,
      "images/bad.svg": BAD_SVG,
      "images/note.png": new TextEncoder().encode("just text"),
    };
    for (let i = 0; i < 11; i++) files[`images/i${i}.png`] = PNG;
    const bad = await validateBundle(await parseBundle(await zipOf(files)), OWNER);
    const errs = (i: number) => bad.problems[i]!.errors.join(" | ");
    assert(errs(0).includes("ko'pi bilan 10 ta rasm"), errs(0));
    assert(errs(1).includes("images/bad.svg") && errs(1).includes("ENTITY"), errs(1));
    assert(errs(2).includes("Javob") && errs(2).includes("formati"), errs(2));
    assert(errs(3).includes("# Asl matn"), errs(3));
    assert(errs(4).includes("original_lang"), errs(4));
    assert(bad.okCount === 0, `ok=${bad.okCount}`);
    console.log("[3] >10 images, unsafe SVG, unknown format, lang without text, bad lang reported");

    // [4] tests ZIP: rasm, inline image, manba by slug, asl_matn/asl_til.
    const H = ["turi", "savol", "a", "b", "javob", "external_id", "manba", "rasm", "asl_matn", "asl_til"];
    const zip = await zipOf({
      "tests.xlsx": await sheet(H, [
        ["yopiq", `${tag} t1`, "![](images/o.svg)", "2", "A", `${tag}-t1`, srcSlug, "q.png", "Сколько?", "ru"],
        ["ochiq", `${tag} t2`, "", "", "5", "", "", "", "", ""],
      ]),
      "images/q.png": PNG,
      "images/o.svg": SVG,
    });
    const tr = await validateTestsXlsx(zip, OWNER);
    assert(tr.errorCount === 0 && tr.okCount === 2, JSON.stringify(tr.rows));
    stored.clear();
    const trows = await executeTestsImport(tr.items, OWNER, { images: tr.images, upload: recordingUpload });
    assert(trows.every((r) => r.status === "created"), JSON.stringify(trows));
    const t1 = await db.query.testQuestions.findFirst({
      where: and(eq(testQuestions.ownerId, OWNER), eq(testQuestions.externalId, `${tag}-t1`)),
      with: undefined,
    });
    assert(t1!.bodyMd.includes("![](r2:tests/imported/") && t1!.sourceId === src.id, JSON.stringify(t1));
    assert(t1!.originalMd === "Сколько?" && t1!.originalLang === "ru", JSON.stringify(t1));
    assert([...stored.keys()].every((k) => k.startsWith("tests/imported/")), [...stored.keys()].join());
    assert(await hasAttachments(db, sources, src.id), "source with tests must count as busy");
    console.log("[4] tests ZIP: rasm + inline images uploaded, manba by slug, asl_matn/asl_til stored");

    // [5] plain XLSX with rasm → error; asl_til alone → error; bad manba.
    const plain = await validateTestsXlsx(
      await sheet(H, [
        ["ochiq", `${tag} p1`, "", "", "1", "", "", "x.png", "", ""],
        ["ochiq", `${tag} p2`, "", "", "1", "", "", "", "", "ru"],
        ["ochiq", `${tag} p3`, "", "", "1", "", "no-such-src", "", "", ""],
      ]),
      OWNER
    );
    assert(plain.rows[0]!.errors.some((e) => e.includes("ZIP")), JSON.stringify(plain.rows[0]));
    assert(plain.rows[1]!.errors.some((e) => e.includes("asl_matn")), JSON.stringify(plain.rows[1]));
    assert(plain.rows[2]!.errors.some((e) => e.includes("Manba topilmadi")), JSON.stringify(plain.rows[2]));
    console.log("[5] plain XLSX: rasm needs ZIP, asl_til needs asl_matn, unknown manba reported");

    // [6] upsert clears manba/original when the cells are empty.
    const up = await validateTestsXlsx(
      await sheet(H, [["yopiq", `${tag} t1 v2`, "1", "2", "B", `${tag}-t1`, "", "", "", ""]]),
      OWNER
    );
    assert(up.rows[0]!.action === "update", "update");
    await executeTestsImport(up.items, OWNER, { images: up.images, upload: recordingUpload });
    const t1b = await db.query.testQuestions.findFirst({ where: eq(testQuestions.id, t1!.id) });
    assert(t1b!.sourceId === null && t1b!.originalMd === null && !t1b!.bodyMd.includes("r2:"), JSON.stringify(t1b));
    console.log("[6] re-import replaces manba / asl_matn / images");
  } finally {
    await db.delete(testQuestions).where(and(eq(testQuestions.ownerId, OWNER), like(testQuestions.bodyMd, `${tag}%`)));
    await db.delete(problems).where(and(eq(problems.createdBy, OWNER), like(problems.bodyMd, `${tag}%`)));
    await db.update(sources).set({ slug: oldSlug }).where(eq(sources.id, src.id));
  }

  console.log("\nImport v3 content smoke: PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error("Import v3 content smoke FAILED:", e);
  process.exit(1);
});
