import "server-only";

import { sql } from "drizzle-orm";
import { db } from "@/db";
import type { RefRow } from "./refs";

export interface FoundRef extends RefRow {
  /** Has children, so problems can't be attached to it (leaf-only rule). */
  isParent: boolean;
}

const TABLES = { sources: true, topics: true, age_categories: false } as const;

/**
 * The owner's taxonomy rows that `refs` (codes or slugs) may name; feed
 * them to `buildRefIndex`. An import calls this once per chunk, so it
 * reads only the rows the chunk uses: loading whole tables every time
 * is what used up the database's monthly transfer quota (Dec 2026).
 */
export async function findRefs(
  table: keyof typeof TABLES,
  ownerId: string,
  refs: Iterable<string>
): Promise<FoundRef[]> {
  const wanted = [...new Set([...refs].map((r) => r.trim()).filter(Boolean))];
  if (wanted.length === 0) return [];
  // Same candidates as resolveRef: exact code, upper-cased code, slug in any case.
  const list = (values: string[]) => sql.join([...new Set(values)].map((v) => sql`${v}`), sql`, `);
  const codes = list(wanted.flatMap((r) => [r, r.toUpperCase()]));
  const slugs = list(wanted.map((r) => r.toLowerCase()));
  const t = sql.raw(table);
  const isParent = TABLES[table]
    ? sql`EXISTS (SELECT 1 FROM ${t} c WHERE c.parent_id = t.id AND c.owner_id = t.owner_id)`
    : sql`false`;
  const rows = (await db.execute(sql`
    SELECT t.id, t.code, t.slug, ${isParent} AS is_parent
    FROM ${t} t
    WHERE t.owner_id = ${ownerId} AND (t.code IN (${codes}) OR lower(t.slug) IN (${slugs}))
  `)) as unknown as Array<{ id: string; code: string; slug: string | null; is_parent: boolean }>;
  return rows.map((r) => ({ id: r.id, code: r.code, slug: r.slug, isParent: r.is_parent }));
}
