// MUST be the first import: populates process.env before `./index` evaluates.
import "./load-env";

import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { db } from "./index";
import { users, topics, sources, ageCategories } from "./schema";
import { defaultAgeCategories } from "../lib/taxonomy/age-category-codes";

async function seed() {
  console.log("Seeding database...");

  // 1. First admin user — admin AND teacher, so the seeded taxonomy
  // below belongs to it.
  const adminEmail = (
    process.env.SEED_ADMIN_EMAIL ?? "admin@example.com"
  ).toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
  const adminName = process.env.SEED_ADMIN_NAME ?? "Admin";

  const passwordHash = await bcrypt.hash(adminPassword, 12);

  await db
    .insert(users)
    .values({
      email: adminEmail,
      passwordHash,
      fullName: adminName,
      isAdmin: true,
      isTeacher: true,
    })
    .onConflictDoNothing({ target: users.email });

  const admin = await db.query.users.findFirst({
    where: eq(users.email, adminEmail),
  });
  if (!admin) throw new Error(`seed admin ${adminEmail} missing`);
  const ownerId = admin.id;

  console.log(`Admin user: ${adminEmail} / ${adminPassword}`);

  // 2. Default top-level topics. Codes are per owner and assigned in
  // order so the seed is reproducible: the first topic gets T000001,
  // the second T000002, and so on. Re-runs append after the owner's
  // current max and conflict-do-nothing keeps them idempotent.
  const existing = await db
    .select({ code: topics.code })
    .from(topics)
    .where(eq(topics.ownerId, ownerId));
  let nextSeq = existing.reduce((max, r) => {
    const n = Number.parseInt(r.code.replace(/^T/, ""), 10);
    return Number.isFinite(n) && n > max ? n : max;
  }, 0);
  if (existing.length === 0) {
    const topicData = [
      "Algebra",
      "Geometriya",
      "Sonlar nazariyasi",
      "Kombinatorika",
      "Tengsizliklar",
      "Funksional tenglamalar",
    ].map((name) => ({
      ownerId,
      name,
      code: `T${String(++nextSeq).padStart(6, "0")}`,
    }));
    await db
      .insert(topics)
      .values(topicData)
      .onConflictDoNothing({ target: [topics.ownerId, topics.code] });
  }

  // 3. Default sources — nested taxonomy.
  //
  //   Olimpiadalar
  //     ├─ IMO
  //     ├─ IMO Shortlist
  //     ├─ Respublika olimpiadasi
  //     └─ Hudud olimpiadasi
  //   Kitoblar
  //   Kurslar
  //   Boshqa
  //
  // Roots are inserted first so their generated UUIDs are available for
  // the children's `parent_id`. Skipped wholesale if the owner already
  // has any source (idempotent on re-runs after manual DB ops).
  const existingSources = await db
    .select({ id: sources.id })
    .from(sources)
    .where(eq(sources.ownerId, ownerId))
    .limit(1);
  if (existingSources.length === 0) {
    const rootData = [
      { ownerId, code: "S000001", name: "Olimpiadalar" },
      { ownerId, code: "S000002", name: "Kitoblar" },
      { ownerId, code: "S000003", name: "Kurslar" },
      { ownerId, code: "S000004", name: "Boshqa" },
    ];
    const inserted = await db
      .insert(sources)
      .values(rootData)
      .returning({ id: sources.id, name: sources.name });
    const idByName = new Map(inserted.map((r) => [r.name, r.id]));

    const olimpiadalarId = idByName.get("Olimpiadalar")!;
    await db.insert(sources).values([
      { ownerId, code: "S000005", name: "IMO", parentId: olimpiadalarId },
      { ownerId, code: "S000006", name: "IMO Shortlist", parentId: olimpiadalarId },
      {
        ownerId,
        code: "S000007",
        name: "Respublika olimpiadasi",
        parentId: olimpiadalarId,
      },
      {
        ownerId,
        code: "S000008",
        name: "Hudud olimpiadasi",
        parentId: olimpiadalarId,
      },
    ]);
  }

  // 4. Age categories — the standard ladder, idempotent on (owner, code).
  await db
    .insert(ageCategories)
    .values(defaultAgeCategories(ownerId))
    .onConflictDoNothing({
      target: [ageCategories.ownerId, ageCategories.code],
    });

  console.log("Seed complete.");
  process.exit(0);
}

seed().catch((e) => {
  console.error("Seed failed:", e);
  process.exit(1);
});
