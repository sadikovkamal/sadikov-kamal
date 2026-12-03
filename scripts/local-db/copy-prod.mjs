// READ-ONLY on prod: copies prod rows into the local PGlite dev DB.
import { createRequire } from "module"; const postgres = createRequire(new URL("../../package.json", import.meta.url))("postgres");
if (!/^postgres:\/\/[^@]+@127\.0\.0\.1:543\d\//.test(process.env.DEV_URL ?? "")) throw new Error("DEV_URL must be a local 127.0.0.1:543x URL");
const prod = postgres(process.env.PROD_URL, { max: 1 });
const dev = postgres(process.env.DEV_URL, { max: 1 });
const tables = ["users","topics","methods","sources","age_categories","problems","images","problem_topics","problem_age_categories","problem_methods"];
await dev.unsafe("SET session_replication_role = replica");
for (const t of [...tables].reverse()) await dev.unsafe(`DELETE FROM "${t}"`);
for (const t of tables) {
  const rows = await prod.unsafe(`SELECT * FROM "${t}"`);
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    await dev`INSERT INTO ${dev(t)} ${dev(chunk)}`;
  }
  console.log(t, rows.length);
}
await dev.unsafe("SET session_replication_role = origin");
await prod.end(); await dev.end();
