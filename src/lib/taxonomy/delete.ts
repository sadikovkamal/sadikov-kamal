import "server-only";

import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { audit } from "@/lib/audit";
import { lockOwnerCodes, TaxonomyRuleError } from "./mutations";

/**
 * Deleting taxonomy nodes (topics, sources, age categories) — one node,
 * a whole branch, a selection or everything — in ONE transaction.
 *
 * Modes:
 *  - "lift"   the given nodes only; each child moves up to the nearest
 *             ancestor that survives (a root when none does). Default.
 *  - "branch" the given nodes and everything under them.
 *  - "all"    every node of the owner in this taxonomy (ids ignored).
 *
 * A selection may hold a parent and its child: ids are a set, the branch
 * CTE is a UNION (no duplicates), so nothing is deleted twice.
 *
 * Problems and tests are never deleted: their links to the deleted nodes
 * are removed (junction rows deleted; `source_id` set to NULL), so a
 * problem may end up without a topic / source / age category.
 *
 * Rows are hard-deleted, so a deleted node's slug is free at once (the
 * slug unique index is per live row) and an XLSX import can reuse it.
 *
 * Scale: the node set comes from one query (recursive CTE for branches),
 * every later step is one statement over that id list — a 500+ node tree
 * is a handful of statements, never one query per node.
 */

export type TaxonomyKind = "topics" | "sources" | "age_categories";
export type DeleteMode = "lift" | "branch" | "all";

export const TAXONOMY_KINDS: readonly TaxonomyKind[] = ["topics", "sources", "age_categories"];

/** The word an admin types to confirm "Hammasini o'chirish" — the page's name. */
export const DELETE_ALL_WORD: Record<TaxonomyKind, string> = {
  topics: "mavzular",
  sources: "manbalar",
  age_categories: "yosh toifalari",
};

/** Largest selection one request accepts. */
export const MAX_DELETE_IDS = 10_000;

interface KindSql {
  table: "topics" | "sources" | "age_categories";
  nested: boolean;
  /** Distinct problems linked to the id list. */
  problems: (ids: SQL) => SQL;
  tests: (ids: SQL) => SQL;
  /** Remove those links (the problems / tests stay). */
  detach: (ids: SQL) => SQL[];
}

const KINDS: Record<TaxonomyKind, KindSql> = {
  topics: {
    table: "topics",
    nested: true,
    problems: (ids) => sql`SELECT count(DISTINCT problem_id)::int AS n FROM problem_topics WHERE topic_id IN ${ids}`,
    tests: (ids) => sql`SELECT count(DISTINCT question_id)::int AS n FROM test_question_topics WHERE topic_id IN ${ids}`,
    detach: (ids) => [
      sql`DELETE FROM problem_topics WHERE topic_id IN ${ids}`,
      sql`DELETE FROM test_question_topics WHERE topic_id IN ${ids}`,
    ],
  },
  sources: {
    table: "sources",
    nested: true,
    problems: (ids) => sql`SELECT count(*)::int AS n FROM problems WHERE source_id IN ${ids}`,
    tests: (ids) => sql`SELECT count(*)::int AS n FROM test_questions WHERE source_id IN ${ids}`,
    detach: (ids) => [
      sql`UPDATE problems SET source_id = NULL WHERE source_id IN ${ids}`,
      sql`UPDATE test_questions SET source_id = NULL WHERE source_id IN ${ids}`,
    ],
  },
  age_categories: {
    table: "age_categories",
    nested: false,
    problems: (ids) =>
      sql`SELECT count(DISTINCT problem_id)::int AS n FROM problem_age_categories WHERE age_category_id IN ${ids}`,
    tests: (ids) =>
      sql`SELECT count(DISTINCT question_id)::int AS n FROM test_question_age_categories WHERE age_category_id IN ${ids}`,
    detach: (ids) => [
      sql`DELETE FROM problem_age_categories WHERE age_category_id IN ${ids}`,
      sql`DELETE FROM test_question_age_categories WHERE age_category_id IN ${ids}`,
    ],
  },
};

export interface DeletePlan {
  /** Nodes that go (selected + their branches when mode = "branch"). */
  nodes: number;
  /** Of those, nodes that weren't selected themselves (inner nodes of a branch). */
  descendants: number;
  /** Children that move up a level (mode "lift"). */
  lifted: number;
  /** Problems / tests that lose a link to a deleted node (they are kept). */
  problems: number;
  tests: number;
}

type Tx = Pick<typeof db, "execute">;

/** `($1, $2, …)` for IN — callers never pass an empty list. */
function idList(ids: string[]): SQL {
  return sql`(${sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `
  )})`;
}

async function rows<T>(tx: Tx, q: SQL): Promise<T[]> {
  return (await tx.execute(q)) as unknown as T[];
}

async function count(tx: Tx, q: SQL): Promise<number> {
  return (await rows<{ n: number }>(tx, q))[0]?.n ?? 0;
}

/** The ids `mode` deletes: owner-scoped, unique; foreign ids drop out. */
async function targetIds(tx: Tx, kind: TaxonomyKind, ownerId: string, mode: DeleteMode, ids: string[]): Promise<string[]> {
  const t = sql.identifier(KINDS[kind].table);
  if (mode === "all") {
    return (await rows<{ id: string }>(tx, sql`SELECT id FROM ${t} WHERE owner_id = ${ownerId}`)).map((r) => r.id);
  }
  const unique = [...new Set(ids)];
  if (unique.length === 0) return [];
  if (mode === "branch" && KINDS[kind].nested) {
    // UNION (not ALL): a node reached twice — or a cycle in bad data — is
    // kept once and the recursion stops.
    return (
      await rows<{ id: string }>(
        tx,
        sql`WITH RECURSIVE sub(id) AS (
              SELECT id FROM ${t} WHERE owner_id = ${ownerId} AND id IN ${idList(unique)}
              UNION
              SELECT c.id FROM ${t} c JOIN sub ON c.parent_id = sub.id WHERE c.owner_id = ${ownerId}
            )
            SELECT id FROM sub`
      )
    ).map((r) => r.id);
  }
  return (
    await rows<{ id: string }>(tx, sql`SELECT id FROM ${t} WHERE owner_id = ${ownerId} AND id IN ${idList(unique)}`)
  ).map((r) => r.id);
}

async function plan(
  tx: Tx,
  kind: TaxonomyKind,
  ownerId: string,
  mode: DeleteMode,
  ids: string[]
): Promise<{ targets: string[]; plan: DeletePlan }> {
  const k = KINDS[kind];
  const targets = await targetIds(tx, kind, ownerId, mode, ids);
  if (targets.length === 0) {
    return { targets, plan: { nodes: 0, descendants: 0, lifted: 0, problems: 0, tests: 0 } };
  }
  const list = idList(targets);
  const selected = new Set(ids);
  const t = sql.identifier(k.table);
  // Sequential: inside a transaction all statements share one connection.
  const problems = await count(tx, k.problems(list));
  const tests = await count(tx, k.tests(list));
  const lifted =
    mode === "lift" && k.nested
      ? await count(tx, sql`SELECT count(*)::int AS n FROM ${t} WHERE parent_id IN ${list} AND id NOT IN ${list}`)
      : 0;
  return {
    targets,
    plan: {
      nodes: targets.length,
      descendants: mode === "all" ? 0 : targets.filter((id) => !selected.has(id)).length,
      lifted,
      problems,
      tests,
    },
  };
}

function checkIds(ids: string[]): void {
  if (ids.length > MAX_DELETE_IDS) throw new TaxonomyRuleError(`Bir martada ko'pi bilan ${MAX_DELETE_IDS} ta tugun`);
}

/** What deleting would do, without writing. */
export async function previewTaxonomyDelete(params: {
  kind: TaxonomyKind;
  ownerId: string;
  mode: DeleteMode;
  ids: string[];
}): Promise<DeletePlan> {
  checkIds(params.ids);
  return (await plan(db, params.kind, params.ownerId, params.mode, params.ids)).plan;
}

/**
 * Delete, all or nothing. `actorId` goes to the audit row written in the
 * same transaction. Throws TaxonomyRuleError when nothing matches.
 */
export async function deleteTaxonomyNodes(params: {
  kind: TaxonomyKind;
  ownerId: string;
  actorId: string;
  mode: DeleteMode;
  ids: string[];
}): Promise<DeletePlan> {
  const { kind, ownerId, actorId, mode, ids } = params;
  checkIds(ids);
  const k = KINDS[kind];
  const t = sql.identifier(k.table);

  return db.transaction(async (tx) => {
    // Same lock as creating a node: no new child can appear under a
    // node while it is being deleted.
    await lockOwnerCodes(tx, k.table, ownerId);
    const { targets, plan: result } = await plan(tx, kind, ownerId, mode, ids);
    if (targets.length === 0) {
      if (mode === "all") return result;
      throw new TaxonomyRuleError("O'chiriladigan tugun topilmadi (allaqachon o'chirilgan bo'lishi mumkin)");
    }
    const list = idList(targets);

    for (const q of k.detach(list)) await tx.execute(q);

    if (mode === "lift" && k.nested && result.lifted > 0) {
      // Each surviving child of a deleted node climbs to the nearest
      // ancestor that survives (NULL = root). One statement for the whole
      // selection; `depth` caps the climb if the data held a cycle.
      await tx.execute(sql`
        WITH RECURSIVE del(id) AS (SELECT id FROM ${t} WHERE id IN ${list}),
        up(child, anc, depth) AS (
          SELECT c.id, p.parent_id, 1
            FROM ${t} c JOIN ${t} p ON p.id = c.parent_id
           WHERE c.parent_id IN (SELECT id FROM del) AND c.id NOT IN (SELECT id FROM del)
          UNION ALL
          SELECT up.child, p.parent_id, up.depth + 1
            FROM up JOIN ${t} p ON p.id = up.anc
           WHERE up.anc IN (SELECT id FROM del) AND up.depth < 1000
        )
        UPDATE ${t} AS n SET parent_id = up.anc
          FROM up
         WHERE n.id = up.child AND (up.anc IS NULL OR up.anc NOT IN (SELECT id FROM del))`);
    }

    await tx.execute(sql`DELETE FROM ${t} WHERE owner_id = ${ownerId} AND id IN ${list}`);

    await audit(tx, {
      actorId,
      action: "taxonomy.delete",
      targetType: "user",
      targetId: ownerId,
      details: { kind, mode, selected: mode === "all" ? null : new Set(ids).size, ...result },
    });
    return result;
  });
}

/**
 * Who may use these deletes: an admin, on their own bank, not while
 * viewing another teacher. Returns the refusal message, or null. Pure
 * so the smoke can check it; the server actions call it on every request.
 */
export function deleteGateError(
  user: { isAdmin: boolean; isTeacher: boolean } | null,
  viewingOther: boolean
): string | null {
  if (!user) return "Avval tizimga kiring";
  if (!user.isAdmin) return "Bu amal faqat admin uchun";
  if (viewingOther) return "Ko'rish rejimida o'zgartirib bo'lmaydi";
  if (!user.isTeacher) return "Taksonomiya faqat o'qituvchi bankida bor";
  return null;
}
