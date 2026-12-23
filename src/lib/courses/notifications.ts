import "server-only";

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { appButton, background, deliver } from "@/lib/telegram/notify";
import { formatDue } from "./due";

/**
 * Bot notifications about courses (the mentor's grade is announced by
 * mentor.ts, sales by sales/orders.ts). Cron jobs await their sends; request-time
 * ones run in the background.
 */

const STEP_CHAIN = sql.raw(`course_steps s
  JOIN course_points p ON p.id = s.point_id
  JOIN course_stages st ON st.id = p.stage_id
  JOIN course_chapters ch ON ch.id = st.chapter_id
  JOIN courses c ON c.id = ch.course_id`);

/**
 * A timestamp parameter for raw `sql`: postgres-js can't bind a JS Date
 * there (it throws ERR_INVALID_ARG_TYPE), so send ISO text and cast.
 */
const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`;

/**
 * "Sizga kurs ochildi" to students of a published course: the given ones
 * (just enrolled) or, without `studentIds`, everyone enrolled (the course
 * was just published). Only students the bot can write to — it may not
 * start a conversation itself. Runs in the background.
 */
export async function notifyEnrolled(courseId: string, studentIds?: string[]): Promise<void> {
  if (studentIds && studentIds.length === 0) return;
  const only = studentIds
    ? sql`AND stu.id IN (${sql.join(studentIds.map((id) => sql`${id}::uuid`), sql`, `)})`
    : sql``;
  const task = (async () => {
    const rows = (await db.execute(sql`
      SELECT stu.telegram_id, c.title
      FROM course_enrollments e
      JOIN courses c ON c.id = e.course_id
      JOIN users u ON u.id = c.owner_id
      JOIN students stu ON stu.id = e.student_id
      WHERE c.id = ${courseId} AND c.status = 'published' AND u.disabled_at IS NULL
        AND e.removed_at IS NULL
        AND stu.bot_started_at IS NOT NULL AND stu.bot_blocked_at IS NULL ${only}
    `)) as unknown as Array<{ telegram_id: string | number; title: string }>;
    const button = appButton("Kursni ochish", `/tg/c/${courseId}`);
    for (const r of rows) {
      await deliver(Number(r.telegram_id), `Sizga "${r.title}" kursi ochildi.`, button);
    }
  })().catch((e) => console.error("[notify] enrolled:", e));
  await background(task);
}

/**
 * Cron (hourly): "muddat tugashiga 1 kundan kam qoldi" for every enrolled
 * student who hasn't finished a test/problem step due within 24 h. The
 * due_reminders insert and the selection are one statement, so each
 * student × step × due date is messaged at most once even if runs overlap.
 * A send that fails for a transient reason gives its marker back, so the
 * next run tries again; returns how many were handled (sent or blocked).
 */
export async function sendDueReminders(now = new Date()): Promise<number> {
  const at = ts(now);
  const rows = (await db.execute(sql`
    WITH due AS (
      SELECT s.id AS step_id, e.student_id, s.due_at, s.kind, stu.telegram_id,
        c.title AS course_title, p.title AS point_title
      FROM ${STEP_CHAIN}
      JOIN users u ON u.id = c.owner_id
      JOIN course_enrollments e ON e.course_id = c.id AND e.removed_at IS NULL
      JOIN students stu ON stu.id = e.student_id
      WHERE s.kind IN ('test', 'problem') AND s.hidden_at IS NULL
        AND s.due_at > ${at} AND s.due_at <= ${at} + interval '24 hours'
        AND c.status = 'published' AND u.disabled_at IS NULL AND stu.bot_blocked_at IS NULL
        AND stu.bot_started_at IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM step_progress sp
          WHERE sp.step_id = s.id AND sp.student_id = e.student_id AND sp.completed_at IS NOT NULL
        )
        AND (s.kind = 'problem' OR NOT EXISTS (
          SELECT 1 FROM submissions x WHERE x.step_id = s.id AND x.student_id = e.student_id
        ))
    ), sent AS (
      INSERT INTO due_reminders (step_id, student_id, due_at)
      SELECT step_id, student_id, due_at FROM due
      ON CONFLICT DO NOTHING
      RETURNING step_id, student_id
    )
    SELECT due.* FROM due JOIN sent USING (step_id, student_id)
  `)) as unknown as Array<{
    kind: "test" | "problem";
    due_at: Date | string;
    telegram_id: string | number;
    course_title: string;
    point_title: string;
    step_id: string;
    student_id: string;
  }>;
  let handled = 0;
  for (const r of rows) {
    const result = await deliver(
      Number(r.telegram_id),
      `Eslatma: "${r.course_title}" kursidagi "${r.point_title}" ` +
        `${r.kind === "test" ? "testi" : "masalasi"} muddati tugashiga 1 kundan kam qoldi ` +
        `(${formatDue(r.due_at)}). Hali bajarmadingiz.`,
      appButton("Topshiriqni ochish", `/tg/s/${r.step_id}`)
    );
    if (result === "failed") {
      await db
        .execute(
          sql`DELETE FROM due_reminders WHERE step_id = ${r.step_id} AND student_id = ${r.student_id}`
        )
        .catch((e) => console.error("[notify] reminder marker:", e));
    } else {
      handled++;
    }
  }
  return handled;
}

/**
 * Cron (daily): tells each mentor how many problems their students marked
 * "Yechdim" in the last 24 hours that they haven't checked yet. Mentors
 * with nothing new get no message.
 */
export async function sendMentorDigests(now = new Date()): Promise<number> {
  const at = ts(now);
  const rows = (await db.execute(sql`
    SELECT m.telegram_id, count(*)::int AS fresh, count(DISTINCT e.student_id)::int AS students
    FROM ${STEP_CHAIN}
    JOIN users u ON u.id = c.owner_id
    JOIN course_enrollments e ON e.course_id = c.id AND e.removed_at IS NULL
    JOIN students m ON m.id = e.mentor_id
    JOIN step_progress sp ON sp.step_id = s.id AND sp.student_id = e.student_id
    WHERE s.kind = 'problem' AND s.hidden_at IS NULL
      AND c.status = 'published' AND u.disabled_at IS NULL
      AND m.bot_started_at IS NOT NULL AND m.bot_blocked_at IS NULL
      AND sp.completed_at > ${at} - interval '24 hours' AND sp.completed_at <= ${at}
      AND NOT EXISTS (
        SELECT 1 FROM submissions x
        WHERE x.step_id = s.id AND x.student_id = e.student_id AND x.status = 'graded')
    GROUP BY m.id, m.telegram_id
  `)) as unknown as Array<{ telegram_id: string | number; fresh: number; students: number }>;
  for (const r of rows) {
    await deliver(
      Number(r.telegram_id),
      `Bugun ${r.students} ta o'quvchingiz ${r.fresh} ta masalani yechdim deb belgiladi. ` +
        `Daftarini ko'rib, ball qo'yishingiz mumkin.`,
      appButton("O'quvchilarim", "/tg/m")
    );
  }
  return rows.length;
}
