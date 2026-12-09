// Smoke for the v3 problem import (docs/format-spec.md): external_id
// upsert, level, taxonomy by code or slug, duplicate ids, search and the
// level filter. Images go through a stub uploader, so R2 is never touched.
// Cleans up what it creates.
//
// Run: NODE_OPTIONS="--conditions=react-server" npx tsx scripts/import-v3-smoke.ts

import "../src/db/load-env";

import JSZip from "jszip";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "../src/db";
import {
  ageCategories,
  problemSolutions,
  problemTopics,
  problems,
  sources,
  topics,
} from "../src/db/schema";
import { parseBundle } from "../src/lib/import/parse";
import { validateBundle } from "../src/lib/import/validate";
import { executeImport, type ImageUploader } from "../src/lib/import/execute";
import { bulkDeleteProblemsTx } from "../src/lib/problems/mutations";
import { listProblems } from "../src/lib/problems/queries";
import { parentIdSet } from "../src/lib/taxonomy/hierarchy";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

/** Never reaches R2: hands back a fake key per image. */
export const stubUpload: ImageUploader = async (bytes, prefix) => ({
  storageKey: `${prefix}/stub${Math.random().toString(36).slice(2, 10)}.png`,
  sizeBytes: bytes.byteLength,
  mimeType: "image/png",
});

async function zipOf(files: Record<string, string | Uint8Array>): Promise<Uint8Array> {
  const z = new JSZip();
  for (const [name, body] of Object.entries(files)) z.file(name, body);
  return new Uint8Array(await z.generateAsync({ type: "uint8array" }));
}

async function run(files: Record<string, string | Uint8Array>, owner: string) {
  const bundle = await parseBundle(await zipOf(files));
  const validation = await validateBundle(bundle, owner);
  return { bundle, validation };
}

async function main() {
  const OWNER = (await db.query.users.findFirst({
    where: (u, { eq }) => eq(u.email, "admin@example.com"),
  }))?.id;
  assert(OWNER, "seeded admin missing — run npm run db:seed");
  const tag = `V3SMOKE${Date.now()}`;

  // Leaf source + two leaf topics + an age category, with slugs.
  const allSources = await db
    .select({ id: sources.id, code: sources.code, parentId: sources.parentId })
    .from(sources)
    .where(eq(sources.ownerId, OWNER));
  const sp = parentIdSet(allSources);
  const src = allSources.find((s) => !sp.has(s.id));
  const allTopics = await db
    .select({ id: topics.id, code: topics.code, parentId: topics.parentId })
    .from(topics)
    .where(eq(topics.ownerId, OWNER));
  const tp = parentIdSet(allTopics);
  const [t1, t2] = allTopics.filter((t) => !tp.has(t.id));
  const [age] = await db
    .select({ id: ageCategories.id, code: ageCategories.code })
    .from(ageCategories)
    .where(eq(ageCategories.ownerId, OWNER))
    .limit(1);
  assert(src && t1 && t2 && age, "taxonomy empty — run npm run db:seed");
  const slug = (s: string) => `${s}-${tag}`.slice(0, 64);
  const srcSlug = slug("m3781");
  const topicSlug = slug("N1.5");
  const ageSlug = slug("olimp");
  await db.update(sources).set({ slug: srcSlug }).where(eq(sources.id, src.id));
  await db.update(topics).set({ slug: topicSlug }).where(eq(topics.id, t2.id));
  await db.update(ageCategories).set({ slug: ageSlug }).where(eq(ageCategories.id, age.id));

  const created: string[] = [];
  try {
    const ext = `${tag}-b1-01`;
    const fm = (extra: string, topicsList: string) =>
      `---\n${extra}source: ${srcSlug.toUpperCase()}\nage_categories: [${ageSlug}]\ntopics: [${topicsList}]\n---\n\n`;

    // [1] v2 file (no new fields) still imports exactly as before.
    {
      const { bundle, validation } = await run(
        { "problems.md": `---\nsource: ${src.code}\nage_categories: [${age.code}]\ntopics: [${t1.code}]\n---\n\n# Shart\n\n${tag} v2\n` },
        OWNER
      );
      assert(validation.errorCount === 0, JSON.stringify(validation.problems));
      assert(validation.problems[0]!.action === "create" && validation.problems[0]!.externalId === null, "v2 row");
      const res = await executeImport({ bundle, validation, uploadedBy: OWNER, upload: stubUpload });
      assert(res.createdCodes.length === 1 && res.rows[0]!.status === "created", JSON.stringify(res));
      created.push(res.createdCodes[0]!);
      console.log("[1] v2 bundle imports unchanged");
    }

    // [2] external_id + level + slugs (case-insensitive) → create.
    let code: string;
    {
      const { bundle, validation } = await run(
        {
          "problems.md": `${fm(`external_id: ${ext}\nlevel: 3\n`, `${t1.code}, ${topicSlug.toLowerCase()}`)}# Shart\n\n${tag} first $x^2$\n\n# Yechim\n\nOld solution\n`,
        },
        OWNER
      );
      assert(validation.errorCount === 0, JSON.stringify(validation.problems));
      const v = validation.problems[0]!;
      assert(v.action === "create" && v.externalId === ext, "expected create");
      assert(v.resolved!.sourceId === src.id && v.resolved!.topicIds.includes(t2.id), "slug resolution");
      const res = await executeImport({ bundle, validation, uploadedBy: OWNER, upload: stubUpload });
      code = res.createdCodes[0]!;
      created.push(code);
      const row = await db.query.problems.findFirst({ where: eq(problems.code, code) });
      assert(row && row.externalId === ext && row.level === 3, `stored ${JSON.stringify(row)}`);
      console.log(`[2] created ${code} with external_id, level 3, taxonomy by slug`);
    }

    // [3] same external_id again → update in place, P-code kept.
    {
      const { bundle, validation } = await run(
        {
          "problems.md": `${fm(`external_id: ${ext}\nlevel: 5\n`, t1.code)}# Shart\n\n${tag} second\n\n# Yechim\n\nNew 1\n\n# Yechim 2\n\nNew 2\n`,
        },
        OWNER
      );
      const v = validation.problems[0]!;
      assert(v.status === "ok" && v.action === "update" && v.existing?.code === code, JSON.stringify(v));
      const res = await executeImport({ bundle, validation, uploadedBy: OWNER, upload: stubUpload });
      assert(res.updatedCodes[0] === code && res.createdCodes.length === 0, JSON.stringify(res));
      assert(res.rows[0]!.status === "updated", "row status");
      const row = await db.query.problems.findFirst({ where: eq(problems.code, code) });
      assert(row && row.bodyMd.includes("second") && row.level === 5, "body/level not updated");
      const sols = await db
        .select({ bodyMd: problemSolutions.bodyMd })
        .from(problemSolutions)
        .where(eq(problemSolutions.problemId, row.id))
        .orderBy(asc(problemSolutions.position));
      assert(sols.map((s) => s.bodyMd).join("|") === "New 1|New 2", `solutions ${JSON.stringify(sols)}`);
      const links = await db.select().from(problemTopics).where(eq(problemTopics.problemId, row.id));
      assert(links.length === 1 && links[0]!.topicId === t1.id, "topics not replaced");
      const count = await db.select({ id: problems.id }).from(problems).where(eq(problems.externalId, ext));
      assert(count.length === 1, "duplicate row created");
      console.log(`[3] re-import updated ${code} in place (body, level, solutions, topics)`);
    }

    // [4] errors: duplicate external_id in one file, bad level, unknown slug.
    {
      const { validation } = await run(
        {
          "problems/a.md": `${fm(`external_id: ${tag}-dup\n`, t1.code)}# Shart\n\nA\n`,
          "problems/b.md": `${fm(`external_id: ${tag}-dup\n`, t1.code)}# Shart\n\nB\n`,
          "problems/c.md": `${fm("level: 7\n", t1.code)}# Shart\n\nC\n`,
          "problems/d.md": `${fm("", "no-such-slug")}# Shart\n\nD\n`,
          "problems/e.md": `${fm(`external_id: "${"x".repeat(65)}"\n`, t1.code)}# Shart\n\nE\n`,
        },
        OWNER
      );
      const errs = (i: number) => validation.problems[i]!.errors.join(" | ");
      assert(errs(0).includes("takrorlangan") && errs(1).includes("takrorlangan"), `${errs(0)} / ${errs(1)}`);
      assert(errs(2).includes("level"), errs(2));
      assert(errs(3).includes("Mavzu topilmadi: no-such-slug"), errs(3));
      assert(errs(4).includes("64"), errs(4));
      console.log("[4] duplicate external_id, bad level, unknown slug and long id reported");
    }

    // [5] list: search by external_id (exact and prefix) and level filter.
    {
      const sort = { field: "createdAt" as const, direction: "desc" as const };
      const exact = await listProblems(OWNER, { search: ext }, sort, 1, 25);
      assert(exact.rows.some((r) => r.code === code), "external_id search");
      const prefix = await listProblems(OWNER, { search: `${tag}-b1` }, sort, 1, 25);
      assert(prefix.rows.some((r) => r.code === code), "external_id prefix search");
      const lvl = await listProblems(OWNER, { levels: [5] }, sort, 1, 200);
      assert(lvl.rows.some((r) => r.code === code), "level filter misses");
      const lvl0 = await listProblems(OWNER, { levels: [0], search: ext }, sort, 1, 25);
      assert(lvl0.total === 0, "level filter leaks");
      console.log("[5] search by external_id and level filter work");
    }

    // [6] another teacher's external_id is not this owner's update target.
    {
      const other = await db.query.users.findFirst({
        where: (u, { ne }) => ne(u.id, OWNER),
      });
      if (other) {
        const foreign = await validateBundle(
          await parseBundle(await zipOf({ "problems.md": `${fm(`external_id: ${ext}\n`, t1.code)}# Shart\n\nX\n` })),
          other.id
        );
        assert(foreign.problems[0]!.action === "create", "foreign external_id matched");
        console.log("[6] external_id is scoped to its owner");
      } else {
        console.log("[6] skipped (single user)");
      }
    }
  } finally {
    const rows = await db
      .select({ id: problems.id })
      .from(problems)
      .where(and(eq(problems.createdBy, OWNER), inArray(problems.code, created)));
    if (rows.length) await bulkDeleteProblemsTx(rows.map((r) => r.id), OWNER);
    await db.update(sources).set({ slug: null }).where(eq(sources.id, src.id));
    await db.update(topics).set({ slug: null }).where(eq(topics.id, t2.id));
    await db.update(ageCategories).set({ slug: null }).where(eq(ageCategories.id, age.id));
  }

  console.log("\nImport v3 smoke: PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error("Import v3 smoke FAILED:", e);
  process.exit(1);
});
