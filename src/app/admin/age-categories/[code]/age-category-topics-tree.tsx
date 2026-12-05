"use client";

import type { TopicWithCount } from "@/lib/taxonomy/queries";
import { TopicDistributionTree } from "../../topics/topic-distribution-tree";

/**
 * Twin of /admin/sources/[code]/source-topics-tree, but scoped to a
 * single age category instead of a source. Per product decision the
 * navigation target uses ONLY (topic × ageCategory) — no source filter
 * unless the page's source filter has a selection — so admins see every
 * problem in this age band for the chosen topic.
 */
export function AgeCategoryTopicsTree({
  topics,
  ageCategoryCode,
  selectedSourceCodes = [],
}: {
  topics: TopicWithCount[];
  ageCategoryCode: string;
  /** Currently selected source codes from the page's filter. The
   *  click-through preserves them so the resulting problems list
   *  shows the same (age × sources × topic) intersection the user
   *  was looking at. */
  selectedSourceCodes?: string[];
}) {
  function hrefFor(topicCode: string) {
    const params = new URLSearchParams();
    params.set("ageCategory", ageCategoryCode);
    params.set("topic", topicCode);
    if (selectedSourceCodes.length > 0) {
      params.set("source", selectedSourceCodes.join(","));
    }
    return `/admin/problems?${params.toString()}`;
  }

  return <TopicDistributionTree topics={topics} hrefFor={hrefFor} />;
}
