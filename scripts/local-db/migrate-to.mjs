// Applies the migrations in argv[2] to DEV_URL (local PGlite only).
import { createRequire } from "module";
const req = createRequire(new URL("../../package.json", import.meta.url));
const postgres = req("postgres");
const { drizzle } = req("drizzle-orm/postgres-js");
const { migrate } = req("drizzle-orm/postgres-js/migrator");
if (!/127\.0\.0\.1:543\d/.test(process.env.DEV_URL)) throw new Error("DEV_URL must be local");
const sql = postgres(process.env.DEV_URL, { max: 1, onnotice: () => {} });
await migrate(drizzle(sql), { migrationsFolder: process.argv[2] });
console.log("migrated", process.argv[2]);
await sql.end();
