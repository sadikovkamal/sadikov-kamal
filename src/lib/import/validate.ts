import "server-only";

import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { problems } from "@/db/schema";
import { buildRefIndex, resolveRef, type RefIndex } from "@/lib/taxonomy/refs";
import { findRefs, type FoundRef } from "@/lib/taxonomy/ref-lookup";
import { BUNDLE_LIMITS, problemFrontmatterSchema, type ProblemFrontmatter } from "./schema";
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
 * The caller (preview UI / chunked import) decides whether any errors mean
 * the entire bundle is rejected — per the v2 product decision, it does.
 */
export async function validateBundle(
  bundle: ParsedBundle,
  ownerId: string,
  /**
   * Validate only `bundle.problems.slice(from, to)` (chunked import): the
   * expensive per-problem checks (KaTeX) run for that slice, while the
   * duplicate-`external_id` check still covers the whole file.
   */
  range?: { from: number; to: number }
): Promise<ValidationReport> {
  const all = bundle.problems;
  const slice = range ? all.slice(range.from, range.to) : all;
  const imageNames = new Set(bundle.images.keys());
  const imageErrors = bundle.imageErrors ?? new Map<string, string>();

  // Only the taxonomy rows this slice names (runs once per chunk).
  // A malformed frontmatter never reaches the lookup step, so it adds none.
  const named = slice.flatMap((p) => {
    const r = problemFrontmatterSchema.safeParse(p.rawFrontmatter ?? {});
    return r.success ? [r.data] : [];
  });
  const [foundSources, foundTopics, foundAgeCategories] = await Promise.all([
    findRefs("sources", ownerId, named.map((f) => f.source)),
    findRefs("topics", ownerId, named.flatMap((f) => f.topics)),
    findRefs("age_categories", ownerId, named.flatMap((f) => f.age_categories)),
  ]);
  const parentIds = (rows: FoundRef[]) => new Set(rows.filter((r) => r.isParent).map((r) => r.id));
  const refs: Refs = {
    sources: buildRefIndex(foundSources),
    topics: buildRefIndex(foundTopics),
    ageCategories: buildRefIndex(foundAgeCategories),
    sourceParents: parentIds(foundSources),
    topicParents: parentIds(foundTopics),
  };

  // external_id → the owner's existing problem (upsert target).
  const extIdOf = (p: ParsedProblem): string | null => {
    const r = problemFrontmatterSchema.shape.external_id.safeParse(p.rawFrontmatter?.external_id);
    return r.success && r.data ? r.data : null;
  };
  const externalIds = [...new Set(slice.flatMap((p) => extIdOf(p) ?? []))];
  const existingByExternalId = new Map<string, { id: string; code: string }>();
  for (let i = 0; i < externalIds.length; i += 500) {
    const chunk = externalIds.slice(i, i + 500);
    const rows = await db
      .select({ id: problems.id, code: problems.code, externalId: problems.externalId })
      .from(problems)
      .where(and(eq(problems.createdBy, ownerId), inArray(problems.externalId, chunk)));
    for (const r of rows) existingByExternalId.set(r.externalId!, { id: r.id, code: r.code });
  }

  const result: ProblemValidation[] = slice.map((p) =>
    validateProblem(p, refs, imageNames, imageErrors, existingByExternalId)
  );

  // The same external_id twice in one file: which one wins is ambiguous.
  // Checked across the whole file, also when only a slice is validated.
  const seen = new Map<string, number[]>();
  for (const p of all) {
    const id = extIdOf(p);
    if (!id) continue;
    const list = seen.get(id) ?? [];
    list.push(p.index);
    seen.set(id, list);
  }
  for (const v of result) {
    const list = v.externalId ? seen.get(v.externalId) : undefined;
    if (!list || list.length < 2) continue;
    v.errors.push(`external_id takrorlangan: ${v.externalId} (${list.map((i) => `#${i}`).join(", ")})`);
    v.status = "error";
    v.resolved = null;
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
  imageErrors: Map<string, string>,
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
        // Zod's own texts are English; the schema's messages aren't.
        if (i.code === "invalid_type" || i.code === "invalid_union") {
          const missing = i.path.length === 1 && parsed.rawFrontmatter?.[String(i.path[0])] == null;
          return `${path}: ${missing ? "majburiy maydon" : "qiymat turi noto'g'ri"}`;
        }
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

  // 2b. v3 sections: order, `# Javob`, `# Asl matn` + original_lang.
  errors.push(...parsed.sectionErrors);
  const mathIn = (label: string, md: string | null) => {
    for (const mathErr of validateBodyMath(md ?? "")) {
      const preview = mathErr.latex.length > 60 ? `${mathErr.latex.slice(0, 60)}…` : mathErr.latex;
      errors.push(`${label}: formula xato: "${preview}" (${mathErr.message})`);
    }
  };
  mathIn("Javob", parsed.answerMd);
  mathIn("Asl matn", parsed.originalMd);
  if (fm.original_lang && !parsed.originalMd) {
    errors.push("original_lang berilgan, lekin # Asl matn bo'limi yo'q");
  }

  // 3. Images: at most N distinct per problem across every section, each
  //    present in images/ and usable (PNG/JPEG/GIF, or an SVG that passed
  //    the sanitizer).
  const allRefs = [
    ...new Set([...parsed.imageRefs, ...parsed.solutionImageRefs, ...parsed.extraImageRefs]),
  ];
  if (allRefs.length > BUNDLE_LIMITS.maxImagesPerProblem) {
    errors.push(
      `Har bir masalada eng ko'pi bilan ${BUNDLE_LIMITS.maxImagesPerProblem} ta rasm bo'lishi mumkin (topildi: ${allRefs.length})`
    );
  }
  const checkRefs = (label: string | null, md: string | null) => {
    for (const ref of [...(md ?? "").matchAll(/!\[[^\]]*\]\(images\/([^)]+)\)/g)].map((m) => m[1]!)) {
      const bad = imageErrors.get(ref);
      if (bad) errors.push(label ? `${label}: images/${ref}: ${bad}` : `images/${ref}: ${bad}`);
      else if (!imageNames.has(ref)) {
        errors.push(label ? `${label}: rasm arxivda yo'q: images/${ref}` : `Rasm arxivda yo'q: images/${ref}`);
      }
    }
  };
  checkRefs(null, parsed.bodyMd);
  checkRefs("Javob", parsed.answerMd);
  checkRefs("Asl matn", parsed.originalMd);

  // 3a. `# Yechim` sections (roadmap 2.2.5): same math and image rules.
  parsed.solutionsMd.forEach((md, i) => {
    const label = parsed.solutionsMd.length > 1 ? `${i + 1}-yechim` : "Yechim";
    mathIn(label, md);
    checkRefs(label, md);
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
