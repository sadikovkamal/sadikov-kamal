import type { TestListFilters } from "@/lib/tests/queries";
import { parseVisibility } from "../problems/_url-state";

/** The tests list's filters from its URL; malformed values are dropped. */
export function parseTestFilters(one: (key: string) => string | null | undefined): TestListFilters {
  const kind = one("kind");
  const level = one("level") ?? "";
  return {
    search: one("q") || undefined,
    kind: kind === "closed" || kind === "open" ? kind : undefined,
    topicCodes: one("topic") ? [one("topic")!] : [],
    ageCategoryCodes: one("ageCategory") ? [one("ageCategory")!] : [],
    level: /^[0-5]$/.test(level) ? Number(level) : undefined,
    isPublic: parseVisibility(one("visibility")),
  };
}
