/**
 * Source identifier conventions.
 *
 * Mirror of `topic-codes.ts` and `age-category-codes.ts` for the
 * `sources` table. Stable `S######` handle assigned at create time,
 * never reused or re-numbered. The slug column was dropped — `name`
 * is the display label, `code` is the stable handle, internal UUID
 * `id` drives joins.
 */

import { makeCodeFamily } from "@/lib/codes";

const sourceCodes = makeCodeFamily({ prefix: "S", pad: 6 });

export const SOURCE_CODE_REGEX = sourceCodes.regex;

/** Next `S######` code after the highest in `existingCodes`. */
export const nextSourceCode = sourceCodes.next;

// --- Hierarchy ---------------------------------------------------------------

export interface SourceTreeNode<
  T extends { id: string; parentId: string | null; code: string; name: string },
> {
  source: T;
  children: SourceTreeNode<T>[];
}

/**
 * Build a forest from a flat list. Siblings are sorted by code so the
 * traversal order matches the stable insertion sequence — admins reading
 * the tree top-to-bottom see the same order they created.
 */
export function buildSourceTree<
  T extends { id: string; parentId: string | null; code: string; name: string },
>(rows: T[]): SourceTreeNode<T>[] {
  const byParent = new Map<string | null, T[]>();
  for (const r of rows) {
    const key = r.parentId ?? null;
    const arr = byParent.get(key) ?? [];
    arr.push(r);
    byParent.set(key, arr);
  }
  for (const arr of byParent.values()) {
    arr.sort((a, b) => a.code.localeCompare(b.code));
  }

  function build(parentId: string | null): SourceTreeNode<T>[] {
    const kids = byParent.get(parentId) ?? [];
    return kids.map((source) => ({
      source,
      children: build(source.id),
    }));
  }

  return build(null);
}

/**
 * Depth-first flatten with `depth` annotation — handy for indented
 * dropdowns (parent picker), CSVs, etc.
 */
export function flattenSourceTree<
  T extends { id: string; parentId: string | null; code: string; name: string },
>(roots: SourceTreeNode<T>[]): Array<{ source: T; depth: number }> {
  const out: Array<{ source: T; depth: number }> = [];
  function walk(nodes: SourceTreeNode<T>[], depth: number) {
    for (const n of nodes) {
      out.push({ source: n.source, depth });
      walk(n.children, depth + 1);
    }
  }
  walk(roots, 0);
  return out;
}
