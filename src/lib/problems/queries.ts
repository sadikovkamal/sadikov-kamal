import "server-only";

import katex from "katex";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  inArray,
  notExists,
  sql,
  type SQL,
} from "drizzle-orm";
import { db } from "@/db";
import {
  problems,
  problemTopics,
  problemAgeCategories,
  problemMethods,
  images,
  topics,
  ageCategories,
  methods,
  sources,
  problemSolutions,
  solutionImages,
} from "@/db/schema";
import { withDescendants } from "@/lib/taxonomy/hierarchy";
import { courseUsage } from "@/lib/courses/usage";
import { getPublicUrl, getR2PublicUrlOrEmpty } from "@/lib/storage/r2";
import { resolveImageRefs } from "@/lib/storage/image-ref";
import type { PrintProblem } from "@/lib/print/types";

/**
 * Hydrate a single problem with its junction rows + source + images.
 * Shared between the two entry points below — feed it the raw row and
 * it returns the same shape regardless of how the row was looked up.
 */
async function hydrateProblem(problem: typeof problems.$inferSelect) {
  const id = problem.id;
  const [topicRows, ageCategoryRows, methodRows, source, imageRows] =
    await Promise.all([
      db
        .select({ id: topics.id, code: topics.code, name: topics.name })
        .from(problemTopics)
        .innerJoin(topics, eq(topics.id, problemTopics.topicId))
        .where(eq(problemTopics.problemId, id)),
      db
        .select({
          id: ageCategories.id,
          code: ageCategories.code,
          name: ageCategories.name,
        })
        .from(problemAgeCategories)
        .innerJoin(
          ageCategories,
          eq(ageCategories.id, problemAgeCategories.ageCategoryId)
        )
        .where(eq(problemAgeCategories.problemId, id))
        .orderBy(ageCategories.code),
      db
        .select({ id: methods.id, code: methods.code, name: methods.name })
        .from(problemMethods)
        .innerJoin(methods, eq(methods.id, problemMethods.methodId))
        .where(eq(problemMethods.problemId, id))
        .orderBy(methods.code),
      problem.sourceId
        ? db.query.sources.findFirst({ where: eq(sources.id, problem.sourceId) })
        : Promise.resolve(undefined),
      db.query.images.findMany({ where: eq(images.problemId, id) }),
    ]);

  return {
    ...problem,
    topics: topicRows,
    ageCategories: ageCategoryRows,
    methods: methodRows,
    source,
    images: imageRows,
  };
}

/**
 * Fetch a single problem by its UUID with all associations expanded.
 * Returns null if no row exists or it isn't `ownerId`'s. Used by any
 * code path that already has the internal id.
 */
export async function getProblemById(ownerId: string, id: string) {
  const problem = await db.query.problems.findFirst({
    where: and(eq(problems.id, id), eq(problems.createdBy, ownerId)),
  });
  if (!problem) return null;
  return hydrateProblem(problem);
}

/**
 * Fetch a single problem by its human-facing `P#######` code. The
 * detail / edit URLs use codes (see /admin/problems/<code>), so this
 * is the resolver the page-level entry points reach for. Returns null
 * if the code doesn't match any of `ownerId`'s problems — callers turn
 * that into a 404, so another teacher's code looks like a missing one.
 */
export async function getProblemByCode(ownerId: string, code: string) {
  const problem = await db.query.problems.findFirst({
    where: and(eq(problems.code, code), eq(problems.createdBy, ownerId)),
  });
  if (!problem) return null;
  return hydrateProblem(problem);
}

// --- Print feature query ----------------------------------------------------

/**
 * Batch-load the full data the print feature needs for a list of problem
 * UUIDs: full `bodyMd` (no truncation), every image with both `storageKey`
 * (server-side R2 fetch) and `url` (browser-side preview), source as a
 * `{ code, name } | null`, plus the three taxonomy junctions.
 *
 * The result is **reordered to match the input `ids`** so the dialog's
 * selection order is honoured deterministically. IDs that don't resolve
 * to a row (deleted, never existed, etc.) are silently dropped — the
 * caller compares `result.length` to `ids.length` and reconciles the
 * client's `selected` Set accordingly.
 *
 * Uses the same batched hydration pattern as `listProblems`: one
 * `inArray` over the requested IDs for problems + a parallel four-way
 * `Promise.all` for sources + images + topics + age categories +
 * methods. No N+1 — total query count is O(1) regardless of `ids.length`.
 */
export async function getProblemsForPrint(
  ownerId: string,
  ids: string[],
): Promise<PrintProblem[]> {
  if (ids.length === 0) return [];

  // Fetch the problems themselves (id + code + bodyMd + sourceId) in one
  // shot. We join sources here as a left-join so a problem with a stale
  // sourceId still surfaces (matches `listProblems` resilience).
  const rows = await db
    .select({
      id: problems.id,
      code: problems.code,
      bodyMd: problems.bodyMd,
      sourceCode: sources.code,
      sourceName: sources.name,
    })
    .from(problems)
    .leftJoin(sources, eq(sources.id, problems.sourceId))
    // Other teachers' ids are dropped like deleted ones.
    .where(and(inArray(problems.id, ids), eq(problems.createdBy, ownerId)));

  if (rows.length === 0) return [];

  const foundIds = rows.map((r) => r.id);

  // Hydrate junctions + images in parallel, all bounded by `inArray` so
  // the query count stays at 4 no matter how big the input.
  const [imageRows, topicRows, ageCategoryRows, methodRows, solutionRows, solutionImageRows] =
    await Promise.all([
      db
        .select({
          problemId: images.problemId,
          storageKey: images.storageKey,
          altText: images.altText,
        })
        .from(images)
        .where(inArray(images.problemId, foundIds))
        .orderBy(images.createdAt),
      db
        .select({
          problemId: problemTopics.problemId,
          code: topics.code,
          name: topics.name,
        })
        .from(problemTopics)
        .innerJoin(topics, eq(topics.id, problemTopics.topicId))
        .where(inArray(problemTopics.problemId, foundIds)),
      db
        .select({
          problemId: problemAgeCategories.problemId,
          code: ageCategories.code,
          name: ageCategories.name,
        })
        .from(problemAgeCategories)
        .innerJoin(
          ageCategories,
          eq(ageCategories.id, problemAgeCategories.ageCategoryId),
        )
        .where(inArray(problemAgeCategories.problemId, foundIds)),
      db
        .select({
          problemId: problemMethods.problemId,
          code: methods.code,
          name: methods.name,
        })
        .from(problemMethods)
        .innerJoin(methods, eq(methods.id, problemMethods.methodId))
        .where(inArray(problemMethods.problemId, foundIds)),
      db
        .select({
          id: problemSolutions.id,
          problemId: problemSolutions.problemId,
          bodyMd: problemSolutions.bodyMd,
        })
        .from(problemSolutions)
        .where(inArray(problemSolutions.problemId, foundIds))
        .orderBy(asc(problemSolutions.position), asc(problemSolutions.createdAt)),
      db
        .select({
          solutionId: solutionImages.solutionId,
          storageKey: solutionImages.storageKey,
          altText: solutionImages.altText,
        })
        .from(solutionImages)
        .innerJoin(
          problemSolutions,
          eq(problemSolutions.id, solutionImages.solutionId),
        )
        .where(inArray(problemSolutions.problemId, foundIds)),
    ]);

  // Bucket each junction by problemId for O(1) hydration below.
  const imagesByProblem = new Map<
    string,
    PrintProblem["images"]
  >();
  for (const r of imageRows) {
    const arr = imagesByProblem.get(r.problemId) ?? [];
    arr.push({
      storageKey: r.storageKey,
      url: getPublicUrl(r.storageKey),
      altText: r.altText,
    });
    imagesByProblem.set(r.problemId, arr);
  }

  const topicsByProblem = new Map<string, PrintProblem["topics"]>();
  for (const r of topicRows) {
    const arr = topicsByProblem.get(r.problemId) ?? [];
    arr.push({ code: r.code, name: r.name });
    topicsByProblem.set(r.problemId, arr);
  }

  const ageCategoriesByProblem = new Map<
    string,
    PrintProblem["ageCategories"]
  >();
  for (const r of ageCategoryRows) {
    const arr = ageCategoriesByProblem.get(r.problemId) ?? [];
    arr.push({ code: r.code, name: r.name });
    ageCategoriesByProblem.set(r.problemId, arr);
  }

  const methodsByProblem = new Map<string, PrintProblem["methods"]>();
  for (const r of methodRows) {
    const arr = methodsByProblem.get(r.problemId) ?? [];
    arr.push({ code: r.code, name: r.name });
    methodsByProblem.set(r.problemId, arr);
  }

  const imagesBySolution = new Map<string, PrintProblem["images"]>();
  for (const r of solutionImageRows) {
    const arr = imagesBySolution.get(r.solutionId) ?? [];
    arr.push({
      storageKey: r.storageKey,
      url: getPublicUrl(r.storageKey),
      altText: r.altText,
    });
    imagesBySolution.set(r.solutionId, arr);
  }

  // Assemble PrintProblem objects, indexed by id for the reorder step.
  // body_md stores portable `r2:` image refs; resolve them to absolute URLs
  // here so BOTH consumers work unchanged — the client HTML preview renders
  // the <img>, and the docx walker matches `node.url` against `images[].url`
  // (which is the same absolute getPublicUrl()).
  const base = getR2PublicUrlOrEmpty();
  const solutionsByProblem = new Map<string, PrintProblem["solutions"]>();
  for (const r of solutionRows) {
    const arr = solutionsByProblem.get(r.problemId) ?? [];
    arr.push({
      bodyMd: resolveImageRefs(r.bodyMd, base),
      images: imagesBySolution.get(r.id) ?? [],
    });
    solutionsByProblem.set(r.problemId, arr);
  }
  const byId = new Map<string, PrintProblem>();
  for (const r of rows) {
    byId.set(r.id, {
      id: r.id,
      code: r.code,
      bodyMd: resolveImageRefs(r.bodyMd, base),
      images: imagesByProblem.get(r.id) ?? [],
      source:
        r.sourceCode != null && r.sourceName != null
          ? { code: r.sourceCode, name: r.sourceName }
          : null,
      topics: topicsByProblem.get(r.id) ?? [],
      ageCategories: (ageCategoriesByProblem.get(r.id) ?? []).sort((a, b) =>
        a.code.localeCompare(b.code),
      ),
      methods: (methodsByProblem.get(r.id) ?? []).sort((a, b) =>
        a.code.localeCompare(b.code),
      ),
      solutions: solutionsByProblem.get(r.id) ?? [],
    });
  }

  // Reorder to match the caller's input. Missing IDs (deleted rows,
  // garbage UUIDs) are silently skipped — the caller compares lengths
  // and reconciles its selection state on the client.
  const out: PrintProblem[] = [];
  for (const id of ids) {
    const p = byId.get(id);
    if (p) out.push(p);
  }
  return out;
}

// --- List page query --------------------------------------------------------

export interface ProblemListFilters {
  search?: string;
  /** S###### codes; filter expands to descendants when a parent code is given. */
  sourceCodes?: string[];
  /** A###### codes. Age categories are flat — no expansion. */
  ageCategoryCodes?: string[];
  /** T###### codes; filter expands to descendants when a parent code is given. */
  topicCodes?: string[];
  /** M###### codes; filter expands to descendants when a parent code is given. */
  methodCodes?: string[];
  /** true = only problems with a solution, false = only without. */
  hasSolutions?: boolean;
  /** Difficulty levels 0–5; empty = any. */
  levels?: number[];
  /** true = open to everyone in the Mini App, false = courses only. */
  isPublic?: boolean;
}

export interface ProblemListSort {
  field: "createdAt" | "code";
  direction: "asc" | "desc";
}

interface ProblemListAgeCategory {
  id: string;
  code: string;
  name: string;
}

interface ProblemListTopic {
  id: string;
  code: string;
  name: string;
}

interface ProblemListMethod {
  id: string;
  code: string;
  name: string;
}

interface ProblemListRow {
  id: string;
  code: string;
  bodyPreview: string;
  /** Source code (e.g. `S000001`) — null when the source row vanished. */
  sourceCode: string | null;
  sourceName: string;
  createdAt: Date;
  topics: ProblemListTopic[];
  ageCategories: ProblemListAgeCategory[];
  methods: ProblemListMethod[];
  hasSolutions: boolean;
  /** Distinct courses whose steps link this problem. */
  courseCount: number;
  isPublic: boolean;
}

export interface ProblemListResult {
  rows: ProblemListRow[];
  total: number;
}

const MAX_SEARCH_CHARS = 200;

/** The filters of `listProblems` as one condition over `problems`. */
export async function problemsWhere(ownerId: string, filters: ProblemListFilters): Promise<SQL> {
  // Only the owner's problems; taxonomy codes below are resolved in the
  // owner's taxonomy too (codes are unique per owner, not globally).
  const conds: SQL[] = [eq(problems.createdBy, ownerId)];

  // Capped: the term comes straight from the URL.
  const search = filters.search?.trim().slice(0, MAX_SEARCH_CHARS);
  if (search) {
    // Full text over the statement, or the outside-bank id (exact, or a
    // prefix like "M3781-b1" for one source's batch), or the P-code.
    conds.push(
      sql`(to_tsvector('simple', ${problems.bodyMd}) @@ websearch_to_tsquery('simple', ${search})
        OR ${problems.externalId} = ${search}
        OR ${problems.externalId} LIKE ${`${likeEscape(search)}%`}
        OR ${problems.code} = ${search.toUpperCase()})`
    );
  }
  if (filters.isPublic !== undefined) conds.push(eq(problems.isPublic, filters.isPublic));
  if (filters.levels?.length) {
    conds.push(inArray(problems.level, filters.levels));
  }
  // The three nested taxonomies a filter may need, loaded together
  // (only the ones actually filtered on).
  const loadNodes = (
    table: typeof sources | typeof topics | typeof methods,
    wanted: string[] | undefined
  ) =>
    wanted?.length
      ? db
          .select({ id: table.id, code: table.code, parentId: table.parentId })
          .from(table)
          .where(eq(table.ownerId, ownerId))
      : Promise.resolve([]);
  const [allSources, allTopics, allMethods] = await Promise.all([
    loadNodes(sources, filters.sourceCodes),
    loadNodes(topics, filters.topicCodes),
    loadNodes(methods, filters.methodCodes),
  ]);
  // Source filter — expand to descendants on the SQL side. We need
  // (id, parentId) for the topology and (code, id) for the resolution,
  // so a single read with all three columns covers both.
  if (filters.sourceCodes?.length) {
    const idByCode = new Map(allSources.map((s) => [s.code, s.id]));
    const seedIds = filters.sourceCodes
      .map((c) => idByCode.get(c))
      .filter((id): id is string => id != null);
    if (seedIds.length > 0) {
      const expanded = withDescendants(seedIds, allSources);
      conds.push(inArray(problems.sourceId, expanded));
    }
  }

  // Age category filter — flat, no expansion. Translate code -> id with
  // a subquery so codes flow straight through.
  if (filters.ageCategoryCodes?.length) {
    conds.push(
      exists(
        db
          .select({ one: sql<number>`1` })
          .from(problemAgeCategories)
          .innerJoin(
            ageCategories,
            eq(ageCategories.id, problemAgeCategories.ageCategoryId)
          )
          .where(
            and(
              eq(problemAgeCategories.problemId, problems.id),
              eq(ageCategories.ownerId, ownerId),
              inArray(ageCategories.code, filters.ageCategoryCodes)
            )
          )
      )
    );
  }

  // Topic filter — expand to descendants like sources do.
  if (filters.topicCodes?.length) {
    const idByCode = new Map(allTopics.map((t) => [t.code, t.id]));
    const seedIds = filters.topicCodes
      .map((c) => idByCode.get(c))
      .filter((id): id is string => id != null);
    if (seedIds.length > 0) {
      const expanded = withDescendants(seedIds, allTopics);
      conds.push(
        exists(
          db
            .select({ one: sql<number>`1` })
            .from(problemTopics)
            .where(
              and(
                eq(problemTopics.problemId, problems.id),
                inArray(problemTopics.topicId, expanded)
              )
            )
        )
      );
    }
  }

  // Method filter — same descendant expansion as topics.
  if (filters.methodCodes?.length) {
    const idByCode = new Map(allMethods.map((m) => [m.code, m.id]));
    const seedIds = filters.methodCodes
      .map((c) => idByCode.get(c))
      .filter((id): id is string => id != null);
    if (seedIds.length > 0) {
      const expanded = withDescendants(seedIds, allMethods);
      conds.push(
        exists(
          db
            .select({ one: sql<number>`1` })
            .from(problemMethods)
            .where(
              and(
                eq(problemMethods.problemId, problems.id),
                inArray(problemMethods.methodId, expanded)
              )
            )
        )
      );
    }
  }
  if (filters.hasSolutions !== undefined) {
    const solution = db
      .select({ one: sql<number>`1` })
      .from(problemSolutions)
      .where(eq(problemSolutions.problemId, problems.id));
    conds.push(filters.hasSolutions ? exists(solution) : notExists(solution));
  }
  return and(...conds)!;
}

/**
 * Listing query with filters, FTS search, sort, and pagination.
 *
 * - Search uses `to_tsvector('simple', body_md) @@ websearch_to_tsquery(...)`
 *   which lines up with the GIN index `problems_body_fts_idx` from Phase 1.
 * - Class/topic/tag filters use EXISTS-subqueries via Drizzle's `exists()`
 *   helper so a single problem with multiple matching junctions doesn't
 *   produce duplicate rows.
 * - Hydration of topicNames/classes is one extra query each, batched by
 *   `inArray` over the page's IDs — cost is O(2) regardless of pageSize.
 */
export async function listProblems(
  ownerId: string,
  filters: ProblemListFilters,
  sort: ProblemListSort,
  page: number,
  pageSize: number
): Promise<ProblemListResult> {
  const whereClause = await problemsWhere(ownerId, filters);

  const orderColumn =
    sort.field === "code" ? problems.code : problems.createdAt;
  // `id` breaks ties: rows sharing a created_at (bulk imports) would
  // otherwise repeat or vanish between OFFSET pages.
  const orderBy =
    sort.direction === "asc"
      ? [asc(orderColumn), asc(problems.id)]
      : [desc(orderColumn), desc(problems.id)];

  // Count + page run in parallel — Postgres handles both on the same
  // pool, and the page query is what gates render latency, so trimming
  // the count round-trip from the critical path halves p50.
  const [countResult, rows] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(problems)
      .where(whereClause),
    db
    .select({
      id: problems.id,
      code: problems.code,
      bodyMd: problems.bodyMd,
      createdAt: problems.createdAt,
      isPublic: problems.isPublic,
      sourceCode: sources.code,
      sourceName: sources.name,
    })
    .from(problems)
    .leftJoin(sources, eq(sources.id, problems.sourceId))
    .where(whereClause)
    .orderBy(...orderBy)
    .limit(pageSize)
    .offset(Math.max(0, (page - 1) * pageSize)),
  ]);
  const total = countResult[0]?.count ?? 0;

  if (rows.length === 0) return { rows: [], total };

  // Hydrate topics (id+code+name for chip links) + age categories + methods
  // in three batched queries.
  const ids = rows.map((r) => r.id);
  const [topicRows, ageCategoryRows, methodRows, solvedRows, usage] = await Promise.all([
    db
      .select({
        problemId: problemTopics.problemId,
        id: topics.id,
        code: topics.code,
        name: topics.name,
      })
      .from(problemTopics)
      .innerJoin(topics, eq(topics.id, problemTopics.topicId))
      .where(inArray(problemTopics.problemId, ids)),
    db
      .select({
        problemId: problemAgeCategories.problemId,
        id: ageCategories.id,
        code: ageCategories.code,
        name: ageCategories.name,
      })
      .from(problemAgeCategories)
      .innerJoin(
        ageCategories,
        eq(ageCategories.id, problemAgeCategories.ageCategoryId)
      )
      .where(inArray(problemAgeCategories.problemId, ids)),
    db
      .select({
        problemId: problemMethods.problemId,
        id: methods.id,
        code: methods.code,
        name: methods.name,
      })
      .from(problemMethods)
      .innerJoin(methods, eq(methods.id, problemMethods.methodId))
      .where(inArray(problemMethods.problemId, ids)),
    db
      .selectDistinct({ problemId: problemSolutions.problemId })
      .from(problemSolutions)
      .where(inArray(problemSolutions.problemId, ids)),
    courseUsage(db, "problem", ids),
  ]);
  const solved = new Set(solvedRows.map((r) => r.problemId));

  const topicsByProblem = new Map<string, ProblemListTopic[]>();
  for (const r of topicRows) {
    const arr = topicsByProblem.get(r.problemId) ?? [];
    arr.push({ id: r.id, code: r.code, name: r.name });
    topicsByProblem.set(r.problemId, arr);
  }
  const ageCategoriesByProblem = new Map<string, ProblemListAgeCategory[]>();
  for (const r of ageCategoryRows) {
    const arr = ageCategoriesByProblem.get(r.problemId) ?? [];
    arr.push({ id: r.id, code: r.code, name: r.name });
    ageCategoriesByProblem.set(r.problemId, arr);
  }
  const methodsByProblem = new Map<string, ProblemListMethod[]>();
  for (const r of methodRows) {
    const arr = methodsByProblem.get(r.problemId) ?? [];
    arr.push({ id: r.id, code: r.code, name: r.name });
    methodsByProblem.set(r.problemId, arr);
  }

  return {
    rows: rows.map((r) => ({
      id: r.id,
      code: r.code,
      bodyPreview: stripMarkdownToPreview(r.bodyMd, 140),
      sourceCode: r.sourceCode,
      sourceName: r.sourceName ?? "—",
      createdAt: r.createdAt,
      topics: topicsByProblem.get(r.id) ?? [],
      ageCategories: (ageCategoriesByProblem.get(r.id) ?? []).sort((a, b) =>
        a.code.localeCompare(b.code)
      ),
      methods: (methodsByProblem.get(r.id) ?? []).sort((a, b) =>
        a.code.localeCompare(b.code)
      ),
      hasSolutions: solved.has(r.id),
      courseCount: usage.get(r.id) ?? 0,
      isPublic: r.isPublic,
    })),
    total,
  };
}

/**
 * Build an HTML preview for a markdown problem body.
 *
 * Strips images / headings / emphasis / link URLs (keeping link text),
 * collapses whitespace, truncates the visible-text source to `maxLen`,
 * then KaTeX-renders inline math (`$...$`) and block math (`$$...$$`,
 * displayed inline here since it's a one-line preview). All non-math
 * text is HTML-escaped, so the result is safe to drop into the DOM via
 * `dangerouslySetInnerHTML`. KaTeX's own output is curated HTML+MathML
 * and is trusted as-is.
 *
 * Why server-side: katex.renderToString runs anywhere; doing it here
 * keeps the list page client bundle free of react-markdown + plugins.
 * The `katex.min.css` is loaded by the problems segment layout, so the
 * rendered output styles correctly on every problem-related route.
 */
export function stripMarkdownToPreview(md: string, maxLen: number): string {
  // 1. Strip non-math markdown. We keep math delimiters intact for the
  //    next phase; the regexes below avoid the $...$ runs.
  const cleaned = md
    .replace(/!\[[^\]]*\]\([^)]+\)/g, "[rasm]")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    // A formula is matched first and kept whole: its "_" is a subscript.
    .replace(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)|[*_`]/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

  // 2. Truncate while math tokens are still visible-as-source. We do
  //    a rough char count that treats each $expr$ as the length of its
  //    rendered text equivalent ≈ source length — close enough for a
  //    one-line preview budget. If the cut lands inside a $...$ run,
  //    strip back to before the unmatched $ — otherwise the tokenizer
  //    in step 3 leaves an unpaired $ as literal text and the preview
  //    shows raw "$ABC…" instead of the rendered ABC.
  const truncated =
    cleaned.length > maxLen
      ? stripUnclosedMath(cleaned.slice(0, maxLen)).trimEnd() + "…"
      : cleaned;

  // 3. Tokenize on math delimiters and KaTeX-render each math token.
  //    Block math ($$...$$) renders inline here — the preview is a
  //    single line, display mode would blow it out vertically.
  //    Token regex eats either $$...$$ or $...$; "g" flag so we can
  //    interleave text + math chunks.
  const TOKEN = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;
  const parts: string[] = [];
  let cursor = 0;
  let m: RegExpExecArray | null;
  while ((m = TOKEN.exec(truncated)) !== null) {
    if (m.index > cursor) {
      parts.push(escapeHtml(truncated.slice(cursor, m.index)));
    }
    const expr = m[1] ?? m[2] ?? "";
    parts.push(renderMathInline(expr));
    cursor = m.index + m[0].length;
  }
  if (cursor < truncated.length) {
    parts.push(escapeHtml(truncated.slice(cursor)));
  }
  return parts.join("");
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * If `s` ends with an unmatched math-opening `$`, strip back to before
 * it. Walks the string once and toggles an "are we inside math?" flag
 * each time it sees `$`; if the flag is still on at the end, returns
 * `s.slice(0, openingIdx)`. Idempotent on already-balanced strings.
 * Block math (`$$ ... $$`) is treated as two single `$`s — the inner
 * toggling cancels out so balanced `$$...$$` is left alone, and a
 * partial `$$ABC` correctly strips back to before the first `$`.
 */
function stripUnclosedMath(s: string): string {
  let openIdx = -1;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "$") {
      openIdx = openIdx === -1 ? i : -1;
    }
  }
  return openIdx === -1 ? s : s.slice(0, openIdx);
}

function renderMathInline(expr: string): string {
  try {
    return katex.renderToString(expr, {
      throwOnError: false,
      displayMode: false,
      output: "html",
    });
  } catch {
    return escapeHtml(expr);
  }
}

/** Escape `\`, `%` and `_` so user text matches literally in LIKE. */
export function likeEscape(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}
