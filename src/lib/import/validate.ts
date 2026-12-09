import "server-only";

import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { sources, topics, ageCategories, problems } from "@/db/schema";
import { buildRefIndex, resolveRef, type RefIndex } from "@/lib/taxonomy/refs";
import { BUNDLE_LIMITS, problemFrontmatterSchema, type ProblemFrontmatter } from "./schema";
import { parentIdSet } from "@/lib/taxonomy/hierarchy";
import { validateBodyMath } from "./validate-math";
import type { ParsedBundle, ParsedProblem } from "./parse";

export interface ProblemValidation {
  index: number;
  sourcePath: string;
  status: "ok" | "error";
  /** `external_id` from the frontmatter, when it parsed. */
  externalId: string | null;
  /**
   * "update" when `external_id` already names one of the owner's
   * problems (that row is rewritten, its P-code kept), else "create".
   */
  action: "create" | "update";
  /** The problem an "update" rewrites. */
  existing: { id: string; code: string } | null;
  /** Resolved frontmatter when status === "ok". */
  frontmatter: ProblemFrontmatter | null;
  /** Resolved DB UUIDs for the codes — populated only when status === "ok". */
  resolved: {
    sourceId: string;
    ageCategoryIds: string[];
    topicIds: string[];
  } | null;
  errors: string[];
}

export interface ValidationReport {
  bundleErrors: string[];
  problems: ProblemValidation[];
  okCount: number;
  errorCount: number;
}

/**
 * Validate every problem in a parsed bundle. Reads `ownerId`'s taxonomy
 * to resolve `S######` / `A######` / `T######` codes or slugs to UUIDs
 * (both are per owner, so another teacher's taxonomy is never matched),
 * and `ownerId`'s problems to tell an update (known `external_id`) from
 * a create; writes nothing.
 *
 * Any missing code, malformed frontmatter, empty `# Shart` body or
 * mismatched image is reported as an error against the specific problem.
 * The caller (UI / executeImportAction) decides whether any errors mean
 * the entire bundle is rejected — per the v2 product decision, it does.
 */
export async function validateBundle(
  bundle: ParsedBundle,
  ownerId: string
): Promise<ValidationReport> {
  const imageNames = new Set(bundle.images.keys());

  const [allSources, allTopics, allAgeCategories] = await Promise.all([
    db
      .select({
        id: sources.id,
        code: sources.code,
        slug: sources.slug,
        parentId: sources.parentId,
      })
      .from(sources)
      .where(eq(sources.ownerId, ownerId)),
    db
      .select({
        id: topics.id,
        code: topics.code,
        slug: topics.slug,
        parentId: topics.parentId,
      })
      .from(topics)
      .where(eq(topics.ownerId, ownerId)),
    db
      .select({ id: ageCategories.id, code: ageCategories.code, slug: ageCategories.slug })
      .from(ageCategories)
      .where(eq(ageCategories.ownerId, ownerId)),
  ]);
  const refs: Refs = {
    sources: buildRefIndex(allSources),
    topics: buildRefIndex(allTopics),
    ageCategories: buildRefIndex(allAgeCategories),
    sourceParents: parentIdSet(allSources),
    topicParents: parentIdSet(allTopics),
  };

  // external_id → the owner's existing problem (upsert target).
  const externalIds = [
    ...new Set(
      bundle.problems.flatMap((p) => {
        const r = problemFrontmatterSchema.shape.external_id.safeParse(p.rawFrontmatter?.external_id);
        return r.success && r.data ? [r.data] : [];
      })
    ),
  ];
  const existingByExternalId = new Map<string, { id: string; code: string }>();
  for (let i = 0; i < externalIds.length; i += 500) {
    const chunk = externalIds.slice(i, i + 500);
    const rows = await db
      .select({ id: problems.id, code: problems.code, externalId: problems.externalId })
      .from(problems)
      .where(and(eq(problems.createdBy, ownerId), inArray(problems.externalId, chunk)));
    for (const r of rows) existingByExternalId.set(r.externalId!, { id: r.id, code: r.code });
  }

  const result: ProblemValidation[] = bundle.problems.map((p) =>
    validateProblem(p, refs, imageNames, existingByExternalId)
  );

  // The same external_id twice in one file: which one wins is ambiguous.
  const seen = new Map<string, ProblemValidation[]>();
  for (const v of result) {
    if (!v.externalId) continue;
    const list = seen.get(v.externalId) ?? [];
    list.push(v);
    seen.set(v.externalId, list);
  }
  for (const [id, list] of seen) {
    if (list.length < 2) continue;
    const where = list.map((v) => `#${v.index}`).join(", ");
    for (const v of list) {
      v.errors.push(`external_id takrorlangan: ${id} (${where})`);
      v.status = "error";
      v.resolved = null;
    }
  }

  return {
    bundleErrors: bundle.bundleErrors,
    problems: result,
    okCount: result.filter((p) => p.status === "ok").length,
    errorCount: result.filter((p) => p.status === "error").length,
  };
}

interface Refs {
  sources: RefIndex;
  topics: RefIndex;
  ageCategories: RefIndex;
  sourceParents: Set<string>;
  topicParents: Set<string>;
}

function validateProblem(
  parsed: ParsedProblem,
  refs: Refs,
  imageNames: Set<string>,
  existingByExternalId: Map<string, { id: string; code: string }>
): ProblemValidation {
  const errors: string[] = [];

  // 1. Frontmatter shape.
  const parsedFm = problemFrontmatterSchema.safeParse(parsed.rawFrontmatter ?? {});
  if (!parsedFm.success) {
    const ext = problemFrontmatterSchema.shape.external_id.safeParse(
      parsed.rawFrontmatter?.external_id
    );
    const externalId = ext.success ? (ext.data ?? null) : null;
    const existing = externalId ? (existingByExternalId.get(externalId) ?? null) : null;
    return {
      index: parsed.index,
      sourcePath: parsed.sourcePath,
      status: "error",
      externalId,
      action: existing ? "update" : "create",
      existing,
      frontmatter: null,
      resolved: null,
      errors: parsedFm.error.issues.map((i) => {
        const path = i.path.length > 0 ? i.path.join(".") : "(frontmatter)";
        return `${path}: ${i.message}`;
      }),
    };
  }
  const fm = parsedFm.data;
  const externalId = fm.external_id ?? null;
  const existing = externalId ? (existingByExternalId.get(externalId) ?? null) : null;
  const ident = {
    externalId,
    action: existing ? ("update" as const) : ("create" as const),
    existing,
  };

  // 2. Body.
  if (!parsed.bodyMd.trim()) {
    errors.push("Masala matni bo'sh (# Shart sarlavhasi yo'q?)");
  } else {
    // 2a. Every LaTeX formula must render in KaTeX, otherwise it would
    //     show as a red error span on the public/print pages. Reject the
    //     import instead so the admin fixes the source.
    for (const mathErr of validateBodyMath(parsed.bodyMd)) {
      const preview =
        mathErr.latex.length > 60
          ? `${mathErr.latex.slice(0, 60)}…`
          : mathErr.latex;
      errors.push(`Formula xato: "${preview}" (${mathErr.message})`);
    }
  }

  // 3. Image count and existence.
  if (parsed.imageRefs.length > BUNDLE_LIMITS.maxImagesPerProblem) {
    errors.push(
      `Har bir masalada eng ko'pi bilan ${BUNDLE_LIMITS.maxImagesPerProblem} ta rasm bo'lishi mumkin (topildi: ${parsed.imageRefs.length})`
    );
  }
  for (const ref of parsed.imageRefs) {
    if (!imageNames.has(ref)) {
      errors.push(`Rasm arxivda yo'q: images/${ref}`);
    }
  }

  // 3a. `# Yechim` sections (roadmap 2.2.5): same math and image rules.
  parsed.solutionsMd.forEach((md, i) => {
    const label = parsed.solutionsMd.length > 1 ? `${i + 1}-yechim` : "Yechim";
    for (const mathErr of validateBodyMath(md)) {
      const preview = mathErr.latex.length > 60 ? `${mathErr.latex.slice(0, 60)}…` : mathErr.latex;
      errors.push(`${label}: formula xato: "${preview}" (${mathErr.message})`);
    }
    const refs = [...md.matchAll(/!\[[^\]]*\]\(images\/([^)]+)\)/g)].map((m) => m[1]!);
    if (refs.length > BUNDLE_LIMITS.maxImagesPerProblem) {
      errors.push(
        `${label}: eng ko'pi bilan ${BUNDLE_LIMITS.maxImagesPerProblem} ta rasm bo'lishi mumkin (topildi: ${refs.length})`
      );
    }
    for (const ref of refs) {
      if (!imageNames.has(ref)) errors.push(`${label}: rasm arxivda yo'q: images/${ref}`);
    }
  });

  // 4. Resolve codes / slugs to UUIDs (code first, then slug), then
  //    reject any parent (non-leaf) target.
  const sourceId = resolveRef(refs.sources, fm.source);
  if (!sourceId) {
    errors.push(`Manba topilmadi: ${fm.source}`);
  } else if (refs.sourceParents.has(sourceId)) {
    errors.push(
      `Manba parent guruh: ${fm.source} (faqat ichki manba tanlanadi)`
    );
  }

  const ageCategoryIds: string[] = [];
  for (const code of fm.age_categories) {
    const id = resolveRef(refs.ageCategories, code);
    if (id) ageCategoryIds.push(id);
    else errors.push(`Yosh toifasi topilmadi: ${code}`);
  }

  const topicIds: string[] = [];
  for (const code of fm.topics) {
    const id = resolveRef(refs.topics, code);
    if (!id) {
      errors.push(`Mavzu topilmadi: ${code}`);
      continue;
    }
    if (refs.topicParents.has(id)) {
      errors.push(
        `Mavzu parent guruh: ${code} (faqat ichki mavzu tanlanadi)`
      );
      continue;
    }
    topicIds.push(id);
  }

  if (errors.length > 0) {
    return {
      index: parsed.index,
      sourcePath: parsed.sourcePath,
      status: "error",
      ...ident,
      frontmatter: fm,
      resolved: null,
      errors,
    };
  }

  return {
    index: parsed.index,
    sourcePath: parsed.sourcePath,
    status: "ok",
    ...ident,
    frontmatter: fm,
    resolved: {
      sourceId: sourceId!,
      // A code and a slug may name the same row.
      ageCategoryIds: [...new Set(ageCategoryIds)],
      topicIds: [...new Set(topicIds)],
    },
    errors: [],
  };
}
