// LOCAL ONLY: sets known passwords for testing on the PGlite copy.
import postgres from "postgres";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import fs from "node:fs";
const url = "postgres://postgres:postgres@127.0.0.1:5434/postgres";
const sql = postgres(url, { max: 1 });
const pw = () => crypto.randomBytes(12).toString("base64url");
const lines = [`# LOCAL PGlite test accounts (${new Date().toISOString()}) — never use on prod`];
try {
  const kamal = pw();
  await sql`update users set password_hash = ${await bcrypt.hash(kamal, 12)} where email = 'sadikov.kamal99@gmail.com'`;
  lines.push(`sadikov.kamal99@gmail.com (admin+teacher, local copy) : ${kamal}`);
  for (const [email, name, admin, teacher, disabled] of [
    ["teacher-only@local.test", "Local Teacher", false, true, false],
    ["admin-only@local.test", "Local Admin", true, false, false],
    ["disabled@local.test", "Local Disabled", false, true, true],
  ]) {
    const p = pw();
    const h = await bcrypt.hash(p, 12);
    await sql`insert into users (email, password_hash, full_name, is_admin, is_teacher, disabled_at)
      values (${email}, ${h}, ${name}, ${admin}, ${teacher}, ${disabled ? new Date() : null})
      on conflict (email) do update set password_hash = excluded.password_hash, is_admin = excluded.is_admin,
        is_teacher = excluded.is_teacher, disabled_at = excluded.disabled_at`;
    lines.push(`${email} (${name}) : ${p}`);
  }
  fs.writeFileSync(".pglite-test-accounts.txt", lines.join("\n") + "\n");
  console.log("accounts written to .pglite-test-accounts.txt");
} finally { await sql.end(); }
