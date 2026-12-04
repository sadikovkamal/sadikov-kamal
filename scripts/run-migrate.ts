/**
 * Deploy-time migration runner (`npm run deploy`, after a successful
 * build and before the new Worker goes live). If migrations fail, the
 * deploy stops and the previous Worker keeps serving.
 *
 * Same migrations folder as `npm run db:migrate` — single source of truth.
 */

import "../src/db/load-env";

import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("[migrate] DATABASE_URL is required to deploy.");
  process.exit(1);
}

async function run() {
  // One connection: Drizzle's migrator assumes a single session.
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  console.log("[migrate] applying migrations...");
  await migrate(drizzle(sql), { migrationsFolder: "./src/db/migrations" });
  console.log("[migrate] done.");
  await sql.end();
}

run().catch((err) => {
  console.error("[migrate] FAILED:", err);
  process.exit(1);
});
