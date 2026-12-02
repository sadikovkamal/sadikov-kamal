import "server-only";

import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * How many distinct courses use each given problem / test question (hidden
 * steps count: they still hold the link). Ids missing from the map are
 * unused. Feeds the "N ta kursda ishlatilgan" badge and the delete guard.
 */
export async function courseUsage(
  tx: Pick<typeof db, "execute">,
  kind: "problem" | "test",
  ids: string[]
): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const col = sql.raw(kind === "problem" ? "problem_id" : "test_question_id");
  const list = sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);
  const rows = (await tx.execute(sql`
    SELECT s.${col} AS id, count(DISTINCT ch.course_id)::int AS n
    FROM course_steps s
    JOIN course_points p ON p.id = s.point_id
    JOIN course_stages st ON st.id = p.stage_id
    JOIN course_chapters ch ON ch.id = st.chapter_id
    WHERE s.${col} IN (${list})
    GROUP BY s.${col}
  `)) as unknown as Array<{ id: string; n: number }>;
  return new Map(rows.map((r) => [r.id, r.n]));
}

/** Teacher-facing refusal text, or null when nothing is used. */
export async function usedInCoursesMessage(
  tx: Pick<typeof db, "execute">,
  kind: "problem" | "test",
  ids: string[]
): Promise<string | null> {
  const used = await courseUsage(tx, kind, ids);
  if (used.size === 0) return null;
  const what = kind === "problem" ? "masala" : "test";
  if (ids.length === 1) {
    return `Bu ${what} ${used.get(ids[0]!)} ta kursda ishlatilgan. Avval uni kursdan olib tashlang.`;
  }
  return `${used.size} ta ${what} kurslarda ishlatilgan. Avval ularni kursdan olib tashlang.`;
}
