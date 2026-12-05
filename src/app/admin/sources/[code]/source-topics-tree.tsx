"use client";

import type { TopicWithCount } from "@/lib/taxonomy/queries";
import { TopicDistributionTree } from "../../topics/topic-distribution-tree";

/**
 * Mavzular daraxti — restricted to topics that actually carry problems
 * inside one specific source. Read view: clicking any topic (parent or
 * leaf) opens the problems list filtered by `source × topic` (parents
 * cascade server-side), keeping the page's age filter.
 */
export function SourceTopicsTree({
  topics,
  sourceCode,
  selectedAgeCategoryCodes = [],
}: {
  topics: TopicWithCount[];
  sourceCode: string;
  /** Currently selected age-category codes from the page's filter.
   *  The click-through preserves them so the resulting problems list
   *  shows the same (source × ages × topic) intersection the user
   *  was looking at. */
  selectedAgeCategoryCodes?: string[];
}) {
  function hrefFor(topicCode: string) {
    const params = new URLSearchParams();
    params.set("source", sourceCode);
    params.set("topic", topicCode);
    if (selectedAgeCategoryCodes.length > 0) {
      params.set("ageCategory", selectedAgeCategoryCodes.join(","));
    }
    return `/admin/problems?${params.toString()}`;
  }

  return <TopicDistributionTree topics={topics} hrefFor={hrefFor} />;
}
