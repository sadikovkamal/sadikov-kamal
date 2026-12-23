import { bankTopics, listBank, type BankFilters } from "@/lib/practice/bank";
import { asStudent } from "../_shared";

const STATUSES = ["new", "solved", "tried"] as const;

/** Public problems or tests: a page of them, and the topics to narrow by. */
export async function GET(request: Request) {
  const sp = new URL(request.url).searchParams;
  const level = sp.get("level") ?? "";
  const filters: BankFilters = {
    kind: sp.get("kind") === "test" ? "test" : "problem",
    q: sp.get("q") ?? undefined,
    topic: sp.get("topic") || undefined,
    level: /^[0-5]$/.test(level) ? Number(level) : undefined,
    status: STATUSES.find((s) => s === sp.get("status")),
  };
  const page = Math.min(10_000, Math.max(1, Number.parseInt(sp.get("page") ?? "1", 10) || 1));
  return asStudent(request, async (id) => {
    const [list, topics] = await Promise.all([listBank(id, filters, page), bankTopics(id, filters.kind)]);
    return { ...list, page, topics };
  });
}
