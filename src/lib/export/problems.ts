import "server-only";

import { and, asc, eq, gte, inArray, lte, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  ageCategories,
  images,
  methods,
  problemAgeCategories,
  problemMethods,
  problemSolutions,
  problemTopics,
  problems,
  sources,
  topics,
} from "@/db/schema";
import { BUNDLE_LIMITS } from "@/lib/import/schema";
import { validateBodyMath } from "@/lib/import/validate-math";
import { parentIdSet, withDescendants } from "@/lib/taxonomy/hierarchy";
import { MAX_PLAN_LOOKUPS, PART_LIMITS, UNCHECKED_IMAGE_BYTES } from "./config";
import {
  exportExternalId,
  headingConflicts,
  imageKeysIn,
  nodeSlug,
  partFileName,
  problemMarkdown,
  assertNoStorageRefs,
  ExportIntegrityError,
  rewriteImageRefs,
  safeStem,
  wouldChangeOnImport,
  warningsCsv,
  type ExportWarning,
  type IndexRow,
} from "./format";
import { streamToBytes, zipStream, type ZipEntry } from "./zip-stream";

/**
 * Problems → import v3 ZIP parts (docs/format-spec.md §1, the
 * `problems/*.md` + `images/` layout). Read-only: nothing here writes to
 * the database; the route handlers add one audit_log row per request.
 *
 * Two steps, so 5 000 problems with images never have to fit in one
 * request:
 *  1. buildManifest — DB only (plus HEAD for image sizes the DB doesn't
 *     know): splits the filtered problems, in code order, into parts of
 *     ≤ 500 problems and ≤ PART_LIMITS bytes, and returns the index rows
 *     and the pre-flight warnings.
 *  2. buildPart — one part (a code range of the same filter): fetches
 *     its images and zips it.
 */

export interface ExportFilter {
  sourceId?: string | null;
  topicId?: string | null;
  ageCategoryId?: string | null;
}

interface Node {
  id: string;
  code: string;
  name: string;
  slug: string | null;
  parentId: string | null;
}

export interface Taxonomy {
  sources: Node[];
  topics: Node[];
  ageCategories: Node[];
  methods: Node[];
}

export async function loadTaxonomy(ownerId: string): Promise<Taxonomy> {
  const nested = (t: typeof sources | typeof topics) =>
    db
      .select({ id: t.id, code: t.code, name: t.name, slug: t.slug, parentId: t.parentId })
      .from(t)
      .where(eq(t.ownerId, ownerId))
      .orderBy(asc(t.code));
  const [s, t, a, m] = await Promise.all([
    nested(sources),
    nested(topics),
    db
      .select({ id: ageCategories.id, code: ageCategories.code, name: ageCategories.name, slug: ageCategories.slug })
      .from(ageCategories)
      .where(eq(ageCategories.ownerId, ownerId))
      .orderBy(asc(ageCategories.code)),
    // Methods have no slug column: they are always exported as old-<code>.
    db
      .select({ id: methods.id, code: methods.code, name: methods.name, parentId: methods.parentId })
      .from(methods)
      .where(eq(methods.ownerId, ownerId))
      .orderBy(asc(methods.code)),
  ]);
  return {
    sources: s,
    topics: t,
    ageCategories: a.map((r) => ({ ...r, parentId: null })),
    methods: m.map((r) => ({ ...r, slug: null })),
  };
}

/** A filter id that isn't one of the owner's rows. */
export class ExportFilterError extends Error {}

function filterWhere(ownerId: string, filter: ExportFilter, taxo: Taxonomy): SQL {
  const parts: SQL[] = [eq(problems.createdBy, ownerId)];
  const need = (list: Node[], id: string, what: string) => {
    if (!list.some((n) => n.id === id)) throw new ExportFilterError(`${what} topilmadi`);
  };
  if (filter.sourceId) {
    need(taxo.sources, filter.sourceId, "Manba");
    parts.push(inArray(problems.sourceId, withDescendants([filter.sourceId], taxo.sources)));
  }
  if (filter.topicId) {
    need(taxo.topics, filter.topicId, "Mavzu");
    const ids = withDescendants([filter.topicId], taxo.topics);
    parts.push(
      sql`EXISTS (SELECT 1 FROM ${problemTopics} WHERE ${problemTopics.problemId} = ${problems.id} AND ${inArray(problemTopics.topicId, ids)})`
    );
  }
  if (filter.ageCategoryId) {
    need(taxo.ageCategories, filter.ageCategoryId, "Yosh toifasi");
    parts.push(
      sql`EXISTS (SELECT 1 FROM ${problemAgeCategories} WHERE ${problemAgeCategories.problemId} = ${problems.id} AND ${problemAgeCategories.ageCategoryId} = ${filter.ageCategoryId})`
    );
  }
  return and(...parts)!;
}

export interface ExportProblem {
  id: string;
  code: string;
  /** external_id in the file: the stored one, else `OLD-<code>`. */
  externalId: string;
  bodyMd: string;
  answerMd: string | null;
  originalMd: string | null;
  originalLang: string | null;
  level: number | null;
  createdAt: Date;
  sourceId: string | null;
  topicIds: string[];
  ageCategoryIds: string[];
  methodIds: string[];
  solutions: string[];
  /** `images` rows (body images the editor tracks), with their known sizes. */
  imageRows: { storageKey: string; sizeBytes: number; mimeType: string }[];
}

/** The owner's problems matching `filter` (and the code range), by code. */
export async function loadProblems(
  ownerId: string,
  filter: ExportFilter,
  taxo: Taxonomy,
  range?: { from: string; to: string }
): Promise<ExportProblem[]> {
  let where = filterWhere(ownerId, filter, taxo);
  if (range) where = and(where, gte(problems.code, range.from), lte(problems.code, range.to))!;
  const rows = await db
    .select({
      id: problems.id,
      code: problems.code,
      externalId: problems.externalId,
      bodyMd: problems.bodyMd,
      answerMd: problems.answerMd,
      originalMd: problems.originalMd,
      originalLang: problems.originalLang,
      level: problems.level,
      createdAt: problems.createdAt,
      sourceId: problems.sourceId,
    })
    .from(problems)
    .where(where)
    .orderBy(asc(problems.code));

  const byId = new Map<string, ExportProblem>(
    rows.map((r) => [
      r.id,
      {
        ...r,
        externalId: exportExternalId(r),
        topicIds: [],
        ageCategoryIds: [],
        methodIds: [],
        solutions: [],
        imageRows: [],
      },
    ])
  );
  const ids = rows.map((r) => r.id);
  for (let i = 0; i < ids.length; i += 1000) {
    const chunk = ids.slice(i, i + 1000);
    const [t, a, m, s, im] = await Promise.all([
      db.select().from(problemTopics).where(inArray(problemTopics.problemId, chunk)),
      db.select().from(problemAgeCategories).where(inArray(problemAgeCategories.problemId, chunk)),
      db.select().from(problemMethods).where(inArray(problemMethods.problemId, chunk)),
      db
        .select({ problemId: problemSolutions.problemId, bodyMd: problemSolutions.bodyMd })
        .from(problemSolutions)
        .where(inArray(problemSolutions.problemId, chunk))
        .orderBy(asc(problemSolutions.problemId), asc(problemSolutions.position), asc(problemSolutions.createdAt)),
      db
        .select({
          problemId: images.problemId,
          storageKey: images.storageKey,
          sizeBytes: images.sizeBytes,
          mimeType: images.mimeType,
        })
        .from(images)
        .where(inArray(images.problemId, chunk))
        .orderBy(asc(images.createdAt), asc(images.id)),
    ]);
    for (const r of t) byId.get(r.problemId)!.topicIds.push(r.topicId);
    for (const r of a) byId.get(r.problemId)!.ageCategoryIds.push(r.ageCategoryId);
    for (const r of m) byId.get(r.problemId)!.methodIds.push(r.methodId);
    for (const r of s) byId.get(r.problemId)!.solutions.push(r.bodyMd);
    for (const r of im) byId.get(r.problemId)!.imageRows.push(r);
  }
  return [...byId.values()];
}

// ------------------------------------------------------------------ docs

const IMAGE_EXT = /\.(png|jpe?g|gif|svg)$/i;
const MIME_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/svg+xml": "svg",
};

/** Everything about one problem's file except the image bytes. */
export interface ProblemPlan {
  problem: ExportProblem;
  /** Storage keys in order of first use (body, answer, solutions, original, then untracked rows). */
  imageKeys: string[];
  /** `images` rows not referenced in the body: appended to `# Shart` (the editor shows them under it). */
  standaloneKeys: string[];
  sourceSlug: string | null;
  topicSlugs: string[];
  ageSlugs: string[];
  methodSlugs: string[];
}

export function planProblem(p: ExportProblem, taxo: TaxoIndex, baseUrl: string): ProblemPlan {
  const bodyKeys = imageKeysIn(p.bodyMd, baseUrl);
  const standaloneKeys = [...new Set(p.imageRows.map((r) => r.storageKey))].filter((k) => !bodyKeys.includes(k));
  const imageKeys: string[] = [];
  for (const k of [
    ...bodyKeys,
    ...standaloneKeys,
    ...imageKeysIn(p.answerMd, baseUrl),
    ...p.solutions.flatMap((s) => imageKeysIn(s, baseUrl)),
    ...imageKeysIn(p.originalMd, baseUrl),
  ]) {
    if (!imageKeys.includes(k)) imageKeys.push(k);
  }
  const slugs = (ids: string[], idx: Map<string, string>) => ids.map((id) => idx.get(id)!).filter(Boolean).sort();
  return {
    problem: p,
    imageKeys,
    standaloneKeys,
    sourceSlug: (p.sourceId && taxo.slug.sources.get(p.sourceId)) || null,
    topicSlugs: slugs(p.topicIds, taxo.slug.topics),
    ageSlugs: slugs(p.ageCategoryIds, taxo.slug.ageCategories),
    methodSlugs: slugs(p.methodIds, taxo.slug.methods),
  };
}

export interface TaxoIndex {
  slug: Record<keyof Taxonomy, Map<string, string>>;
  sourceParents: Set<string>;
  topicParents: Set<string>;
}

export function indexTaxonomy(taxo: Taxonomy): TaxoIndex {
  const m = (list: Node[]) => new Map(list.map((n) => [n.id, nodeSlug(n)]));
  return {
    slug: {
      sources: m(taxo.sources),
      topics: m(taxo.topics),
      ageCategories: m(taxo.ageCategories),
      methods: m(taxo.methods),
    },
    sourceParents: parentIdSet(taxo.sources),
    topicParents: parentIdSet(taxo.topics),
  };
}

/**
 * File stems (`problems/<stem>.md`, `images/<stem>_<n>.<ext>`) of one
 * part, unique within it. Deterministic: manifest and part agree.
 */
function assignStems(plans: ProblemPlan[]): Map<string, string> {
  const used = new Set<string>();
  const out = new Map<string, string>();
  for (const pl of plans) {
    const base = safeStem(pl.problem.externalId);
    let stem = base;
    for (let i = 2; used.has(stem.toLowerCase()); i++) stem = `${base}__${i}`;
    used.add(stem.toLowerCase());
    out.set(pl.problem.id, stem);
  }
  return out;
}

function imageNames(pl: ProblemPlan, stem: string): Map<string, string> {
  const mime = new Map(pl.problem.imageRows.map((r) => [r.storageKey, r.mimeType]));
  return new Map(
    pl.imageKeys.map((k, i) => {
      const ext = (k.match(IMAGE_EXT)?.[1]?.toLowerCase() ?? MIME_EXT[mime.get(k) ?? ""] ?? "img").replace("jpeg", "jpg");
      return [k, `${stem}_${i + 1}.${ext}`];
    })
  );
}

/** The `.md` text of one problem, given which of its images made it into the ZIP. */
function renderProblem(pl: ProblemPlan, names: Map<string, string>, baseUrl: string): { md: string; statement: string } {
  const p = pl.problem;
  const rw = (md: string) => rewriteImageRefs(md, baseUrl, names);
  // Images the body doesn't reference go at the end of `# Shart`, as
  // `images/` refs to their own files — built here, not via an `r2:` ref
  // and the rewrite, so no key (whatever characters it holds) can slip
  // through as a storage ref.
  const standalone = pl.standaloneKeys.map((k) => {
    const name = names.get(k);
    if (!name) throw new ExportIntegrityError(`${p.code}: rasm ${k} uchun fayl nomi yo'q`);
    return `![](images/${name})`;
  });
  const statement = [rw(p.bodyMd), ...standalone].filter((x) => x !== "").join("\n\n");
  const md = problemMarkdown({
    externalId: p.externalId,
    level: p.level,
    sourceSlug: pl.sourceSlug,
    ageSlugs: pl.ageSlugs,
    topicSlugs: pl.topicSlugs,
    methodSlugs: pl.methodSlugs,
    originalLang: p.originalLang,
    platformCode: p.code,
    createdAt: p.createdAt,
    body: statement,
    answer: p.answerMd === null ? null : rw(p.answerMd),
    solutions: p.solutions.map(rw),
    original: p.originalMd === null ? null : rw(p.originalMd),
  });
  assertNoStorageRefs(`${p.code} (${p.externalId})`, md);
  return { md, statement };
}

// ---------------------------------------------------------------- warnings

function problemWarnings(pl: ProblemPlan, taxo: TaxoIndex, deep: boolean): ExportWarning[] {
  const p = pl.problem;
  const out: ExportWarning[] = [];
  const w = (level: ExportWarning["level"], message: string) => out.push({ ref: p.code, level, message });
  const sections: [string, string | null][] = [
    ["Shart", p.bodyMd],
    ["Javob", p.answerMd],
    ...p.solutions.map((s, i) => [`Yechim ${i + 1}`, s] as [string, string]),
    ["Asl matn", p.originalMd],
  ];

  if (!p.bodyMd.trim() && pl.standaloneKeys.length === 0) w("xato", "Shart bo'sh");
  for (const [label, md] of sections) {
    const h = headingConflicts(md);
    if (h.length) w("xato", `${label} ichida import sarlavha deb o'qiydigan qator bor: "${h[0]}"`);
    if (wouldChangeOnImport(md)) w("diqqat", `${label}: boshidagi/oxiridagi bo'shliq yoki CRLF import paytida kesiladi`);
    if (deep && md) {
      for (const e of validateBodyMath(md)) {
        w("xato", `${label}: formula KaTeX'da ochilmaydi: "${e.latex.slice(0, 60)}" (${e.message})`);
      }
    }
  }
  if (pl.standaloneKeys.length) {
    w("diqqat", `${pl.standaloneKeys.length} ta rasm matnda havolasiz edi — # Shart oxiriga qo'shildi`);
  }
  if (pl.imageKeys.length > BUNDLE_LIMITS.maxImagesPerProblem) {
    w("xato", `${pl.imageKeys.length} ta rasm (import ko'pi bilan ${BUNDLE_LIMITS.maxImagesPerProblem} ta qabul qiladi)`);
  }
  for (const r of p.imageRows) {
    const cap = r.mimeType === "image/svg+xml" ? 1024 * 1024 : BUNDLE_LIMITS.maxImageBytes;
    if (r.sizeBytes > cap) w("xato", `rasm ${r.storageKey} ${Math.round(r.sizeBytes / 1024)} KB — import chegarasidan katta`);
  }
  if (!pl.sourceSlug) w("xato", "Manba yo'q");
  else if (p.sourceId && taxo.sourceParents.has(p.sourceId)) w("xato", `Manba ${pl.sourceSlug} ichki bo'limlarga ega (import faqat oxirgi manbani qabul qiladi)`);
  if (pl.topicSlugs.length === 0) w("xato", "Mavzu biriktirilmagan (import kamida bittasini talab qiladi)");
  for (const id of p.topicIds) {
    if (taxo.topicParents.has(id)) w("xato", `Mavzu ${taxo.slug.topics.get(id)} ichki mavzularga ega (import faqat oxirgi mavzuni qabul qiladi)`);
  }
  if (pl.ageSlugs.length === 0) w("xato", "Yosh toifasi biriktirilmagan (import kamida bittasini talab qiladi)");
  if (p.originalLang && !p.originalMd?.trim()) w("diqqat", "original_lang bor, lekin asl matn bo'sh — chiqarilmadi");
  if (p.externalId.length > 64) w("xato", "external_id 64 belgidan uzun");
  return out;
}

// ---------------------------------------------------------------- manifest

export interface ManifestPart {
  n: number;
  file: string;
  /** First and last problem code: the part request's range. */
  from: string;
  to: string;
  count: number;
  imageCount: number;
  /** Planned markdown + image bytes (unzipped). */
  bytes: number;
}

export interface Manifest {
  total: number;
  parts: ManifestPart[];
  index: IndexRow[];
  warnings: ExportWarning[];
  /** Problems that carry methods (the importer has no field for them). */
  withMethods: number;
  /** Images storage doesn't have: the export can't be built until they are fixed. */
  missingImages: { code: string; key: string }[];
}

/** Size of an image the `images` table doesn't know; null = not in storage. */
export type SizeOf = (storageKey: string) => Promise<number | null>;

async function sha1Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]!);
      }
    })
  );
  return out;
}

export async function buildManifest(params: {
  ownerId: string;
  filter: ExportFilter;
  baseUrl: string;
  sizeOf: SizeOf;
  /** Also run every formula through KaTeX (slow on thousands of problems). */
  deep?: boolean;
}): Promise<Manifest> {
  const { ownerId, filter, baseUrl, sizeOf, deep = false } = params;
  const taxo = await loadTaxonomy(ownerId);
  const tidx = indexTaxonomy(taxo);
  const list = await loadProblems(ownerId, filter, taxo);
  const plans = list.map((p) => planProblem(p, tidx, baseUrl));
  const warnings: ExportWarning[] = plans.flatMap((pl) => problemWarnings(pl, tidx, deep));

  // Image sizes: `images` rows know theirs; the rest (solution, answer,
  // original-text images) are asked from storage once each, up to
  // MAX_PLAN_LOOKUPS (one Worker request's subrequest budget).
  const known = new Map<string, number>();
  for (const p of list) for (const r of p.imageRows) known.set(r.storageKey, r.sizeBytes);
  const unknownAll = [...new Set(plans.flatMap((pl) => pl.imageKeys))].filter((k) => !known.has(k));
  const unknown = unknownAll.slice(0, MAX_PLAN_LOOKUPS);
  for (const k of unknownAll.slice(MAX_PLAN_LOOKUPS)) known.set(k, UNCHECKED_IMAGE_BYTES);
  const sizes = await mapLimit(unknown, 5, async (k) => {
    try {
      return await sizeOf(k);
    } catch {
      return null;
    }
  });
  const missing = new Set<string>();
  unknown.forEach((k, i) => {
    const s = sizes[i];
    if (s == null) missing.add(k);
    else known.set(k, s);
  });
  const missingImages: Manifest["missingImages"] = [];
  for (const pl of plans) {
    for (const k of pl.imageKeys) {
      if (missing.has(k)) {
        missingImages.push({ code: pl.problem.code, key: k });
        warnings.push({ ref: pl.problem.code, level: "xato", message: `rasm omborda topilmadi: ${k} — eksport to'xtaydi` });
      }
    }
  }

  // The same external_id twice (a stored one equal to another's OLD-<code>).
  const seenExt = new Map<string, string>();
  for (const p of list) {
    const k = p.externalId;
    const prev = seenExt.get(k);
    if (prev) warnings.push({ ref: p.code, level: "xato", message: `external_id ${k} ${prev} bilan bir xil` });
    else seenExt.set(k, p.code);
  }

  // Parts: ≤ 500 problems, ≤ maxBytes, ≤ maxImages, in code order.
  const enc = new TextEncoder();
  const estimate = (pl: ProblemPlan) =>
    enc.encode(pl.problem.bodyMd).length +
    enc.encode(pl.problem.answerMd ?? "").length +
    enc.encode(pl.problem.originalMd ?? "").length +
    pl.problem.solutions.reduce((s, x) => s + enc.encode(x).length, 0) +
    1024 +
    pl.imageKeys.reduce((s, k) => s + (known.get(k) ?? 0), 0);
  const groups: { plans: ProblemPlan[]; bytes: number; images: number }[] = [];
  let cur: (typeof groups)[number] | null = null;
  for (const pl of plans) {
    const b = estimate(pl);
    const n = pl.imageKeys.length;
    if (
      !cur ||
      cur.plans.length >= PART_LIMITS.maxProblems ||
      (cur.plans.length > 0 && (cur.bytes + b > PART_LIMITS.maxBytes || cur.images + n > PART_LIMITS.maxImages))
    ) {
      cur = { plans: [], bytes: 0, images: 0 };
      groups.push(cur);
    }
    cur.plans.push(pl);
    cur.bytes += b;
    cur.images += n;
    if (b > PART_LIMITS.maxBytes) {
      warnings.push({ ref: pl.problem.code, level: "xato", message: `masala rasmlari bilan ${Math.round(b / 1024 / 1024)} MB — bitta ZIP chegarasidan katta` });
    }
  }

  const parts: ManifestPart[] = [];
  const index: IndexRow[] = [];
  for (const [gi, g] of groups.entries()) {
    const file = partFileName(gi + 1, groups.length);
    parts.push({
      n: gi + 1,
      file,
      from: g.plans[0]!.problem.code,
      to: g.plans.at(-1)!.problem.code,
      count: g.plans.length,
      imageCount: g.images,
      bytes: g.bytes,
    });
    const stems = assignStems(g.plans);
    for (const pl of g.plans) {
      // Every image gets its file (a part that can't read one fails, see
      // streamPart), so the count here is the count in the ZIP.
      const names = imageNames(pl, stems.get(pl.problem.id)!);
      const { statement } = renderProblem(pl, names, baseUrl);
      index.push({
        platform_code: pl.problem.code,
        external_id: pl.problem.externalId,
        zip_file: file,
        source_slug: pl.sourceSlug ?? "",
        topic_slugs: pl.topicSlugs,
        age_slugs: pl.ageSlugs,
        level: pl.problem.level,
        image_count: names.size,
        solution_count: pl.problem.solutions.filter((s) => s.trim()).length,
        has_answer: !!pl.problem.answerMd?.trim(),
        statement_chars: [...statement].length,
        statement_sha1: await sha1Hex(statement),
      });
    }
  }

  return {
    total: list.length,
    parts,
    index,
    warnings,
    withMethods: list.filter((p) => p.methodIds.length > 0).length,
    missingImages,
  };
}

// ---------------------------------------------------------------- part

/** An image of the part couldn't be read: the part (and the export) stops. */
export class ExportImageError extends Error {
  constructor(
    readonly code: string,
    readonly key: string,
    reason: string
  ) {
    super(`${code}: rasmni ombordan o'qib bo'lmadi — ${key} (${reason}). Eksport to'xtatildi.`);
    this.name = "ExportImageError";
  }
}

/** Raw bytes of a stored image; throws when it can't be read. */
export type FetchBytes = (storageKey: string) => Promise<Uint8Array>;

export interface BuiltPart {
  zip: Uint8Array;
  count: number;
  imageCount: number;
  warnings: ExportWarning[];
}

export interface StreamedPart {
  /** Problems in the part (known before streaming starts). */
  count: number;
  /** Image files the part holds (all of them, or the stream fails). */
  plannedImages: number;
  /** The ZIP, produced as it is read. */
  stream: ReadableStream<Uint8Array>;
  /** Settles once the stream has been read to the end. */
  done: Promise<PartResult>;
}

export interface PartResult {
  imageCount: number;
  warnings: ExportWarning[];
  /** Set when the part stopped (its ZIP then ends with EXPORT_ERROR_FILE). */
  error?: Error;
  failures: ExportImageError[];
}

/**
 * Last entry of a part that stopped: why. The browser and the CLI stop
 * the export when a part holds it.
 */
export const EXPORT_ERROR_FILE = "_EKSPORT_XATO.txt";

/** Images fetched ahead of the writer: bounds memory to a few images. */
const LOOKAHEAD = 4;

/**
 * One problems_NN.zip: the filter's problems with codes in [from, to].
 * Streamed (see ./zip-stream.ts): each image is fetched, written and
 * dropped, so a 20 MB part fits a 128 MB Worker. Images go in byte for
 * byte. An image that can't be read, or a `.md` that would still hold an
 * `r2:` ref, stops the part (ExportImageError / ExportIntegrityError):
 * nothing more is written and the ZIP closes with EXPORT_ERROR_FILE giving
 * the reasons — never a problem with a lost image.
 */
export async function streamPart(params: {
  ownerId: string;
  filter: ExportFilter;
  baseUrl: string;
  from: string;
  to: string;
  fetchBytes: FetchBytes;
}): Promise<StreamedPart> {
  const { ownerId, filter, baseUrl, from, to, fetchBytes } = params;
  const taxo = await loadTaxonomy(ownerId);
  const tidx = indexTaxonomy(taxo);
  const list = await loadProblems(ownerId, filter, taxo, { from, to });
  if (list.length > PART_LIMITS.maxProblems) {
    throw new ExportFilterError(`Bo'lakda ${list.length} ta masala — ko'pi bilan ${PART_LIMITS.maxProblems}`);
  }
  const plans = list.map((p) => planProblem(p, tidx, baseUrl));
  const stems = assignStems(plans);

  // Every (problem, image) in write order, fetched LOOKAHEAD ahead.
  const queue = plans.flatMap((pl) => pl.imageKeys.map((k) => ({ pl, k })));
  const pending: Promise<Uint8Array | Error>[] = [];
  let started = 0;
  const fill = () => {
    while (started < queue.length && pending.length < LOOKAHEAD) {
      const k = queue[started++]!.k;
      pending.push(fetchBytes(k).catch((e: unknown) => (e instanceof Error ? e : new Error(String(e)))));
    }
  };

  const warnings: ExportWarning[] = [];
  let imageCount = 0;
  let settle!: (v: PartResult) => void;
  const done = new Promise<PartResult>((r) => (settle = r));

  // After the first image that can't be read nothing more is written: the
  // rest are still read (to list every failure), and the ZIP is closed with
  // EXPORT_ERROR_FILE saying why. A stream that just errored reached
  // the browser as a truncated "corrupted" ZIP with no reason.
  const failures: ExportImageError[] = [];
  async function* entries(): AsyncGenerator<ZipEntry> {
    try {
      for (const pl of plans) {
        const stem = stems.get(pl.problem.id)!;
        const names = imageNames(pl, stem);
        for (const k of pl.imageKeys) {
          fill();
          const b = await pending.shift()!;
          if (b instanceof Error) {
            const err = new ExportImageError(pl.problem.code, k, b.message);
            console.error("[export]", err.message);
            failures.push(err);
            continue;
          }
          if (failures.length) continue;
          imageCount++;
          yield { name: `images/${names.get(k)}`, data: b };
        }
        if (failures.length) continue;
        yield { name: `problems/${stem}.md`, data: new TextEncoder().encode(renderProblem(pl, names, baseUrl).md) };
      }
      if (failures.length) throw failures[0];
      if (imageCount !== queue.length) {
        throw new ExportIntegrityError(`ZIP'da ${imageCount} ta rasm, rejada ${queue.length} ta — eksport to'xtatildi`);
      }
    } catch (e) {
      const error = e instanceof Error ? e : new Error(String(e));
      const lines = failures.length
        ? [
            `${failures.length} ta rasmni ombordan o'qib bo'lmadi — eksport to'xtatildi (rasm yo'qolmasligi uchun).`,
            "",
            ...failures.map((f) => f.message),
          ]
        : [error.message];
      yield { name: EXPORT_ERROR_FILE, data: new TextEncoder().encode(lines.join("\n") + "\n") };
      settle({ imageCount, warnings, error, failures });
      return;
    }
    if (warnings.length) {
      yield { name: "_eksport_ogohlantirishlar.csv", data: new TextEncoder().encode(warningsCsv(warnings)) };
    }
    settle({ imageCount, warnings, failures });
  }

  return {
    count: list.length,
    plannedImages: queue.length,
    stream: zipStream(entries()),
    done,
  };
}

/** The same part as one byte array (CLI, smokes). */
export async function buildPart(params: Parameters<typeof streamPart>[0]): Promise<BuiltPart> {
  const part = await streamPart(params);
  const zip = await streamToBytes(part.stream);
  const { imageCount, warnings, error } = await part.done;
  if (error) throw error;
  return { zip, count: part.count, imageCount, warnings };
}

/**
 * Which images of the part [from, to] storage can't give (a part whose
 * stream failed: the browser can't read the stream's error, so it asks
 * this for the reason). Reads every image once; nothing is kept.
 */
export async function checkPartImages(params: {
  ownerId: string;
  filter: ExportFilter;
  baseUrl: string;
  from: string;
  to: string;
  fetchBytes: FetchBytes;
}): Promise<{ code: string; key: string; reason: string }[]> {
  const { ownerId, filter, baseUrl, from, to, fetchBytes } = params;
  const taxo = await loadTaxonomy(ownerId);
  const tidx = indexTaxonomy(taxo);
  const list = await loadProblems(ownerId, filter, taxo, { from, to });
  const pairs = list.map((p) => planProblem(p, tidx, baseUrl)).flatMap((pl) => pl.imageKeys.map((key) => ({ code: pl.problem.code, key })));
  const res = await mapLimit(pairs, 4, async ({ code, key }) => {
    try {
      await fetchBytes(key);
      return null;
    } catch (e) {
      return { code, key, reason: e instanceof Error ? e.message : String(e) };
    }
  });
  return res.filter((x) => x !== null);
}
