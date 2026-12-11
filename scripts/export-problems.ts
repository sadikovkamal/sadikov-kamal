// Temporary export from the command line (same code as /admin/export —
// see src/lib/export/config.ts). Writes export_YYYYMMDD-HHMM.zip with
// problems_NN.zip parts, taksonomiya.xlsx, taxonomy/*.xlsx, tests.xlsx,
// index.csv, ogohlantirishlar.csv and README.txt. Reads the database and
// R2 only; adds one audit_log row (actor: none, details.via = "cli").
//
// Run (production: DATABASE_URL + R2_* in the environment / .env.local):
//   NODE_OPTIONS="--conditions=react-server" npx tsx scripts/export-problems.ts \
//     --owner teacher@example.com [--source S000002] [--topic T000562] [--age A000007] \
//     [--out ./export] [--deep]
//
// --source/--topic/--age take a code or slug and include the node's subtree.

import "../src/db/load-env";

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import JSZip from "jszip";
import { and, eq } from "drizzle-orm";
import { db } from "../src/db";
import { users } from "../src/db/schema";
import { audit } from "../src/lib/audit";
import { EXPORT_ENABLED } from "../src/lib/export/config";
import { exportStamp, indexCsv, readmeText, warningsCsv } from "../src/lib/export/format";
import { buildManifest, buildPart, loadTaxonomy, type ExportFilter } from "../src/lib/export/problems";
import { buildTaxonomyExport } from "../src/lib/export/taxonomy";
import { buildTestsExport } from "../src/lib/export/tests";
import { imageSize, readImageBytes } from "../src/lib/export/storage";
import { verifyPartZip } from "../src/lib/export/verify";
import { getR2PublicUrlOrEmpty } from "../src/lib/storage/r2";

function arg(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? (process.argv[i + 1] ?? null) : null;
}

async function main() {
  if (!EXPORT_ENABLED) throw new Error("Eksport o'chirilgan (src/lib/export/config.ts)");
  const ownerArg = arg("owner");
  if (!ownerArg) throw new Error("--owner <email yoki id> kerak");
  const isUuid = /^[0-9a-f-]{36}$/i.test(ownerArg);
  const [owner] = await db
    .select({ id: users.id, fullName: users.fullName })
    .from(users)
    .where(and(eq(users.isTeacher, true), isUuid ? eq(users.id, ownerArg) : eq(users.email, ownerArg.toLowerCase())))
    .limit(1);
  if (!owner) throw new Error(`O'qituvchi topilmadi: ${ownerArg}`);

  const taxo = await loadTaxonomy(owner.id);
  const find = (list: { id: string; code: string; slug: string | null }[], ref: string | null, what: string) => {
    if (!ref) return null;
    const n = list.find((x) => x.code === ref || x.slug?.toLowerCase() === ref.toLowerCase());
    if (!n) throw new Error(`${what} topilmadi: ${ref}`);
    return n.id;
  };
  const filter: ExportFilter = {
    sourceId: find(taxo.sources, arg("source"), "Manba"),
    topicId: find(taxo.topics, arg("topic"), "Mavzu"),
    ageCategoryId: find(taxo.ageCategories, arg("age"), "Yosh toifasi"),
  };
  const filterLabel =
    [arg("source") && `manba ${arg("source")}`, arg("topic") && `mavzu ${arg("topic")}`, arg("age") && `yosh ${arg("age")}`]
      .filter(Boolean)
      .join(", ") || "hammasi";

  const baseUrl = getR2PublicUrlOrEmpty();
  if (!baseUrl) console.warn("! R2 sozlanmagan: rasmli masala uchraganda eksport to'xtaydi");
  const fetchBytes = readImageBytes;

  console.log(`${owner.fullName}: reja tuzilmoqda (${filterLabel})…`);
  const m = await buildManifest({ ownerId: owner.id, filter, baseUrl, sizeOf: imageSize, deep: process.argv.includes("--deep") });
  console.log(`  ${m.total} ta masala, ${m.parts.length} ta ZIP, ${m.warnings.length} ta ogohlantirish`);
  if (m.missingImages.length) {
    for (const x of m.missingImages.slice(0, 50)) console.error(`  ! ${x.code}: ${x.key}`);
    throw new Error(`${m.missingImages.length} ta rasm omborda topilmadi — eksport to'xtatildi`);
  }

  const zip = new JSZip();
  const warnings = [...m.warnings];
  for (const pt of m.parts) {
    const part = await buildPart({ ownerId: owner.id, filter, baseUrl, from: pt.from, to: pt.to, fetchBytes });
    await verifyPartZip(await JSZip.loadAsync(part.zip), { file: pt.file, problems: pt.count, images: pt.imageCount });
    zip.file(pt.file, part.zip, { compression: "STORE" });
    warnings.push(...part.warnings);
    console.log(`  ${pt.file}: ${part.count} masala, ${part.imageCount} rasm, ${(part.zip.byteLength / 1024 / 1024).toFixed(1)} MB`);
  }
  const tax = await buildTaxonomyExport(owner.id);
  for (const [name, bytes] of tax.files) zip.file(name, bytes);
  warnings.push(...tax.warnings);
  const tests = await buildTestsExport({ ownerId: owner.id, baseUrl, fetchBytes });
  for (const [name, bytes] of tests.files) zip.file(name, bytes);
  warnings.push(...tests.warnings);

  const now = new Date();
  zip.file("index.csv", indexCsv(m.index));
  if (warnings.length) zip.file("ogohlantirishlar.csv", warningsCsv(warnings));
  zip.file(
    "README.txt",
    readmeText({ owner: owner.fullName, generatedAt: now.toISOString(), filterLabel, total: m.total, parts: m.parts.length })
  );

  const outDir = arg("out") ?? ".";
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, `export_${exportStamp(now)}.zip`);
  writeFileSync(file, await zip.generateAsync({ type: "uint8array", compression: "STORE" }));

  await audit(db, {
    actorId: null,
    action: "export.problems",
    targetType: "user",
    targetId: owner.id,
    details: { via: "cli", owner: owner.fullName, filter: filterLabel, problems: m.total, parts: m.parts.length, warnings: warnings.length },
  });
  console.log(`\nTayyor: ${file}`);
  console.log(`  index.csv: ${m.index.length} qator; testlar: ${tests.count}; taksonomiya: ${JSON.stringify(tax.counts)}`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
