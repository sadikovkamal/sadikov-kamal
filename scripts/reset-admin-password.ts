/**
 * Set a new password for the platform's admin (there is no email recovery).
 * Also closes every open session.
 *
 *   DATABASE_URL='postgres://...' NEW_PASSWORD='...' \
 *     npx tsx scripts/reset-admin-password.ts
 */

import "../src/db/load-env";

import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { db } from "../src/db";
import { auditLog, sessions, users } from "../src/db/schema";

async function main() {
  const password = process.env.NEW_PASSWORD ?? "";
  if (password.length < 12 || new TextEncoder().encode(password).length > 72) {
    throw new Error("NEW_PASSWORD must be 12 to 72 bytes long.");
  }
  const [admin] = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(eq(users.isAdmin, true));
  if (!admin) throw new Error("No admin in this database: run npm run db:seed:prod.");
  const passwordHash = await bcrypt.hash(password, 12);
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ passwordHash, disabledAt: null, updatedAt: new Date() })
      .where(eq(users.id, admin.id));
    await tx.delete(sessions).where(eq(sessions.userId, admin.id));
    await tx
      .insert(auditLog)
      .values({ actorId: admin.id, action: "account.password", targetType: "user", targetId: admin.id });
  });
  console.log(`Password changed. Log in as ${admin.email}.`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
