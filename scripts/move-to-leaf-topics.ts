/**
 * One-off data fix: moves problem→topic links from parent topics to the
 * child (leaf) topic chosen per problem in scripts/data/leaf-topic-moves.json.
 *
 *   DATABASE_URL=... npx tsx scripts/move-to-leaf-topics.ts          # dry run
 *   DATABASE_URL=... npx tsx scripts/move-to-leaf-topics.ts --apply  # write
 *
 * The child is resolved as a child of the parent topic the problem is
 * actually linked to, so it works before and after per-owner topic codes.
 * Everything runs in one transaction; any unexpected row aborts it.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";

interface Move {
  code: string;
  parent: string;
  child: string;
}

const apply = process.argv.includes("--apply");
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");

const moves: Move[] = JSON.parse(
  readFileSync(join(__dirname, "data/leaf-topic-moves.json"), "utf8"),
);

const sql = postgres(url, { max: 1, onnotice: () => {} });

class DryRun extends Error {}

async function main() {
  try {
    await sql.begin(async (tx) => {
      let moved = 0;
      let merged = 0;
      let skipped = 0;
      for (const m of moves) {
        const [link] = await tx`
        select pt.problem_id, pt.topic_id as parent_id, c.id as child_id
        from problem_topics pt
        join problems p on p.id = pt.problem_id
        join topics t on t.id = pt.topic_id
        join topics c on c.parent_id = t.id and c.code = ${m.child}
        where p.code = ${m.code} and t.code = ${m.parent}`;
        if (!link) {
          // Already moved by an earlier run? Then it's linked to the child.
          const [done] = await tx`
          select 1 from problem_topics pt
          join problems p on p.id = pt.problem_id
          join topics c on c.id = pt.topic_id
          join topics t on t.id = c.parent_id
          where p.code = ${m.code} and c.code = ${m.child} and t.code = ${m.parent}`;
          if (!done)
            throw new Error(
              `${m.code}: no ${m.parent} link or ${m.child} is not its child`,
            );
          skipped++;
          continue;
        }

        const [hasChild] = await tx`
        select 1 from problem_topics
        where problem_id = ${link.problem_id} and topic_id = ${link.child_id}`;
        if (hasChild) {
          await tx`delete from problem_topics
          where problem_id = ${link.problem_id} and topic_id = ${link.parent_id}`;
          merged++;
        } else {
          await tx`update problem_topics set topic_id = ${link.child_id}
          where problem_id = ${link.problem_id} and topic_id = ${link.parent_id}`;
          moved++;
        }
      }

      const [left] = await tx`
      select count(*)::int as n from problem_topics pt
      where exists (select 1 from topics c where c.parent_id = pt.topic_id)`;
      console.log(
        `moved ${moved}, merged ${merged}, already done ${skipped}; parent-topic links left: ${left!.n}`,
      );
      if (!apply) throw new DryRun();
    });
    console.log("applied.");
  } catch (e) {
    if (!(e instanceof DryRun)) throw e;
    console.log("dry run — rolled back. Re-run with --apply to write.");
  } finally {
    await sql.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
