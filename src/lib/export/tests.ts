import "server-only";

import ExcelJS from "exceljs";
import JSZip from "jszip";
import { asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  testOpenAnswers,
  testOptions,
  testQuestionAgeCategories,
  testQuestionTopics,
  testQuestions,
} from "@/db/schema";
import { XLSX_MAX_ROWS } from "./config";
import { exportExternalId, imageKeysIn, rewriteImageRefs, safeStem, type ExportWarning } from "./format";
import { indexTaxonomy, loadTaxonomy, mapLimit, type FetchBytes } from "./problems";

/**
 * Tests → `tests.xlsx` in the tests import format (docs/format-spec.md
 * §2): turi, savol, a…h, javob, rejim, xatolik, izoh, mavzular, yosh,
 * external_id, daraja, manba, asl_matn, asl_til. With no tests the file
 * holds the header row only. More than 500 tests → tests_01.xlsx, … .
 * Tests with images → `tests.zip` (tests.xlsx + images/) instead, which
 * is what the importer needs for images.
 */

const HEADERS = [
  "turi",
  "savol",
  "a",
  "b",
  "c",
  "d",
  "e",
  "f",
  "g",
  "h",
  "javob",
  "rejim",
  "xatolik",
  "izoh",
  "mavzular",
  "yosh",
  "external_id",
  "daraja",
  "manba",
  "asl_matn",
  "asl_til",
] as const;
const LETTERS = ["a", "b", "c", "d", "e", "f", "g", "h"] as const;

export interface TestsExport {
  files: Map<string, Uint8Array>;
  count: number;
  warnings: ExportWarning[];
}

export async function buildTestsExport(params: {
  ownerId: string;
  baseUrl: string;
  fetchBytes: FetchBytes;
}): Promise<TestsExport> {
  const { ownerId, baseUrl, fetchBytes } = params;
  const tidx = indexTaxonomy(await loadTaxonomy(ownerId));
  const qs = await db
    .select()
    .from(testQuestions)
    .where(eq(testQuestions.ownerId, ownerId))
    .orderBy(asc(testQuestions.code));
  const ids = qs.map((q) => q.id);
  const opts: (typeof testOptions.$inferSelect)[] = [];
  const answers: (typeof testOpenAnswers.$inferSelect)[] = [];
  const tTopics: (typeof testQuestionTopics.$inferSelect)[] = [];
  const tAges: (typeof testQuestionAgeCategories.$inferSelect)[] = [];
  for (let i = 0; i < ids.length; i += 1000) {
    const c = ids.slice(i, i + 1000);
    const [o, a, t, g] = await Promise.all([
      db.select().from(testOptions).where(inArray(testOptions.questionId, c)).orderBy(asc(testOptions.position)),
      db.select().from(testOpenAnswers).where(inArray(testOpenAnswers.questionId, c)).orderBy(asc(testOpenAnswers.position)),
      db.select().from(testQuestionTopics).where(inArray(testQuestionTopics.questionId, c)),
      db.select().from(testQuestionAgeCategories).where(inArray(testQuestionAgeCategories.questionId, c)),
    ]);
    opts.push(...o);
    answers.push(...a);
    tTopics.push(...t);
    tAges.push(...g);
  }

  const warnings: ExportWarning[] = [];
  const images = new Map<string, Uint8Array>();
  const rows: Record<string, string | number>[] = [];
  for (const q of qs) {
    const w = (level: ExportWarning["level"], message: string) => warnings.push({ ref: q.code, level, message });
    const ext = exportExternalId(q);
    const qOpts = opts.filter((o) => o.questionId === q.id);
    const qAns = answers.filter((a) => a.questionId === q.id);
    const texts = [q.bodyMd, q.explanationMd, q.originalMd, ...qOpts.map((o) => o.bodyMd)];
    const keys = [...new Set(texts.flatMap((t) => imageKeysIn(t, baseUrl)))];
    const names = new Map<string, string>();
    await mapLimit(keys, 5, async (k) => {
      const i = keys.indexOf(k);
      try {
        const b = await fetchBytes(k);
        const name = `${safeStem(ext)}_${i + 1}.${k.match(/\.([A-Za-z0-9]+)$/)?.[1]?.toLowerCase() ?? "img"}`;
        images.set(name, b);
        names.set(k, name);
      } catch {
        w("xato", `rasm omborda topilmadi: ${k}`);
      }
    });
    const rw = (s: string | null) => (s ? rewriteImageRefs(s, baseUrl, names) : "");
    const slugs = (list: { id: string }[], idx: Map<string, string>) =>
      list.map((x) => idx.get(x.id)).filter(Boolean).sort().join(", ");
    const row: Record<string, string | number> = {
      turi: q.kind === "closed" ? "yopiq" : "ochiq",
      savol: rw(q.bodyMd),
      izoh: rw(q.explanationMd),
      mavzular: slugs(tTopics.filter((t) => t.questionId === q.id).map((t) => ({ id: t.topicId })), tidx.slug.topics),
      yosh: slugs(tAges.filter((t) => t.questionId === q.id).map((t) => ({ id: t.ageCategoryId })), tidx.slug.ageCategories),
      external_id: ext,
      daraja: q.level ?? "",
      manba: q.sourceId ? (tidx.slug.sources.get(q.sourceId) ?? "") : "",
      asl_matn: rw(q.originalMd),
      asl_til: q.originalMd?.trim() ? (q.originalLang ?? "") : "",
    };
    if (q.kind === "closed") {
      if (qOpts.length > LETTERS.length) w("xato", `${qOpts.length} ta variant (import ko'pi bilan 8 ta)`);
      qOpts.slice(0, LETTERS.length).forEach((o, i) => {
        row[LETTERS[i]!] = rw(o.bodyMd);
        if (o.isCorrect) row.javob = LETTERS[i]!.toUpperCase();
      });
    } else {
      row.javob = qAns.map((a) => a.answerText).join("; ");
      if (qAns.some((a) => a.answerText.includes(";"))) w("xato", "javob ichida ';' bor — import uni ajratgich deb o'qiydi");
      const modes = new Set(qAns.map((a) => a.matchMode));
      const tols = new Set(qAns.map((a) => a.tolerance));
      if (modes.size > 1 || tols.size > 1) w("diqqat", "javoblarning rejimi/xatoligi har xil — birinchisi yozildi");
      row.rejim = qAns[0]?.matchMode === "number" ? "son" : "matn";
      if (qAns[0]?.tolerance != null) row.xatolik = qAns[0].tolerance;
    }
    rows.push(row);
  }

  const files = new Map<string, Uint8Array>();
  const chunks = Math.max(1, Math.ceil(rows.length / XLSX_MAX_ROWS));
  for (let i = 0; i < chunks; i++) {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet("testlar");
    sheet.columns = HEADERS.map((h) => ({ header: h, key: h, width: h === "savol" ? 50 : 12 }));
    sheet.getRow(1).font = { bold: true };
    for (const r of rows.slice(i * XLSX_MAX_ROWS, (i + 1) * XLSX_MAX_ROWS)) sheet.addRow(r);
    const xlsx = new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
    const suffix = chunks > 1 ? `_${String(i + 1).padStart(2, "0")}` : "";
    if (images.size === 0) {
      files.set(`tests${suffix}.xlsx`, xlsx);
    } else {
      // Images only work through the ZIP form; each ZIP carries all of them.
      const zip = new JSZip();
      zip.file("tests.xlsx", xlsx);
      for (const [name, b] of images) zip.file(`images/${name}`, b, { compression: "STORE" });
      files.set(`tests${suffix}.zip`, await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" }));
    }
  }
  return { files, count: qs.length, warnings };
}
