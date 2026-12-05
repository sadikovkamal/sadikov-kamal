import { pgTable, uuid, text, jsonb, timestamp, index, primaryKey } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./users";
import { students } from "./students";
import { courseSteps } from "./courses";

/** Who changed what (Phase 7 grades; Phase 8 adds events + viewer). Migration 0027. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id"),
    details: jsonb("details").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("audit_log_created_at_idx").on(t.createdAt),
    index("audit_log_target_idx").on(t.targetType, t.targetId),
    index("audit_log_actor_id_idx").on(t.actorId).where(sql`${t.actorId} IS NOT NULL`),
  ]
);

/** "Muddat ertaga tugaydi" sent once per student × step × due date. */
export const dueReminders = pgTable(
  "due_reminders",
  {
    stepId: uuid("step_id")
      .notNull()
      .references(() => courseSteps.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.stepId, t.studentId, t.dueAt] }),
    index("due_reminders_student_id_idx").on(t.studentId),
  ]
);
