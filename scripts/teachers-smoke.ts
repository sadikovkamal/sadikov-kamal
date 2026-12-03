// Phase 1.3 teacher management: create → set-password link is
// single-use, a newer link revokes the older one, blocked accounts
// can't use links, duplicate email/telegram map to friendly errors.
// The throwaway teachers are deleted in `finally`.
//
// Run: NODE_OPTIONS=--conditions=react-server npx tsx scripts/teachers-smoke.ts

import "../src/db/load-env";

import bcrypt from "bcryptjs";
import { eq, inArray } from "drizzle-orm";
import { db } from "../src/db";
import { ageCategories, auditLog, courses, students, users } from "../src/db/schema";
import { listTeachers } from "../src/lib/teachers/queries";
import { createCourse } from "../src/lib/courses/mutations";
import { addStudent } from "../src/lib/students/mutations";
import {
  createTeacher,
  setTeacherDisabled,
  TeacherConflictError,
} from "../src/lib/teachers/mutations";
import {
  consumePasswordToken,
  createPasswordToken,
  findValidPasswordToken,
} from "../src/lib/teachers/password-tokens";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

async function rejectsConflict(fn: () => Promise<unknown>, needle: string) {
  try {
    await fn();
  } catch (e) {
    assert(e instanceof TeacherConflictError && e.message.includes(needle), `conflict "${needle}" (${e})`);
    return;
  }
  throw new Error(`expected conflict "${needle}"`);
}

async function main() {
  const tag = Date.now();
  const ids: string[] = [];
  try {
    const a = await createTeacher({
      fullName: "Teachers smoke a",
      email: `Smoke.A.${tag}@Local.Test`,
      telegramId: tag,
    });
    ids.push(a.id);
    const [ua] = await db.select().from(users).where(eq(users.id, a.id));
    assert(ua?.email === `smoke.a.${tag}@local.test`, "email lowercased");
    assert(ua.isTeacher && !ua.isAdmin, "teacher, not admin");
    assert(!(await bcrypt.compare("", ua.passwordHash)), "initial password unusable");
    const ages = await db.select().from(ageCategories).where(eq(ageCategories.ownerId, a.id));
    assert(ages.length === 12, `default age ladder (${ages.length})`);
    console.log("[1] createTeacher");

    await rejectsConflict(
      () => createTeacher({ fullName: "dup", email: `smoke.a.${tag}@local.test`, telegramId: null }),
      "email"
    );
    await rejectsConflict(
      () => createTeacher({ fullName: "dup", email: `smoke.b.${tag}@local.test`, telegramId: tag }),
      "Telegram"
    );
    console.log("[2] duplicate email / telegram → friendly conflict");

    assert((await findValidPasswordToken(a.token))?.userId === a.id, "fresh token valid");
    const newer = await createPasswordToken(a.id, "reset");
    assert((await findValidPasswordToken(a.token)) === null, "older link revoked");
    assert(!(await consumePasswordToken(a.token, "x".repeat(12))), "revoked link can't set");
    assert(await consumePasswordToken(newer, "Smoke-password-1"), "newest link sets password");
    assert(!(await consumePasswordToken(newer, "Smoke-password-2")), "link is single-use");
    const [after] = await db.select().from(users).where(eq(users.id, a.id));
    assert(await bcrypt.compare("Smoke-password-1", after!.passwordHash), "password stored");
    assert(!(await consumePasswordToken("not-a-token", "Smoke-password-3")), "unknown token rejected");
    console.log("[3] links: single-use, newest wins");

    const blocked = await createPasswordToken(a.id, "reset");
    await setTeacherDisabled(a.id, true);
    assert((await findValidPasswordToken(blocked)) === null, "blocked: link not shown");
    assert(!(await consumePasswordToken(blocked, "Smoke-password-4")), "blocked: link can't set");
    await setTeacherDisabled(a.id, false);
    assert(await consumePasswordToken(blocked, "Smoke-password-4"), "unblocked: link still usable");
    console.log("[4] blocked accounts can't use links");

    await createCourse(a.id, "Smoke kurs 1");
    await createCourse(a.id, "Smoke kurs 2");
    await addStudent(a.id, { telegramId: tag + 1, fullName: "Smoke o'quvchi" });
    const row = (await listTeachers()).find((t) => t.id === a.id);
    assert(row?.courseCount === 2 && row.studentCount === 1 && row.problemCount === 0, `counts ${JSON.stringify(row)}`);
    console.log("[5] teacher list counts courses and students");
  } finally {
    await db.delete(students).where(eq(students.telegramId, tag + 1));
    if (ids.length) {
      await db.delete(auditLog).where(inArray(auditLog.targetId, ids));
      await db.delete(courses).where(inArray(courses.ownerId, ids));
      await db.delete(ageCategories).where(inArray(ageCategories.ownerId, ids));
      await db.delete(users).where(inArray(users.id, ids));
    }
  }
  console.log("\nTeachers smoke: PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error("Teachers smoke FAILED:", e);
  process.exit(1);
});
