import "server-only";

import ExcelJS from "exceljs";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { XLSX_MAX_ROWS } from "./config";
import { nodeSlug, type ExportWarning } from "./format";
import { loadTaxonomy, type Taxonomy } from "./problems";

/**
 * Taxonomy → XLSX in the import v3 taxonomy format (docs/format-spec.md
 * §3): `slug`, `name`, `parent_slug`, `description`, plus columns the
 * importer ignores (`code`, `full_path`, `problem_count`).
 *
 * - `taksonomiya.xlsx`: one workbook, a sheet per kind (mavzular,
 *   manbalar, yosh toifalari, metodlar) — for reading and re-sorting.
 * - `taxonomy/<kind>_NN.xlsx`: the same rows, one kind per file and at
 *   most 500 rows each, because the importer reads only the first sheet
 *   and 500 rows. Import them in file-name order (sources, topics, age
 *   categories) before the problem ZIPs; a parent always comes before
 *   its children, in the same file or an earlier one.
 *
 * Methods have no importer: their sheet is for reference only.
 */

type Kind = keyof Taxonomy;

const KINDS: { kind: Kind; sheet: string; file: string; nested: boolean }[] = [
  { kind: "topics", sheet: "mavzular", file: "2_mavzular", nested: true },
  { kind: "sources", sheet: "manbalar", file: "1_manbalar", nested: true },
  { kind: "ageCategories", sheet: "yosh toifalari", file: "3_yosh_toifalari", nested: false },
  { kind: "methods", sheet: "metodlar", file: "4_metodlar_faqat_malumot", nested: true },
];

export interface TaxonomyRow {
  slug: string;
  name: string;
  parent_slug: string;
  description: string;
  code: string;
  full_path: string;
  problem_count: number;
}

async function problemCounts(ownerId: string): Promise<Record<Kind, Map<string, number>>> {
  const q = async (query: ReturnType<typeof sql>) =>
    new Map(((await db.execute(query)) as unknown as { id: string; n: number }[]).map((r) => [r.id, Number(r.n)]));
  const [sources, topics, ageCategories, methods] = await Promise.all([
    q(sql`SELECT source_id::text AS id, count(*)::int AS n FROM problems WHERE created_by = ${ownerId} GROUP BY source_id`),
    q(sql`SELECT pt.topic_id::text AS id, count(*)::int AS n FROM problem_topics pt JOIN problems p ON p.id = pt.problem_id WHERE p.created_by = ${ownerId} GROUP BY pt.topic_id`),
    q(sql`SELECT pa.age_category_id::text AS id, count(*)::int AS n FROM problem_age_categories pa JOIN problems p ON p.id = pa.problem_id WHERE p.created_by = ${ownerId} GROUP BY pa.age_category_id`),
    q(sql`SELECT pm.method_id::text AS id, count(*)::int AS n FROM problem_methods pm JOIN problems p ON p.id = pm.problem_id WHERE p.created_by = ${ownerId} GROUP BY pm.method_id`),
  ]);
  return { sources, topics, ageCategories, methods };
}

interface FullNode {
  id: string;
  code: string;
  name: string;
  slug: string | null;
  parentId: string | null;
  description: string | null;
}

/** Rows of one kind, parents first (depth-first, siblings by code). */
export function taxonomyRows(nodes: FullNode[], counts: Map<string, number>): TaxonomyRow[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const children = new Map<string | null, FullNode[]>();
  for (const n of nodes) {
    const p = n.parentId && byId.has(n.parentId) ? n.parentId : null;
    children.set(p, [...(children.get(p) ?? []), n]);
  }
  for (const list of children.values()) list.sort((a, b) => a.code.localeCompare(b.code));
  const out: TaxonomyRow[] = [];
  const seen = new Set<string>();
  const walk = (parent: FullNode | null, path: string[]) => {
    for (const n of children.get(parent?.id ?? null) ?? []) {
      if (seen.has(n.id)) continue;
      seen.add(n.id);
      const full = [...path, n.name];
      out.push({
        slug: nodeSlug(n),
        name: n.name,
        parent_slug: parent ? nodeSlug(parent) : "",
        description: n.description ?? "",
        code: n.code,
        full_path: full.join(" › "),
        problem_count: counts.get(n.id) ?? 0,
      });
      walk(n, full);
    }
  };
  walk(null, []);
  return out;
}

/** What the taxonomy importer would refuse or change (names, slugs, siblings). */
export function taxonomyWarnings(kind: string, rows: TaxonomyRow[]): ExportWarning[] {
  const out: ExportWarning[] = [];
  const slugs = new Map<string, string>();
  const siblings = new Map<string, string>();
  for (const r of rows) {
    const w = (level: ExportWarning["level"], message: string) => out.push({ ref: `${kind}:${r.code}`, level, message });
    const k = r.slug.toLowerCase();
    if (slugs.has(k)) w("xato", `slug ${r.slug} ${slugs.get(k)} bilan bir xil`);
    else slugs.set(k, r.code);
    if (!r.name.trim()) w("xato", "nomi bo'sh");
    if (r.name.length > 100) w("xato", "nomi 100 belgidan uzun");
    if (r.name !== r.name.trim()) w("diqqat", "nomi boshida/oxirida bo'shliq bor — import kesadi");
    if (r.description.length > 1000) w("xato", "ta'rifi 1000 belgidan uzun");
    const sk = `${r.parent_slug.toLowerCase()}|${r.name.trim().toLowerCase()}`;
    if (siblings.has(sk)) w("xato", `bir ota ostida bir xil nom: ${siblings.get(sk)} bilan`);
    else siblings.set(sk, r.code);
  }
  return out;
}

const COLUMNS = (nested: boolean) => [
  { header: "slug", key: "slug", width: 18 },
  { header: "name", key: "name", width: 40 },
  ...(nested ? [{ header: "parent_slug", key: "parent_slug", width: 18 }] : []),
  { header: "description", key: "description", width: 30 },
  { header: "code", key: "code", width: 10 },
  { header: "full_path", key: "full_path", width: 60 },
  { header: "problem_count", key: "problem_count", width: 14 },
];

function addSheet(wb: ExcelJS.Workbook, name: string, nested: boolean, rows: TaxonomyRow[]) {
  const sheet = wb.addWorksheet(name);
  sheet.columns = COLUMNS(nested);
  sheet.getRow(1).font = { bold: true };
  // Values are always written as text cells (never formulas or numbers).
  for (const r of rows) sheet.addRow(r);
}

async function xlsxBytes(wb: ExcelJS.Workbook): Promise<Uint8Array> {
  return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}

export interface TaxonomyExport {
  /** File name → bytes: `taksonomiya.xlsx` and `taxonomy/*.xlsx`. */
  files: Map<string, Uint8Array>;
  counts: Record<Kind, number>;
  warnings: ExportWarning[];
}

export async function buildTaxonomyExport(ownerId: string): Promise<TaxonomyExport> {
  const [taxo, counts, descriptions] = await Promise.all([
    loadTaxonomy(ownerId),
    problemCounts(ownerId),
    loadDescriptions(ownerId),
  ]);
  const files = new Map<string, Uint8Array>();
  const warnings: ExportWarning[] = [];
  const all = new ExcelJS.Workbook();
  const rowCounts = {} as Record<Kind, number>;
  for (const k of KINDS) {
    const nodes = taxo[k.kind].map((n) => ({ ...n, description: descriptions[k.kind].get(n.id) ?? null }));
    const rows = taxonomyRows(nodes, counts[k.kind]);
    rowCounts[k.kind] = rows.length;
    warnings.push(...taxonomyWarnings(k.sheet, rows));
    addSheet(all, k.sheet, k.nested, rows);
    const chunks = Math.max(1, Math.ceil(rows.length / XLSX_MAX_ROWS));
    for (let i = 0; i < chunks; i++) {
      const wb = new ExcelJS.Workbook();
      addSheet(wb, k.sheet, k.nested, rows.slice(i * XLSX_MAX_ROWS, (i + 1) * XLSX_MAX_ROWS));
      const suffix = chunks > 1 ? `_${String(i + 1).padStart(2, "0")}` : "";
      files.set(`taxonomy/${k.file}${suffix}.xlsx`, await xlsxBytes(wb));
    }
  }
  files.set("taksonomiya.xlsx", await xlsxBytes(all));
  return { files, counts: rowCounts, warnings };
}

async function loadDescriptions(ownerId: string): Promise<Record<Kind, Map<string, string | null>>> {
  const q = async (table: string) =>
    new Map(
      (
        (await db.execute(
          sql`SELECT id::text AS id, description FROM ${sql.identifier(table)} WHERE owner_id = ${ownerId}`
        )) as unknown as { id: string; description: string | null }[]
      ).map((r) => [r.id, r.description])
    );
  const [sources, topics, ageCategories, methods] = await Promise.all([
    q("sources"),
    q("topics"),
    q("age_categories"),
    q("methods"),
  ]);
  return { sources, topics, ageCategories, methods };
}
