/**
 * Method identifier conventions.
 *
 * Mirror of `topic-codes.ts` but for the `methods` taxonomy.
 * Two parallel identifiers, both human-facing:
 *
 *   code    →  `M000042`     stable, sequential, assigned at create time,
 *                            never reused or re-numbered.
 *
 *   path    →  `1.2.3`       computed from tree position. Changes when
 *                            siblings reorder. Display-only — don't store.
 *
 * The internal UUID `id` still drives joins; these two are for humans.
 */

import type { Method } from "@/db/schema";
import { makeCodeFamily } from "@/lib/codes";

const methodCodes = makeCodeFamily({ prefix: "M", pad: 6 });

/** Next `M######` code after the highest in `existingCodes`. */
export const nextMethodCode = methodCodes.next;

// --- Hierarchy path -------------------------------------------------------

export interface MethodTreeNode<
  T extends Pick<Method, "id" | "parentId" | "code" | "name">,
> {
  method: T;
  /** Hierarchical position like "1.2.3" — empty string for orphans. */
  path: string;
  children: MethodTreeNode<T>[];
}

export function buildMethodTree<
  T extends Pick<Method, "id" | "parentId" | "code" | "name">,
>(methodsList: T[]): MethodTreeNode<T>[] {
  const byParent = new Map<string | null, T[]>();
  for (const m of methodsList) {
    const key = m.parentId ?? null;
    const arr = byParent.get(key) ?? [];
    arr.push(m);
    byParent.set(key, arr);
  }
  for (const arr of byParent.values()) {
    arr.sort((a, b) => a.code.localeCompare(b.code));
  }

  function build(
    parentId: string | null,
    parentPath: string
  ): MethodTreeNode<T>[] {
    const kids = byParent.get(parentId) ?? [];
    return kids.map((method, i) => {
      const path = parentPath ? `${parentPath}.${i + 1}` : String(i + 1);
      return {
        method,
        path,
        children: build(method.id, path),
      };
    });
  }

  return build(null, "");
}
