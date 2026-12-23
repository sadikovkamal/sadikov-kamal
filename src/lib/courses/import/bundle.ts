import { readImages, readText, openZip } from "@/lib/import/parse";
import {
  CHAPTER_ID,
  compareIds,
  COURSE_ID,
  COURSE_LIMITS,
  imageRefs,
  parentId,
  type ChapterData,
  type CourseData,
  type ProgramData,
} from "./format";
import {
  parseChapter,
  parseCourse,
  parsePrograms,
  type LineIssue,
  type ParsedStage,
  type TextPart,
} from "./parse-chapter";

export const PROGRAMS_FILE = "katta-kurslar.yaml";

interface UnitBase {
  /** Path in the ZIP, shown with every message. */
  path: string;
  errors: LineIssue[];
  warnings: LineIssue[];
}
export interface ProgramsUnit extends UnitBase {
  kind: "programs";
  data: ProgramData[] | null;
}
export interface CourseUnit extends UnitBase {
  kind: "course";
  id: string;
  data: CourseData | null;
  description: TextPart;
}
export interface ChapterUnit extends UnitBase {
  kind: "chapter";
  id: string;
  courseId: string;
  data: ChapterData | null;
  stages: ParsedStage[];
}
/** One file of the ZIP = one step of the import = one transaction. */
export type Unit = ProgramsUnit | CourseUnit | ChapterUnit;

export interface UnitImages {
  images: Map<string, Uint8Array>;
  /** Unusable or oversized files, with the reason. */
  errors: Map<string, string>;
}

export interface CourseBundle {
  /** Programs, then courses, then chapters. */
  units: Unit[];
  /** Problems of the archive itself: nothing can be imported. */
  bundleErrors: string[];
  warnings: string[];
  /** Inflate the images a unit uses (only those: a chunk needs one file's). */
  readImages: (unit: Unit) => Promise<UnitImages>;
}

/** Every Markdown text of a unit, with the line it starts at. */
export function unitTexts(unit: Unit): TextPart[] {
  if (unit.kind === "programs") return [];
  if (unit.kind === "course") return [unit.description];
  return unit.stages.flatMap((st) =>
    st.points.flatMap((p) =>
      p.steps.flatMap((s) => {
        if (s.kind === "text") return [s.body];
        if (s.kind !== "test" || !s.test) return [];
        const t = s.test;
        return [t.body, ...t.options, ...(t.explanation ? [t.explanation] : [])];
      })
    )
  );
}

export const unitImageRefs = (unit: Unit) => [...new Set(unitTexts(unit).flatMap((t) => imageRefs(t.text)))];

/** Files archivers add on their own. */
const JUNK = /(^|\/)(__MACOSX\/|\.|Thumbs\.db$|desktop\.ini$)/i;

/** Open the ZIP and parse its text files. No database, no writes. */
export async function parseCourseBundle(bytes: Uint8Array): Promise<CourseBundle> {
  const empty = (error: string): CourseBundle => ({
    units: [],
    bundleErrors: [error],
    warnings: [],
    readImages: async () => ({ images: new Map(), errors: new Map() }),
  });
  const opened = await openZip(bytes);
  if ("error" in opened) return empty(opened.error);
  const { zip, budget } = opened;

  const bundleErrors: string[] = [];
  const warnings: string[] = [];
  const programs: ProgramsUnit[] = [];
  const courses: CourseUnit[] = [];
  const chapters: ChapterUnit[] = [];

  try {
    for (const entry of Object.values(zip.files)) {
      if (entry.dir || JUNK.test(entry.name)) continue;
      const path = entry.name;
      if (/^images\/[^/]+$/.test(path)) continue;
      if (path === PROGRAMS_FILE) {
        programs.push({ kind: "programs", path, ...parsePrograms(await readText(entry, budget)) });
        continue;
      }
      const m = /^([^/]+)\/([^/]+)\.md$/.exec(path);
      if (!m) {
        if (/\.(md|ya?ml)$/i.test(path)) bundleErrors.push(`${path}: fayl o'rni noto'g'ri (K1.2/kurs.md yoki K1.2/K1.2.1.md bo'lishi kerak)`);
        else warnings.push(`${path}: e'tiborga olinmadi`);
        continue;
      }
      const [, dir, name] = m as unknown as [string, string, string];
      if (!COURSE_ID.test(dir)) {
        bundleErrors.push(`${path}: papka nomi kurs ID'si bo'lishi kerak (masalan K1.2)`);
        continue;
      }
      if (name === "kurs") {
        const parsed = parseCourse(await readText(entry, budget));
        if (parsed.data && parsed.data.id !== dir) {
          parsed.errors.push({ line: 1, message: `id (${parsed.data.id}) papka nomi (${dir}) bilan bir xil bo'lishi kerak` });
        }
        courses.push({ kind: "course", path, id: dir, ...parsed });
      } else if (CHAPTER_ID.test(name)) {
        const parsed = parseChapter(await readText(entry, budget));
        if (parsed.data && parsed.data.id !== name) {
          parsed.errors.push({ line: 1, message: `id (${parsed.data.id}) fayl nomi (${name}) bilan bir xil bo'lishi kerak` });
        }
        if (parentId(name) !== dir) {
          parsed.errors.push({ line: null, message: `${name} kichik kursi ${parentId(name)}/ papkasida turishi kerak` });
        }
        chapters.push({ kind: "chapter", path, id: name, courseId: dir, ...parsed });
      } else {
        bundleErrors.push(`${path}: fayl nomi kurs.md yoki kichik kurs ID'si bo'lishi kerak (masalan ${dir}.1.md)`);
      }
    }
  } catch (e) {
    return empty(e instanceof Error ? e.message : "ZIP ichidagi faylni o'qib bo'lmadi");
  }

  // Two files with one `order` leave their place to chance.
  const orders = new Map<string, Unit>();
  for (const u of [...courses, ...chapters]) {
    if (!u.data) continue;
    const key = u.kind === "course" ? `p:${(u.data as CourseData).program}:${u.data.order}` : `c:${u.courseId}:${u.data.order}`;
    const twin = orders.get(key);
    if (twin) u.warnings.push({ line: null, message: `order ${u.data.order} ${twin.path} faylida ham bor` });
    else orders.set(key, u);
  }

  if (chapters.length > COURSE_LIMITS.maxChapters) {
    bundleErrors.push(`ZIP ichida ${chapters.length} ta kichik kurs bor, ko'pi bilan ${COURSE_LIMITS.maxChapters} ta bo'lishi mumkin`);
  }
  const units: Unit[] = [
    ...programs,
    ...courses.sort((a, b) => compareIds(a.id, b.id)),
    ...chapters.sort((a, b) => compareIds(a.id, b.id)),
  ];
  if (units.length === 0 && bundleErrors.length === 0) {
    bundleErrors.push("ZIP ichida kurs fayllari yo'q (K1.2/kurs.md, K1.2/K1.2.1.md, …)");
  }

  return {
    units,
    bundleErrors,
    warnings,
    readImages: async (unit) => {
      const refs = new Set(unitImageRefs(unit));
      const out: UnitImages = { images: new Map(), errors: new Map() };
      if (refs.size === 0) return out;
      const tooBig: string[] = [];
      // Each unit gets its own look at the budget: a shared image is
      // inflated once per unit but never held twice.
      await readImages(zip, refs, { left: budget.left }, out.images, out.errors, tooBig);
      for (const msg of tooBig) {
        const m = /^images\/(.+?): (.*)$/.exec(msg);
        if (m) out.errors.set(m[1]!, m[2]!);
      }
      return out;
    },
  };
}
