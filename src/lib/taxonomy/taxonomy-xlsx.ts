import "server-only";

import ExcelJS from "exceljs";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { topics, sources, ageCategories } from "@/db/schema";
import { zipUnpacksWithin } from "@/lib/import/zip-guard";
import { TOPIC_CODE_REGEX, nextTopicCode } from "./topic-codes";
import { SOURCE_CODE_REGEX, nextSourceCode } from "./source-codes";
import { AGE_CATEGORY_CODE_REGEX, nextAgeCategoryCode } from "./age-category-codes";
import { SLUG_HINT, SLUG_REGEX, normalizeSlug } from "./refs";
import { assertValidParent, lockOwnerCodes } from "./mutations";

/**
 * Taxonomy import from XLSX (import v3): topics, sources and age
 * categories share one engine. One row per node:
 *
 *   name         required
 *   description  optional
 *   slug         optional — the teacher's own handle; a slug the owner
 *                already has UPDATES that row (name, description)
 *   parent_id    nested kinds: 0 / empty = root, else an existing code
 *                (T###### / S######) — the v2 column, still accepted
 *   parent_slug  nested kinds: slug of the parent — another row of the
 *                same file (any order) or an existing node
 *
 * Rows are written parents-first; a parent cycle inside the file is an
 * error. The leaf-only rule (a node holding problems/tests gets no
 * children) and "no two siblings with the same name" still hold.
 */

export type TaxonomyKind = "topics" | "sources" | "age_categories";

interface KindConfig {
  table: typeof topics | typeof sources | typeof ageCategories;
  nested: boolean;
  codeRegex: RegExp;
  codeHint: string;
  nextCode: (codes: string[]) => string;
  lockKey: "topics" | "sources" | "age_categories";
  /** Accusative-ish noun for messages ("mavzu", "manba", "yosh toifasi"). */
  noun: string;
}

const KINDS: Record<TaxonomyKind, KindConfig> = {
  topics: {
    table: topics,
    nested: true,
    codeRegex: TOPIC_CODE_REGEX,
    codeHint: "T######",
    nextCode: nextTopicCode,
    lockKey: "topics",
    noun: "mavzu",
  },
  sources: {
    table: sources,
    nested: true,
    codeRegex: SOURCE_CODE_REGEX,
    codeHint: "S######",
    nextCode: nextSourceCode,
    lockKey: "sources",
    noun: "manba",
  },
  age_categories: {
    table: ageCategories,
    nested: false,
    codeRegex: AGE_CATEGORY_CODE_REGEX,
    codeHint: "A######",
    nextCode: nextAgeCategoryCode,
    lockKey: "age_categories",
    noun: "yosh toifasi",
  },
};

export const TAXONOMY_KIND_LABEL: Record<TaxonomyKind, string> = {
  topics: "Mavzular",
  sources: "Manbalar",
  age_categories: "Yosh toifalari",
};

export const MAX_ROWS = 500;
/** XLSX is a ZIP that exceljs fully unpacks in memory — cap it up front. */
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
/** What that ZIP may unpack to (a full sheet of this size is ~1–2 MB of XML). */
const MAX_UNPACKED_BYTES = 20 * 1024 * 1024;
const MAX_NAME_LEN = 100;
const MAX_DESCRIPTION_LEN = 1000;
export const REQUIRED_HEADERS = ["name"] as const;

/** Per-row shape after raw parsing. */
export interface ParsedRow {
  /** 1-based Excel row number (header is 1, first data row is 2). */
  excelRow: number;
  name: string;
  /** `parent_id` column: null for root (empty or 0). */
  parentCode: string | null;
  parentSlug: string | null;
  slug: string | null;
  description: string | null;
}

export interface ParsedBundle {
  kind: TaxonomyKind;
  rows: ParsedRow[];
  bundleErrors: string[];
}

export interface ValidatedRow {
  excelRow: number;
  name: string;
  slug: string | null;
  parentCode: string | null;
  parentSlug: string | null;
  /** Resolved parent that already exists in the DB (null for root or an in-file parent). */
  parentId: string | null;
  /** Excel row of an in-file parent created by this import. */
  parentRow: number | null;
  description: string | null;
  /** "update" when `slug` names one of the owner's rows. */
  action: "create" | "update";
  existing: { id: string; code: string } | null;
  status: "ok" | "error";
  errors: string[];
}

export interface ValidationReport {
  bundleErrors: string[];
  rows: ValidatedRow[];
  okCount: number;
  errorCount: number;
}

export async function parseTaxonomyXlsx(
  bytes: Uint8Array,
  kind: TaxonomyKind
): Promise<ParsedBundle> {
  const fail = (msg: string): ParsedBundle => ({ kind, rows: [], bundleErrors: [msg] });
  if (bytes.byteLength > MAX_FILE_BYTES) {
    return fail(`Fayl juda katta (maksimum ${MAX_FILE_BYTES / 1024 / 1024} MB)`);
  }
  // Zip-bomb guard: exceljs inflates every sheet fully in memory.
  if (!(await zipUnpacksWithin(bytes, MAX_UNPACKED_BYTES))) {
    return fail("XLSX fayl o'qib bo'lmadi yoki juda katta");
  }
  const workbook = new ExcelJS.Workbook();
  try {
    // exceljs declares its own Buffer as "extends ArrayBuffer", so pass a plain ArrayBuffer.
    await workbook.xlsx.load(Buffer.from(bytes).buffer);
  } catch {
    return fail("XLSX fayl o'qib bo'lmadi");
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) return fail("Faylda hech qanday sheet topilmadi");

  const headerToCol = new Map<string, number>();
  sheet.getRow(1).eachCell((cell: ExcelJS.Cell, col: number) => {
    const h = cellToString(cell.value).trim().toLowerCase();
    if (h) headerToCol.set(h, col);
  });
  const missing = REQUIRED_HEADERS.filter((h) => !headerToCol.has(h));
  if (missing.length) {
    return { kind, rows: [], bundleErrors: missing.map((h) => `Header topilmadi: ${h}`) };
  }
  const nested = KINDS[kind].nested;
  const read = (row: ExcelJS.Row, header: string): string => {
    const col = headerToCol.get(header);
    return col ? cellToString(row.getCell(col).value).trim() : "";
  };

  const rows: ParsedRow[] = [];
  for (let r = 2; r <= sheet.rowCount; r += 1) {
    const row = sheet.getRow(r);
    const name = read(row, "name");
    const parentRaw = nested ? read(row, "parent_id") : "";
    const parentSlug = nested ? read(row, "parent_slug") : "";
    const slug = read(row, "slug");
    const description = read(row, "description");
    // Treat fully blank rows as absent — Excel often pads trailing rows.
    if (!name && !parentRaw && !parentSlug && !slug && !description) continue;
    rows.push({
      excelRow: r,
      name,
      parentCode: parentRaw === "" || parentRaw === "0" ? null : parentRaw,
      parentSlug: normalizeSlug(parentSlug),
      slug: normalizeSlug(slug),
      description: description === "" ? null : description,
    });
    // One past the cap is enough to report it; don't walk the rest of the
    // sheet's (attacker-declared) row count.
    if (rows.length > MAX_ROWS) break;
  }

  const bundleErrors: string[] = [];
  if (rows.length === 0) bundleErrors.push("Faylda hech qanday qator topilmadi");
  else if (rows.length > MAX_ROWS) {
    bundleErrors.push(`Maksimum ${MAX_ROWS} qator. Faylda ${MAX_ROWS} dan ortiq qator bor.`);
  }
  return { kind, rows, bundleErrors };
}

interface DbNode {
  id: string;
  code: string;
  slug: string | null;
  name: string;
  parentId: string | null;
}

async function loadNodes(kind: TaxonomyKind, ownerId: string): Promise<DbNode[]> {
  if (kind === "age_categories") {
    const rows = await db
      .select({
        id: ageCategories.id,
        code: ageCategories.code,
        slug: ageCategories.slug,
        name: ageCategories.name,
      })
      .from(ageCategories)
      .where(eq(ageCategories.ownerId, ownerId));
    return rows.map((r) => ({ ...r, parentId: null }));
  }
  const table = kind === "topics" ? topics : sources;
  return db
    .select({
      id: table.id,
      code: table.code,
      slug: table.slug,
      name: table.name,
      parentId: table.parentId,
    })
    .from(table)
    .where(eq(table.ownerId, ownerId));
}

/** Ids among `ids` that hold problems or tests (leaf-only rule). */
async function busyNodes(kind: TaxonomyKind, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0 || kind === "age_categories") return new Set();
  const list = sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `
  );
  const q =
    kind === "topics"
      ? sql`SELECT topic_id::text AS id FROM problem_topics WHERE topic_id IN (${list})
            UNION SELECT topic_id::text AS id FROM test_question_topics WHERE topic_id IN (${list})`
      : sql`SELECT source_id::text AS id FROM problems WHERE source_id IN (${list})
            UNION SELECT source_id::text FROM test_questions WHERE source_id IN (${list})`;
  const rows = (await db.execute(q)) as unknown as Array<{ id: string }>;
  return new Set(rows.map((r) => r.id));
}

/**
 * Check every row against the file and `ownerId`'s rows of this kind.
 * Writes nothing. Each problem is reported on its row; a row whose
 * in-file parent failed fails too.
 */
export async function validateTaxonomyBundle(
  parsed: ParsedBundle,
  ownerId: string
): Promise<ValidationReport> {
  if (parsed.bundleErrors.length > 0 || parsed.rows.length === 0) {
    return { bundleErrors: parsed.bundleErrors, rows: [], okCount: 0, errorCount: 0 };
  }
  const cfg = KINDS[parsed.kind];
  const nodes = await loadNodes(parsed.kind, ownerId);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const byCode = new Map(nodes.map((n) => [n.code, n]));
  const bySlug = new Map(nodes.flatMap((n) => (n.slug ? [[n.slug.toLowerCase(), n] as const] : [])));

  // In-file slugs (lower) → rows using them.
  const fileSlugRows = new Map<string, ParsedRow[]>();
  for (const r of parsed.rows) {
    if (!r.slug) continue;
    const k = r.slug.toLowerCase();
    fileSlugRows.set(k, [...(fileSlugRows.get(k) ?? []), r]);
  }

  const out: ValidatedRow[] = parsed.rows.map((row) => {
    const errors: string[] = [];
    if (row.name === "") errors.push("Nomi bo'sh");
    else if (row.name.length > MAX_NAME_LEN) errors.push(`Nomi ${MAX_NAME_LEN} belgidan oshmasligi kerak`);
    if (row.description != null && row.description.length > MAX_DESCRIPTION_LEN) {
      errors.push(`Ta'rif ${MAX_DESCRIPTION_LEN} belgidan oshmasligi kerak`);
    }
    if (row.slug && !SLUG_REGEX.test(row.slug)) errors.push(`slug noto'g'ri: ${SLUG_HINT}`);
    if (row.slug && (fileSlugRows.get(row.slug.toLowerCase())?.length ?? 0) > 1) {
      errors.push(`slug fayl ichida takrorlangan: ${row.slug}`);
    }

    const existingNode = row.slug ? bySlug.get(row.slug.toLowerCase()) : undefined;
    const existing = existingNode ? { id: existingNode.id, code: existingNode.code } : null;

    let parentId: string | null = null;
    let parentRow: number | null = null;
    if (cfg.nested) {
      if (row.parentCode && row.parentSlug) {
        errors.push("parent_id va parent_slug dan faqat bittasini to'ldiring");
      } else if (row.parentCode) {
        if (!cfg.codeRegex.test(row.parentCode)) {
          errors.push(`parent_id formati noto'g'ri (0 yoki ${cfg.codeHint} kutilgan)`);
        } else {
          const p = byCode.get(row.parentCode);
          if (!p) errors.push(`Bunday parent topilmadi: ${row.parentCode}`);
          else parentId = p.id;
        }
      } else if (row.parentSlug) {
        const k = row.parentSlug.toLowerCase();
        const inFile = (fileSlugRows.get(k) ?? []).filter((r) => r.excelRow !== row.excelRow);
        if (row.slug && row.slug.toLowerCase() === k) {
          errors.push("Element o'ziga ota bo'la olmaydi");
        } else if (inFile.length > 0) {
          const parent = inFile[0]!;
          // A parent row that updates an existing node is that node.
          const parentExisting = parent.slug ? bySlug.get(parent.slug.toLowerCase()) : undefined;
          if (parentExisting) parentId = parentExisting.id;
          else parentRow = parent.excelRow;
        } else {
          const p = bySlug.get(k);
          if (!p) errors.push(`parent_slug topilmadi: ${row.parentSlug}`);
          else parentId = p.id;
        }
      }
      // An update keeps its place in the tree: moving nodes stays a
      // deliberate admin-panel action (it re-checks problem links).
      if (existingNode && (parentId !== null || parentRow !== null)) {
        if (parentRow !== null || parentId !== existingNode.parentId) {
          errors.push(
            `${existingNode.code} (${row.slug}) boshqa ota ostida turibdi — ota-elementni import orqali o'zgartirib bo'lmaydi, uni admin panelda ko'chiring`
          );
        }
      }
    }

    return {
      excelRow: row.excelRow,
      name: row.name,
      slug: row.slug,
      parentCode: row.parentCode,
      parentSlug: row.parentSlug,
      parentId,
      parentRow,
      description: row.description,
      action: existing ? "update" : "create",
      existing,
      status: errors.length ? "error" : "ok",
      errors,
    };
  });
  const byRow = new Map(out.map((r) => [r.excelRow, r]));

  // Parent cycles inside the file (A → B → A).
  for (const r of out) {
    if (r.parentRow === null) continue;
    const seen = new Set<number>([r.excelRow]);
    let cur: ValidatedRow | undefined = byRow.get(r.parentRow);
    while (cur) {
      if (seen.has(cur.excelRow)) {
        if (cur.excelRow === r.excelRow) {
          r.errors.push(`Ota-elementlar sikl hosil qiladi (qatorlar ${[...seen].join(" → ")})`);
          r.status = "error";
        }
        break;
      }
      seen.add(cur.excelRow);
      cur = cur.parentRow !== null ? byRow.get(cur.parentRow) : undefined;
    }
  }

  // Leaf-only rule for parents that already exist.
  if (cfg.nested) {
    const dbParents = [...new Set(out.flatMap((r) => (r.parentId ? [r.parentId] : [])))];
    const busy = await busyNodes(parsed.kind, dbParents);
    for (const r of out) {
      if (r.parentId && busy.has(r.parentId) && r.action === "create") {
        const p = byId.get(r.parentId)!;
        r.errors.push(
          `${p.code} ${cfg.noun}ga masala yoki test biriktirilgan — unga ichki ${cfg.noun} qo'shib bo'lmaydi`
        );
        r.status = "error";
      }
    }
  }

  // Sibling names: no two children of one parent share a name (case-
  // insensitive), in the file or against the DB.
  const parentKey = (r: ValidatedRow): string | null => {
    if (r.action === "update") return `db:${byId.get(r.existing!.id)?.parentId ?? "ROOT"}`;
    if (r.parentRow !== null) return `row:${r.parentRow}`;
    if (r.parentCode !== null || r.parentSlug !== null) return r.parentId ? `db:${r.parentId}` : null;
    return "db:ROOT";
  };
  const dbSiblings = new Map<string, string[]>();
  for (const n of nodes) {
    const k = `db:${n.parentId ?? "ROOT"}|${n.name.toLowerCase()}`;
    dbSiblings.set(k, [...(dbSiblings.get(k) ?? []), n.id]);
  }
  const inFile = new Map<string, ValidatedRow[]>();
  for (const r of out) {
    const pk = parentKey(r);
    if (r.name === "" || pk === null) continue;
    const k = `${pk}|${r.name.toLowerCase()}`;
    inFile.set(k, [...(inFile.get(k) ?? []), r]);
  }
  for (const [k, list] of inFile) {
    if (list.length > 1) {
      for (const r of list) {
        r.errors.push("Fayl ichida dublikat");
        r.status = "error";
      }
    }
    const clash = (dbSiblings.get(k) ?? []).filter((id) => !list.some((r) => r.existing?.id === id));
    if (clash.length > 0) {
      for (const r of list) {
        if (r.errors.includes("Fayl ichida dublikat")) continue;
        r.errors.push("Bazada allaqachon bor");
        r.status = "error";
      }
    }
  }

  // A row hanging under a failed in-file parent fails too (to a fixpoint).
  for (let changed = true; changed; ) {
    changed = false;
    for (const r of out) {
      if (r.status === "error" || r.parentRow === null) continue;
      const p = byRow.get(r.parentRow);
      if (p && p.status === "error") {
        r.errors.push(`Ota qator xato (qator ${p.excelRow})`);
        r.status = "error";
        changed = true;
      }
    }
  }

  const errorCount = out.filter((r) => r.status === "error").length;
  return { bundleErrors: [], rows: out, okCount: out.length - errorCount, errorCount };
}

/** One line of the import report. */
export interface TaxonomyImportRow {
  excelRow: number;
  slug: string | null;
  code: string | null;
  status: "created" | "updated" | "skipped";
  error: string | null;
}

/**
 * Write the ok rows in one transaction: updates in place (name,
 * description), creates parents-first with fresh per-owner codes.
 * Rows with errors are reported as skipped (partial import); the caller
 * decides whether any error may be skipped at all.
 */
export async function executeTaxonomyImport(
  kind: TaxonomyKind,
  report: ValidationReport,
  ownerId: string,
  opts: { importBatchId?: string | null } = {}
): Promise<TaxonomyImportRow[]> {
  const cfg = KINDS[kind];
  const ok = report.rows.filter((r) => r.status === "ok");
  const results = new Map<number, TaxonomyImportRow>();
  for (const r of report.rows) {
    if (r.status === "error") {
      results.set(r.excelRow, {
        excelRow: r.excelRow,
        slug: r.slug,
        code: null,
        status: "skipped",
        error: r.errors.join("; "),
      });
    }
  }

  await db.transaction(async (tx) => {
    await lockOwnerCodes(tx, cfg.lockKey, ownerId);
    if (cfg.nested) {
      const table = cfg.table as typeof topics | typeof sources;
      const dbParents = new Set(ok.flatMap((r) => (r.parentId && r.action === "create" ? [r.parentId] : [])));
      for (const parentId of dbParents) await assertValidParent(tx, table, parentId, ownerId);
    }

    for (const r of ok.filter((x) => x.action === "update")) {
      const t = cfg.table;
      await tx
        .update(t)
        .set({ name: r.name, description: r.description })
        .where(and(eq(t.id, r.existing!.id), eq(t.ownerId, ownerId)));
      results.set(r.excelRow, {
        excelRow: r.excelRow,
        slug: r.slug,
        code: r.existing!.code,
        status: "updated",
        error: null,
      });
    }

    // Creates, one depth level at a time so in-file parents exist first.
    const creates = ok.filter((x) => x.action === "create");
    const createdId = new Map<number, string>();
    const [maxRow] = await tx
      .select({ maxCode: sql<string | null>`max(${cfg.table.code})` })
      .from(cfg.table)
      .where(eq(cfg.table.ownerId, ownerId));
    let runningMax = maxRow?.maxCode ?? "";
    let pending = creates;
    while (pending.length > 0) {
      const ready = pending.filter((r) => r.parentRow === null || createdId.has(r.parentRow));
      if (ready.length === 0) throw new Error("taxonomy import: unresolved in-file parent");
      const values = ready.map((r) => {
        const code = cfg.nextCode(runningMax ? [runningMax] : []);
        runningMax = code;
        const base = {
          ownerId,
          code,
          name: r.name,
          description: r.description,
          slug: r.slug,
          importBatchId: opts.importBatchId ?? null,
        };
        return cfg.nested
          ? { ...base, parentId: r.parentRow !== null ? createdId.get(r.parentRow)! : r.parentId }
          : base;
      });
      const inserted = await tx
        .insert(cfg.table)
        .values(values as never)
        .returning({ id: cfg.table.id, code: cfg.table.code });
      const idByCode = new Map(inserted.map((x) => [x.code, x.id]));
      ready.forEach((r, i) => {
        const code = values[i]!.code;
        createdId.set(r.excelRow, idByCode.get(code)!);
        results.set(r.excelRow, { excelRow: r.excelRow, slug: r.slug, code, status: "created", error: null });
      });
      const done = new Set(ready.map((r) => r.excelRow));
      pending = pending.filter((r) => !done.has(r.excelRow));
    }
  });

  return [...results.values()].sort((a, b) => a.excelRow - b.excelRow);
}

/** Starter workbook for one kind: header row plus example rows. */
export async function taxonomyTemplateXlsx(kind: TaxonomyKind): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(TAXONOMY_KIND_LABEL[kind]);
  if (kind === "age_categories") {
    sheet.columns = [
      { header: "name", key: "name", width: 30 },
      { header: "slug", key: "slug", width: 16 },
      { header: "description", key: "description", width: 50 },
    ];
    sheet.addRow({ name: "Misol: Abituriyent", slug: "abit", description: "Yangi yosh toifasi" });
    sheet.addRow({ name: "Misol: Olimpiadachi", slug: "olimp", description: "" });
  } else {
    sheet.columns = [
      { header: "name", key: "name", width: 40 },
      { header: "parent_id", key: "parent_id", width: 14 },
      { header: "description", key: "description", width: 50 },
      { header: "slug", key: "slug", width: 16 },
      { header: "parent_slug", key: "parent_slug", width: 16 },
    ];
    if (kind === "topics") {
      sheet.addRow({ name: "Misol: Sonlar nazariyasi", parent_id: 0, description: "Yangi asosiy mavzu", slug: "N" });
      sheet.addRow({ name: "Misol: Bo'linish", parent_slug: "N", description: "Shu fayldagi N ostiga", slug: "N1" });
      sheet.addRow({ name: "Misol: EKUB va EKUK", parent_slug: "N1", slug: "N1.5" });
      sheet.addRow({ name: "Misol: Uchburchaklar", parent_id: "T000001", description: "Mavjud T000001 ostiga" });
    } else {
      sheet.addRow({ name: "Misol: Olimpiadalar", parent_id: 0, slug: "OLIMP" });
      sheet.addRow({ name: "Misol: Shaxsiy to'plam 3781", parent_slug: "OLIMP", slug: "M3781", description: "Tashqi bank manbasi" });
    }
  }
  return new Uint8Array((await workbook.xlsx.writeBuffer()) as ArrayBuffer);
}

function cellToString(value: ExcelJS.CellValue): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  // exceljs sometimes returns { richText: [...] } or { result: ... } for formulas.
  if (typeof value === "object") {
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText.map((rt: ExcelJS.RichText) => rt.text ?? "").join("");
    }
    if ("result" in value && value.result != null) return String(value.result);
    if ("text" in value && typeof value.text === "string") return value.text;
  }
  return "";
}
