/**
 * Topic identifier conventions.
 *
 * Two parallel identifiers, both human-facing:
 *
 *   code    →  `T000042`     stable, sequential, assigned at create time,
 *                            never reused or re-numbered.
 *
 *   path    →  `1.2.3`       computed from tree position. Changes when
 *                            siblings reorder. Display-only — don't store.
 *
 * The internal UUID `id` still drives joins; these two are for humans.
 */

import type { Topic } from "@/db/schema";
import { makeCodeFamily } from "@/lib/codes";

const topicCodes = makeCodeFamily({ prefix: "T", pad: 6 });

export const TOPIC_CODE_REGEX = topicCodes.regex;

/** Next `T######` code after the highest in `existingCodes`. */
export const nextTopicCode = topicCodes.next;

// --- Hierarchy path -------------------------------------------------------

export interface TopicTreeNode<T extends Pick<Topic, "id" | "parentId" | "code" | "name">> {
  topic: T;
  /** Hierarchical position like "1.2.3" — empty string for orphans (shouldn't happen with FK). */
  path: string;
  children: TopicTreeNode<T>[];
}

/**
 * Build a forest from a flat list, computing the `path` for every node
 * based on its position among its siblings. Siblings are sorted by code
 * so the path matches the stable sequence (T000001 → "1", T000002 → "2").
 *
 * Returns roots. Walk `children` recursively to render a tree.
 */
export function buildTopicTree<
  T extends Pick<Topic, "id" | "parentId" | "code" | "name">,
>(topics: T[]): TopicTreeNode<T>[] {
  const byParent = new Map<string | null, T[]>();
  for (const t of topics) {
    const key = t.parentId ?? null;
    const arr = byParent.get(key) ?? [];
    arr.push(t);
    byParent.set(key, arr);
  }
  // Stable sort by code within each parent group.
  for (const arr of byParent.values()) {
    arr.sort((a, b) => a.code.localeCompare(b.code));
  }

  function build(parentId: string | null, parentPath: string): TopicTreeNode<T>[] {
    const kids = byParent.get(parentId) ?? [];
    return kids.map((topic, i) => {
      const path = parentPath ? `${parentPath}.${i + 1}` : String(i + 1);
      return {
        topic,
        path,
        children: build(topic.id, path),
      };
    });
  }

  return build(null, "");
}
