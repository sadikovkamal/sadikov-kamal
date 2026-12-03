// Phase 8 smoke: platform overview counts (8.1.1) and audit events for
// teacher create / block / unblock and course archive, plus the viewer
// query (8.1.3). Cleans up what it creates.
//
// Run: NODE_OPTIONS="--conditions=react-server" npx tsx scripts/admin-smoke.ts

import "../src/db/load-env";

import { and, eq, inArray } from "drizzle-orm";
import { db } from "../src/db";
import { ageCategories, auditLog, courses, users } from "../src/db/schema";
import { createTeacher, setTeacherDisabled } from "../src/lib/teachers/mutations";
import { createCourse, updateCourse } from "../src/lib/courses/mutations";
import { getPlatformOverview, listAudit } from "../src/lib/admin/overview";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

async function main() {
  const admin = await db.query.users.findFirst({ where: (u, { eq }) => eq(u.email, "admin@example.com") });
  assert(admin, "seeded admin missing — run npm run db:seed");
  const tag = Date.now();
  let teacherId: string | null = null;
  const targets: string[] = [];
  try {
    const before = await getPlatformOverview();
    assert(before.activity.length === 30, `activity days ${before.activity.length}`);

    const t = await createTeacher({ fullName: `Admin smoke ${tag}`, email: `admin.smoke.${tag}@local.test`, telegramId: null }, admin.id);
    teacherId = t.id;
    targets.push(t.id);
    await setTeacherDisabled(t.id, true, admin.id);
    await setTeacherDisabled(t.id, false, admin.id);
    const courseId = await createCourse(t.id, `Smoke kurs ${tag}`);
    targets.push(courseId);
    await updateCourse(t.id, courseId, { status: "published" });
    await updateCourse(t.id, courseId, { title: "renamed" }); // no status change → no event
    await updateCourse(t.id, courseId, { status: "archived" });

    const events = await db
      .select({ action: auditLog.action, actorId: auditLog.actorId, details: auditLog.details })
      .from(auditLog)
      .where(inArray(auditLog.targetId, targets))
      .orderBy(auditLog.createdAt);
    const actions = events.map((e) => e.action);
    assert(
      JSON.stringify(actions) === JSON.stringify(["teacher.create", "teacher.block", "teacher.unblock", "course.status", "course.archive"]),
      `actions ${actions}`
    );
    assert(events.slice(0, 3).every((e) => e.actorId === admin.id), "admin is the actor of teacher events");
    assert(events[4]!.actorId === t.id, "teacher is the actor of the archive");
    const archive = events[4]!.details as Record<string, unknown>;
    assert(archive.from === "published" && archive.to === "archived" && archive.title === "renamed", JSON.stringify(archive));
    console.log(`[1] audit events: ${actions.join(", ")}`);

    const viewed = await listAudit({ action: "course.archive", limit: 5 });
    assert(viewed[0]?.targetId === courseId && viewed[0].actorName === `Admin smoke ${tag}`, "viewer filter + actor name");
    const page2 = await listAudit({ before: viewed[0]!.createdAt, limit: 200 });
    assert(!page2.some((r) => r.id === viewed[0]!.id), "keyset paging excludes the cursor row");
    console.log("[2] audit viewer filters, names the actor and pages");

    const after = await getPlatformOverview();
    assert(after.teachers.active === before.teachers.active + 1, "teacher counted");
    assert(after.courses.archived === before.courses.archived + 1, "archived course counted");
    console.log(
      `[3] overview: ${after.teachers.active} teachers, ${after.courses.archived} archived, ${after.students.total} students, ${after.submissions.total} submissions`
    );
  } finally {
    await db.delete(auditLog).where(inArray(auditLog.targetId, targets.length ? targets : ["00000000-0000-0000-0000-000000000000"]));
    if (teacherId) {
      await db.delete(courses).where(eq(courses.ownerId, teacherId));
      await db.delete(ageCategories).where(eq(ageCategories.ownerId, teacherId));
      await db.delete(users).where(and(eq(users.id, teacherId), eq(users.isTeacher, true)));
    }
  }
  console.log("\nAdmin smoke: PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
