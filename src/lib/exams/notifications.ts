import "server-only";

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { formatDue } from "@/lib/courses/due";
import { appButton, deliver } from "@/lib/telegram/notify";
import { formatPoints } from "./rules";
import { BEST_ATTEMPTS, closeOverdue } from "./student";

/** Messages per run: a Worker may only make so many requests at once. */
const BATCH = 200;

/**
 * Cron (every 30 minutes): hand in attempts whose time is over, remind
 * those who asked up to 35 minutes before the start, and tell every
 * participant their place once an exam with an end is over. A message is
 * claimed (marked) before it is sent, so overlapping runs never repeat it.
 */
export async function runExamCron(): Promise<{ closed: number; reminded: number; results: number }> {
  const closed = await closeOverdue();
  const reminded = await sendReminders();
  const results = await sendResults();
  return { closed, reminded, results };
}

async function sendReminders(): Promise<number> {
  const rows = (await db.execute(sql`
    UPDATE exam_reminders r SET sent_at = now()
    FROM exams e, students s
    WHERE e.id = r.exam_id AND s.id = r.student_id AND r.sent_at IS NULL
      AND e.status = 'published' AND e.starts_at > now() AND e.starts_at <= now() + interval '35 minutes'
      AND (r.exam_id, r.student_id) IN (
        SELECT x.exam_id, x.student_id FROM exam_reminders x JOIN exams y ON y.id = x.exam_id
        WHERE x.sent_at IS NULL AND y.status = 'published'
          AND y.starts_at > now() AND y.starts_at <= now() + interval '35 minutes' LIMIT ${BATCH})
    RETURNING r.exam_id, r.student_id, s.telegram_id, e.title, e.starts_at
  `)) as unknown as Array<{
    exam_id: string;
    student_id: string;
    telegram_id: string | number;
    title: string;
    starts_at: Date | string;
  }>;
  for (const r of rows) {
    const res = await deliver(
      Number(r.telegram_id),
      `⏰ «${r.title}» tez orada boshlanadi: ${formatDue(r.starts_at)}.\n\nTayyormisiz?`,
      appButton("Ochish", `/tg/o/${r.exam_id}`)
    );
    if (res === "failed") {
      await db.execute(sql`
        UPDATE exam_reminders SET sent_at = NULL WHERE exam_id = ${r.exam_id} AND student_id = ${r.student_id}`);
    }
  }
  return rows.length;
}

async function sendResults(): Promise<number> {
  const ended = (await db.execute(sql`
    SELECT e.id, e.title, e.review, e.show_ranking FROM exams e
    WHERE e.status = 'published' AND e.ends_at <= now() AND e.ends_at > now() - interval '3 days'
      AND EXISTS (SELECT 1 FROM exam_attempts a
        WHERE a.exam_id = e.id AND a.submitted_at IS NOT NULL AND a.notified_at IS NULL)
      -- Wait for the last running attempts: places must be final.
      AND NOT EXISTS (SELECT 1 FROM exam_attempts a WHERE a.exam_id = e.id AND a.submitted_at IS NULL)
    ORDER BY e.ends_at LIMIT 5
  `)) as unknown as Array<{ id: string; title: string; review: string; show_ranking: boolean }>;
  let sent = 0;
  for (const e of ended) {
    if (sent >= BATCH) break;
    const rows = (await db.execute(sql`
      WITH best AS (${BEST_ATTEMPTS(e.id)}),
      ranked AS (SELECT *, rank() OVER (ORDER BY score DESC, seconds)::int AS place, count(*) OVER ()::int AS total FROM best),
      todo AS (
        SELECT DISTINCT student_id FROM exam_attempts WHERE exam_id = ${e.id} AND notified_at IS NULL LIMIT ${BATCH - sent}),
      claimed AS (
        UPDATE exam_attempts SET notified_at = now()
        WHERE exam_id = ${e.id} AND student_id IN (SELECT student_id FROM todo) RETURNING student_id)
      SELECT r.id AS attempt_id, r.student_id, r.place, r.total, r.score, r.max_score, s.telegram_id
      FROM ranked r JOIN students s ON s.id = r.student_id
      WHERE r.student_id IN (SELECT student_id FROM claimed)
        AND s.bot_started_at IS NOT NULL AND s.bot_blocked_at IS NULL
    `)) as unknown as Array<{
      attempt_id: string;
      student_id: string;
      place: number;
      total: number;
      score: number;
      max_score: number;
      telegram_id: string | number;
    }>;
    for (const r of rows) {
      const medal = e.show_ranking ? (["🥇", "🥈", "🥉"][r.place - 1] ?? "🏁") : "🏁";
      const res = await deliver(
        Number(r.telegram_id),
        `${medal} «${e.title}» yakunlandi!\n\n` +
          `Natijangiz: ${formatPoints(r.score)} / ${formatPoints(r.max_score)} ball` +
          (e.show_ranking ? `\nO'rningiz: ${r.place} (${r.total} ishtirokchidan)` : "") +
          (e.review === "never" ? "" : `\n\nTo'g'ri javoblar va tahlil ochildi.`),
        appButton("Natijani ko'rish", `/tg/a/${r.attempt_id}`)
      );
      if (res === "failed") {
        await db.execute(sql`
          UPDATE exam_attempts SET notified_at = NULL WHERE exam_id = ${e.id} AND student_id = ${r.student_id}`);
      }
    }
    sent += rows.length;
  }
  return sent;
}
