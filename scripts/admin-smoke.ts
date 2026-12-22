// Admin smoke: one admin only (unique index), audit events for the
// account, promo codes and course status, the audit viewer query, and
// settings / profile / password changes. Restores what it changes.
//
// Run: NODE_OPTIONS="--conditions=react-server" npx tsx scripts/admin-smoke.ts

import "../src/db/load-env";

import bcrypt from "bcryptjs";
import { and, eq, gte, inArray } from "drizzle-orm";
import { db } from "../src/db";
import { appSettings, auditLog, courses, promoCodes, users } from "../src/db/schema";
import { AccountError, changePassword, updateProfile } from "../src/lib/auth/account";
import { createSession, validateSessionToken } from "../src/lib/auth/sessions";
import { createCourse, updateCourse } from "../src/lib/courses/mutations";
import { listAudit } from "../src/lib/admin/overview";
import { createPromo, listPromos, setPromoDisabled } from "../src/lib/sales/promo";
import { SaleError } from "../src/lib/sales/shop";
import { getSettings, saveSettings } from "../src/lib/settings";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

async function refused(p: Promise<unknown>, cls: new (...a: never[]) => Error): Promise<boolean> {
  return p.then(
    () => false,
    (e) => e instanceof cls
  );
}

async function main() {
  const [admin] = await db.select().from(users).where(eq(users.isAdmin, true));
  assert(admin, "seeded admin missing — run npm run db:seed");
  const settingsBefore = await db.select().from(appSettings);
  const tag = Date.now();
  const targets: string[] = [];
  const courseIds: string[] = [];
  const extraUsers: string[] = [];
  const started = new Date();
  try {
    // ---- one admin ------------------------------------------------------
    const other = { email: `admin.smoke.${tag}@local.test`, passwordHash: "!", fullName: "Other", telegramId: 7_400_000_000_000 + (tag % 1e9) };
    assert(await refused(db.insert(users).values({ ...other, isAdmin: true }), Error), "a second admin is refused by the database");
    const [plain] = await db.insert(users).values(other).returning();
    extraUsers.push(plain!.id);
    assert(await refused(db.update(users).set({ isAdmin: true }).where(eq(users.id, plain!.id)), Error), "nobody can be promoted");
    console.log("[1] exactly one admin");

    // ---- profile + password ----------------------------------------------
    await updateProfile(admin.id, { fullName: "Yangi ism", email: admin.email, telegramId: other.telegramId });
    const [now] = await db.select().from(users).where(eq(users.id, admin.id));
    assert(now!.fullName === "Yangi ism" && now!.telegramId === other.telegramId, "profile saved, Telegram ID taken over");
    assert(await refused(updateProfile(admin.id, { fullName: "x", email: other.email, telegramId: null }), AccountError), "taken email refused");
    const pass = `smoke-pass-${tag}`;
    await db.update(users).set({ passwordHash: await bcrypt.hash(pass, 4) }).where(eq(users.id, admin.id));
    const { token } = await createSession(admin.id);
    assert(await refused(changePassword(admin.id, "wrong", "long-enough-password"), AccountError), "wrong current password");
    assert(await refused(changePassword(admin.id, pass, "short"), AccountError), "short password");
    assert((await validateSessionToken(token)) !== null, "refusals keep the session");
    await changePassword(admin.id, pass, "long-enough-password");
    assert((await validateSessionToken(token)) === null, "every session closed");
    console.log("[2] profile, password, sessions");

    // ---- settings -----------------------------------------------------------
    await saveSettings({ payment_instructions: " Karta 8600 ", support_contact: "@help" });
    const set = await getSettings();
    assert(set.payment_instructions === "Karta 8600" && set.support_contact === "@help", JSON.stringify(set));
    console.log("[3] settings");

    // ---- promo codes + course status, audited -----------------------------
    const courseId = await createCourse(admin.id, `Smoke kurs ${tag}`);
    courseIds.push(courseId);
    targets.push(courseId);
    await updateCourse(admin.id, courseId, { status: "published" });
    await updateCourse(admin.id, courseId, { title: "renamed" }); // no status change → no event
    await updateCourse(admin.id, courseId, { status: "archived" });
    const base = { courseId, percentOff: 100, maxUses: 1, expiresAt: null, note: "" };
    const code = await createPromo(admin.id, { ...base, code: ` sm${tag} ` });
    assert(code === `SM${tag}`, `normalized (${code})`);
    assert(await refused(createPromo(admin.id, { ...base, code }), SaleError), "duplicate code");
    assert(await refused(createPromo(admin.id, { ...base, code: "a b!" }), SaleError), "bad code");
    assert(/^[A-Z2-9]{8}$/.test(await createPromo(admin.id, { ...base, code: "" })), "generated code");
    const promo = (await listPromos()).find((p) => p.code === code)!;
    targets.push(promo.id);
    await setPromoDisabled(admin.id, promo.id, true);
    await setPromoDisabled(admin.id, promo.id, false);

    const events = await db
      .select({ action: auditLog.action, actorId: auditLog.actorId, details: auditLog.details })
      .from(auditLog)
      .where(inArray(auditLog.targetId, targets))
      .orderBy(auditLog.createdAt);
    const actions = events.map((e) => e.action).join();
    assert(actions === "course.status,course.archive,promo.create,promo.disable,promo.enable", `actions ${actions}`);
    assert(events.every((e) => e.actorId === admin.id), "admin is the actor");
    const viewed = await listAudit({ action: "course.archive", limit: 5 });
    assert(viewed[0]?.targetId === courseId && viewed[0].actorName === "Yangi ism", "viewer filter + actor name");
    const page2 = await listAudit({ before: viewed[0]!.createdAt, limit: 200 });
    assert(!page2.some((r) => r.id === viewed[0]!.id), "keyset paging excludes the cursor row");
    console.log(`[4] audited: ${actions}; viewer filters and pages`);
  } finally {
    if (courseIds.length) {
      await db.delete(promoCodes).where(inArray(promoCodes.courseId, courseIds));
      await db.delete(courses).where(inArray(courses.id, courseIds));
    }
    await db
      .update(users)
      .set({ fullName: admin.fullName, email: admin.email, passwordHash: admin.passwordHash, telegramId: admin.telegramId })
      .where(eq(users.id, admin.id));
    if (extraUsers.length) await db.delete(users).where(inArray(users.id, extraUsers));
    await db.delete(appSettings);
    if (settingsBefore.length) await db.insert(appSettings).values(settingsBefore);
    await db.delete(auditLog).where(and(eq(auditLog.actorId, admin.id), gte(auditLog.createdAt, started)));
  }
  console.log("\nAdmin smoke: PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
