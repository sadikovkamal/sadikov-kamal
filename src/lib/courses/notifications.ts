import "server-only";

import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { appButton, background, deliver } from "@/lib/telegram/notify";
import { formatDue } from "./due";

/**
 * Bot notifications of roadmap 7.2.3 (the "bahoyingiz qo'yildi" one is
 * sent by gradeSubmission). Cron jobs await their sends; request-time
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
 * "Yangi yechim keldi" to the course's teacher right after a problem
 * submission — unless they opted into the daily digest. The lookup and
 * the send both run in the background (never hold the student's request).
 */
export async function notifyNewSubmission(submissionId: string): Promise<void> {
  const task = (async () => {
    const [row] = (await db.execute(sql`
      SELECT u.telegram_id, c.title AS course_title, p.title AS point_title,
        coalesce(ts.full_name, stu.first_name, 'O''quvchi') AS student_name
      FROM submissions sub
      JOIN ${STEP_CHAIN} ON s.id = sub.step_id
      JOIN users u ON u.id = c.owner_id
      JOIN students stu ON stu.id = sub.student_id
      LEFT JOIN teacher_students ts ON ts.teacher_id = u.id AND ts.student_id = stu.id
      WHERE sub.id = ${submissionId} AND u.telegram_id IS NOT NULL
        AND NOT u.notify_digest AND u.disabled_at IS NULL
    `)) as unknown as Array<{
      telegram_id: string | number;
      course_title: string;
      point_title: string;
      student_name: string;
    }>;
    if (!row) return;
    await deliver(
      Number(row.telegram_id),
      `Yangi yechim keldi: ${row.student_name} — "${row.course_title}", "${row.point_title}".`,
      appButton("Baholash", `/tg/t/${submissionId}`)
    );
  })().catch((e) => console.error("[notify] new submission:", e));
  await background(task);
}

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
 * student who hasn't handed in a test/problem step due within 24 h. The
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
          SELECT 1 FROM submissions x
          WHERE x.step_id = s.id AND x.student_id = e.student_id AND x.status <> 'returned'
        )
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
        `(${formatDue(r.due_at)}). Hali topshirmadingiz.`,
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
 * Cron (daily): one digest per teacher who opted in — problem solutions
 * that arrived since the last digest (first time: the last 24 h) and how
 * many still wait. Teachers with nothing new get no message and keep
 * their mark.
 */
export async function sendTeacherDigests(now = new Date()): Promise<number> {
  const at = ts(now);
  const rows = (await db.execute(sql`
    UPDATE users u SET last_digest_at = ${at}
    FROM (
      SELECT o.id,
        count(*) FILTER (WHERE sub.created_at > coalesce(o.last_digest_at, ${at} - interval '24 hours'))::int AS fresh,
        count(*) FILTER (WHERE sub.status = 'submitted')::int AS pending
      FROM users o
      JOIN courses c ON c.owner_id = o.id
      JOIN course_chapters ch ON ch.course_id = c.id
      JOIN course_stages st ON st.chapter_id = ch.id
      JOIN course_points p ON p.stage_id = st.id
      JOIN course_steps s ON s.point_id = p.id
      JOIN submissions sub ON sub.step_id = s.id AND sub.kind = 'problem'
      WHERE o.notify_digest AND o.telegram_id IS NOT NULL AND o.disabled_at IS NULL
        AND sub.created_at <= ${at}
        -- Only rows either count needs, not the whole history.
        AND (sub.status = 'submitted'
          OR sub.created_at > coalesce(o.last_digest_at, ${at} - interval '24 hours'))
      GROUP BY o.id
    ) d
    WHERE u.id = d.id AND d.fresh > 0
    RETURNING u.telegram_id, d.fresh, d.pending
  `)) as unknown as Array<{ telegram_id: string | number; fresh: number; pending: number }>;
  for (const r of rows) {
    await deliver(
      Number(r.telegram_id),
      `Kunlik hisobot: ${r.fresh} ta yangi yechim keldi. Baholanmagan: ${r.pending} ta.`,
      appButton("Topshiriqlar", "/tg/t")
    );
  }
  return rows.length;
}

/** Teacher's choice: a message per submission (false) or the daily digest (true). */
export async function getNotifyDigest(userId: string): Promise<boolean> {
  const [u] = await db.select({ on: users.notifyDigest }).from(users).where(eq(users.id, userId));
  return u?.on ?? false;
}

export async function setNotifyDigest(userId: string, on: boolean): Promise<void> {
  // Start the digest window now, so switching on doesn't replay old submissions.
  // The DB clock, like submissions.created_at: the app's clock may be skewed.
  await db
    .update(users)
    .set({ notifyDigest: on, lastDigestAt: on ? sql`now()` : null, updatedAt: new Date() })
    .where(eq(users.id, userId));
}
