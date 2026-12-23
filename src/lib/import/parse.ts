import JSZip from "jszip";
import matter from "gray-matter";
import { BUNDLE_LIMITS } from "./schema";
import { sniffImageMime } from "@/lib/storage/image-mime";
import { looksLikeSvg, sanitizeSvg, SvgSanitizeError } from "./svg-sanitize";

export interface ParsedProblem {
  /** 1-indexed position in the batch — used for error reporting. */
  index: number;
  /** Filename it came from, e.g. "problems.md (block 3)" or "problems/p001.md". */
  sourcePath: string;
  /** Raw YAML object before validation. May be null if frontmatter parse failed. */
  rawFrontmatter: Record<string, unknown> | null;
  /** Markdown between # Shart and the first # Yechim (or end of document). */
  bodyMd: string;
  /** Image filenames referenced in body, relative to images/. */
  imageRefs: string[];
  /** One entry per `# Yechim` section, in order (roadmap 2.2.5). */
  solutionsMd: string[];
  /** Image filenames referenced in the solutions, relative to images/. */
  solutionImageRefs: string[];
  /** `# Javob` section (v3), null when absent. */
  answerMd: string | null;
  /** `# Asl matn` section (v3), null when absent. */
  originalMd: string | null;
  /** Image refs in `# Javob` and `# Asl matn`. */
  extraImageRefs: string[];
  /** Section-order problems (duplicate `# Javob`, `# Javob` after `# Yechim`…). */
  sectionErrors: string[];
}

export interface ParsedBundle {
  problems: ParsedProblem[];
  /** Entries under images/ referenced by some problem (filename → bytes; SVG already sanitized). */
  images: Map<string, Uint8Array>;
  /** Referenced images that can't be used (format, SVG content), by filename. */
  imageErrors: Map<string, string>;
  /** Errors at the bundle level, before per-problem validation. */
  bundleErrors: string[];
}

/**
 * Open an uploaded ZIP with the zip-bomb guards every bundle import
 * shares. `budget` is what is left to inflate; readText / readImages spend
 * it.
 */
export async function openZip(
  zipBytes: Uint8Array
): Promise<{ zip: JSZip; budget: { left: number } } | { error: string }> {
  if (zipBytes.byteLength > BUNDLE_LIMITS.maxBytes) {
    return {
      error: `ZIP ${BUNDLE_LIMITS.maxBytes / 1024 / 1024} MB dan katta (${Math.round(
        zipBytes.byteLength / 1024 / 1024
      )} MB)`,
    };
  }
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(zipBytes);
  } catch (e) {
    return { error: `ZIP faylni ochib bo'lmadi: ${e instanceof Error ? e.message : "noma'lum xato"}` };
  }

  // Declared sizes come from the (untrusted) central directory, so they
  // are only a fast pre-check — readCapped() enforces the real budget
  // while inflating.
  const entryCount = Object.keys(zip.files).length;
  if (entryCount > BUNDLE_LIMITS.maxEntries) {
    return {
      error: `ZIP ichida ${entryCount} ta fayl bor, ko'pi bilan ${BUNDLE_LIMITS.maxEntries} ta bo'lishi mumkin`,
    };
  }
  const declaredBytes = Object.values(zip.files).reduce(
    (sum, f) =>
      sum + ((f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0),
    0
  );
  if (declaredBytes > BUNDLE_LIMITS.maxUncompressedBytes) return { error: UNPACKED_TOO_LARGE };
  return { zip, budget: { left: BUNDLE_LIMITS.maxUncompressedBytes } };
}

/**
 * Parse a ZIP bundle into a structured shape. Pure function (no DB, no R2).
 *
 * The v2 layout is intentionally minimal:
 *
 *   my-batch.zip
 *   ├── problems.md   (or problems/*.md)
 *   └── images/
 *       └── *.png
 *
 * There is no manifest.yaml in v2 — every taxonomy reference is an
 * explicit stable code in each problem's frontmatter (validate.ts
 * resolves them against the DB).
 */
export async function parseBundle(zipBytes: Uint8Array): Promise<ParsedBundle> {
  const opened = await openZip(zipBytes);
  if ("error" in opened) return emptyBundle([opened.error]);
  const { zip, budget } = opened;
  const bundleErrors: string[] = [];

  // 1. Problems — exactly one of problems.md or problems/*.md.
  const singleFile = zip.file("problems.md");
  const dirEntries = zip.file(/^problems\/[^/]+\.md$/);

  if (singleFile && dirEntries.length > 0) {
    bundleErrors.push(
      "ZIP ichida ham problems.md, ham problems/*.md bor — bittasini qoldiring"
    );
    return { problems: [], images: new Map(), imageErrors: new Map(), bundleErrors };
  }

  const problems: ParsedProblem[] = [];
  const images = new Map<string, Uint8Array>();
  const imageErrors = new Map<string, string>();

  try {
    if (singleFile) {
      const text = await readText(singleFile, budget);
      const blocks = splitProblemBlocks(text);
      blocks.forEach((block, i) => {
        const parsed = parseProblemMarkdown(
          block,
          `problems.md (#${i + 1})`,
          i + 1
        );
        if (parsed) problems.push(parsed);
      });
    } else if (dirEntries.length > 0) {
      const sorted = [...dirEntries].sort((a, b) => a.name.localeCompare(b.name));
      for (let i = 0; i < sorted.length; i++) {
        const entry = sorted[i]!;
        const text = await readText(entry, budget);
        const parsed = parseProblemMarkdown(text, entry.name, i + 1);
        if (parsed) problems.push(parsed);
      }
    } else {
      bundleErrors.push(
        "ZIP ichida problems.md yoki problems/*.md bo'lishi kerak"
      );
    }

    // 2. Images — under images/ at the root, no subdirectories. Only the
    //    ones some problem references are inflated; the rest are ignored.
    const refs = new Set(
      problems.flatMap((p) => [...p.imageRefs, ...p.solutionImageRefs, ...p.extraImageRefs])
    );
    await readImages(zip, refs, budget, images, imageErrors, bundleErrors);
  } catch (e) {
    return emptyBundle([
      e instanceof Error ? e.message : "ZIP ichidagi faylni o'qib bo'lmadi",
    ]);
  }

  if (problems.length > BUNDLE_LIMITS.maxProblems) {
    bundleErrors.push(
      `ZIP ichida ${problems.length} ta masala bor, ko'pi bilan ${BUNDLE_LIMITS.maxProblems} ta bo'lishi mumkin`
    );
  }

  return { problems, images, imageErrors, bundleErrors };
}

/**
 * Inflate the referenced `images/*` entries (no subdirectories; the rest
 * are ignored). PNG/JPEG/GIF are taken as they are (size cap as in the
 * editor); SVG is sanitized here, so only the cleaned bytes ever reach
 * storage; anything else is reported against the problems using it.
 * Shared with the tests ZIP importer.
 */
export async function readImages(
  zip: JSZip,
  refs: Set<string>,
  budget: { left: number },
  images: Map<string, Uint8Array>,
  imageErrors: Map<string, string>,
  bundleErrors: string[]
): Promise<void> {
  for (const entry of zip.file(/^images\/[^/]+$/)) {
    const filename = entry.name.replace(/^images\//, "");
    if (!refs.has(filename)) continue;
    const bytes = await readCapped(entry, budget);
    if (sniffImageMime(bytes)) {
      if (bytes.byteLength > BUNDLE_LIMITS.maxImageBytes) {
        bundleErrors.push(
          `images/${filename}: rasm ${BUNDLE_LIMITS.maxImageBytes / 1024 / 1024} MB dan katta`
        );
        continue;
      }
      images.set(filename, bytes);
    } else if (looksLikeSvg(bytes)) {
      try {
        images.set(filename, sanitizeSvg(bytes));
      } catch (e) {
        if (!(e instanceof SvgSanitizeError)) throw e;
        imageErrors.set(filename, e.message);
      }
    } else {
      imageErrors.set(filename, "rasm formati qo'llanmaydi (PNG, JPEG, GIF yoki SVG)");
    }
  }
}

function emptyBundle(bundleErrors: string[]): ParsedBundle {
  return { problems: [], images: new Map(), imageErrors: new Map(), bundleErrors };
}

const UNPACKED_TOO_LARGE = `ZIP ochilganda ${
  BUNDLE_LIMITS.maxUncompressedBytes / 1024 / 1024
} MB dan oshib ketadi`;

export async function readText(
  entry: JSZip.JSZipObject,
  budget: { left: number }
): Promise<string> {
  return new TextDecoder().decode(await readCapped(entry, budget));
}

/**
 * Inflate one entry, counting the real output bytes against a shared
 * budget. JSZip only compares against the declared size after inflating
 * everything, which is too late for a lying header.
 */
function readCapped(
  entry: JSZip.JSZipObject,
  budget: { left: number }
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let size = 0;
    // internalStream is documented JSZip API but missing from its .d.ts.
    const stream = (
      entry as unknown as {
        internalStream(type: "uint8array"): JSZip.JSZipStreamHelper<Uint8Array>;
      }
    ).internalStream("uint8array");
    stream
      .on("data", (chunk) => {
        size += chunk.byteLength;
        if (size > budget.left) {
          stream.pause();
          reject(new Error(UNPACKED_TOO_LARGE));
          return;
        }
        chunks.push(chunk);
      })
      .on("error", reject)
      .on("end", () => {
        budget.left -= size;
        const out = new Uint8Array(size);
        let offset = 0;
        for (const c of chunks) {
          out.set(c, offset);
          offset += c.byteLength;
        }
        resolve(out);
      })
      .resume();
  });
}

/**
 * Split a multi-problem `problems.md` into individual problem blocks.
 *
 * A line containing exactly `---` opens a frontmatter when we're not
 * already inside one, and closes it when we are. The opening `---`
 * also implicitly marks the start of a new problem block — the lines
 * accumulated so far belong to the previous block.
 */
export function splitProblemBlocks(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const blocks: string[] = [];
  let current: string[] = [];
  let inFm = false;

  for (const line of lines) {
    if (line.trim() === "---") {
      if (!inFm) {
        if (current.some((l) => l.trim())) {
          blocks.push(current.join("\n"));
        }
        current = [line];
        inFm = true;
      } else {
        current.push(line);
        inFm = false;
      }
    } else {
      current.push(line);
    }
  }

  if (current.some((l) => l.trim())) {
    blocks.push(current.join("\n"));
  }

  return blocks;
}

function disabledEngine(): never {
  throw new Error("JavaScript frontmatter ruxsat etilmagan");
}

function parseProblemMarkdown(
  text: string,
  sourcePath: string,
  index: number
): ParsedProblem | null {
  let parsed: ReturnType<typeof matter>;
  try {
    // gray-matter evals `---js` frontmatter by default. Passing options
    // also turns off its unbounded module-level cache.
    parsed = matter(text, { engines: { javascript: disabledEngine } });
  } catch {
    return {
      index,
      sourcePath,
      rawFrontmatter: null,
      bodyMd: text.trim(),
      imageRefs: [],
      solutionsMd: [],
      solutionImageRefs: [],
      answerMd: null,
      originalMd: null,
      extraImageRefs: [],
      sectionErrors: [],
    };
  }

  const rawFrontmatter =
    parsed.data && typeof parsed.data === "object"
      ? (parsed.data as Record<string, unknown>)
      : null;

  const s = splitSections(parsed.content);

  return {
    index,
    sourcePath,
    rawFrontmatter,
    bodyMd: s.body,
    imageRefs: extractImageRefs(s.body),
    solutionsMd: s.solutions,
    solutionImageRefs: s.solutions.flatMap(extractImageRefs),
    answerMd: s.answer,
    originalMd: s.original,
    extraImageRefs: [s.answer ?? "", s.original ?? ""].flatMap(extractImageRefs),
    sectionErrors: s.errors,
  };
}

// Same loose match as v2 (`# Yechim 2`, `# Yechim (usul)` are solutions).
const SHART = /^#\s+Shart\b/i;
const YECHIM = /^#\s+Yechim\b/i;
const JAVOB = /^#\s+Javob\b/i;
const ASL = /^#\s+Asl\s+matn\b/i;

export interface ProblemSections {
  body: string;
  solutions: string[];
  /** `# Javob`, null when absent or empty. */
  answer: string | null;
  /** `# Asl matn`, null when absent or empty. */
  original: string | null;
  errors: string[];
}

/**
 * Split a problem document at its top-level headings (v3 order):
 * `# Shart` (text above it is ignored), optional `# Javob`, then
 * `# Yechim`, `# Yechim 2`, … and an optional `# Asl matn` anywhere
 * after `# Shart`. Headings inside fenced code blocks don't count. A
 * missing `# Shart` gives an empty body, which the validator reports.
 *
 * v2 compatibility: `# Shart` / `# Yechim` behave exactly as before; only
 * a top-level `# Javob` or `# Asl matn` line, which v2 kept as body
 * text, now starts its own section.
 */
export function splitSections(content: string): ProblemSections {
  const lines = content.split(/\r?\n/);
  let inFence = false;
  let section: "before" | "body" | "answer" | "solution" | "original" = "before";
  const body: string[] = [];
  const answer: string[] = [];
  const original: string[] = [];
  const solutions: string[][] = [];
  const errors: string[] = [];
  let sawAnswer = false;
  let sawOriginal = false;
  for (const line of lines) {
    const t = line.trim();
    if (/^(```|~~~)/.test(t)) inFence = !inFence;
    if (!inFence && section === "before" && SHART.test(t)) {
      section = "body";
      continue;
    }
    if (!inFence && section !== "before") {
      if (YECHIM.test(t)) {
        section = "solution";
        solutions.push([]);
        continue;
      }
      if (JAVOB.test(t)) {
        if (sawAnswer) errors.push("# Javob bir martadan ortiq");
        else if (solutions.length) errors.push("# Javob # Yechim dan oldin bo'lishi kerak");
        sawAnswer = true;
        section = "answer";
        continue;
      }
      if (ASL.test(t)) {
        if (sawOriginal) errors.push("# Asl matn bir martadan ortiq");
        sawOriginal = true;
        section = "original";
        continue;
      }
    }
    if (section === "body") body.push(line);
    else if (section === "answer") answer.push(line);
    else if (section === "original") original.push(line);
    else if (section === "solution") solutions.at(-1)!.push(line);
  }
  const text = (l: string[]) => l.join("\n").trim() || null;
  return {
    body: body.join("\n").trim(),
    solutions: solutions.map((l) => l.join("\n").trim()).filter(Boolean),
    answer: text(answer),
    original: text(original),
    errors,
  };
}

/**
 * Pull every `images/<name>` reference from a markdown body. Used both
 * for validation (every ref must be present in the bundle and per
 * problem there's at most one) and for rewriting at execute time.
 */
function extractImageRefs(content: string): string[] {
  const refs: string[] = [];
  const regex = /!\[[^\]]*\]\(images\/([^)]+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(content)) !== null) {
    refs.push(m[1]!);
  }
  return refs;
}
