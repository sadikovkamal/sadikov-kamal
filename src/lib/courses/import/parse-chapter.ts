/**
 * Text files of the course ZIP → data with line numbers. Pure module: no
 * database, no storage. Every problem is reported as `{ line, message }`,
 * parsing goes on after an error so one preview shows them all.
 */
import { FAILSAFE_SCHEMA, load, YAMLException } from "js-yaml";
import type { z } from "zod";
import { parseYouTubeId, youTubeWatchUrl } from "@/lib/courses/youtube";
import {
  ANSWER,
  chapterSchema,
  COURSE_LIMITS,
  courseSchema,
  EXPLANATION,
  LEVEL,
  normText,
  OPTION,
  programSchema,
  STEP_ID,
  unescapeLine,
  type ChapterData,
  type CourseData,
  type EscapeScope,
  type ProgramData,
} from "./format";

export interface LineIssue {
  /** 1-based line in the file; null = the whole file. */
  line: number | null;
  message: string;
}

/** A piece of Markdown and the file line it starts at. */
export interface TextPart {
  text: string;
  line: number;
}

export interface ParsedTest {
  body: TextPart;
  options: (TextPart & { isCorrect: boolean })[];
  /** Null = no `Javob:` line (closed test). */
  answers: string[] | null;
  explanation: TextPart | null;
  mode: "text" | "number";
  tolerance: number | null;
  /** `daraja=`; null = the chapter's level. */
  level: number | null;
}

interface StepBase {
  /** Id inside the chapter (`t1`). */
  id: string;
  line: number;
}
export type ParsedStep = StepBase &
  (
    | { kind: "text"; body: TextPart }
    | { kind: "video"; url: string }
    | { kind: "problem"; ref: string; ball: number | null }
    | { kind: "test"; ref: string; ball: number | null; test: null }
    | { kind: "test"; ref: null; ball: number | null; test: ParsedTest }
  );

export interface ParsedPoint {
  title: string;
  line: number;
  steps: ParsedStep[];
}
export interface ParsedStage {
  number: number;
  title: string;
  line: number;
  points: ParsedPoint[];
}

export interface ParsedFile<T> {
  data: T | null;
  errors: LineIssue[];
  warnings: LineIssue[];
}

// ---- frontmatter --------------------------------------------------------------

/** YAML with every scalar a string (`1.10` stays "1.10", `no` stays "no"). */
function yaml(text: string, firstLine: number, errors: LineIssue[]): unknown {
  try {
    return load(text, { schema: FAILSAFE_SCHEMA });
  } catch (e) {
    const mark = e instanceof YAMLException ? e.mark : undefined;
    errors.push({
      line: mark ? firstLine + mark.line : firstLine,
      message: `YAML xatosi: ${e instanceof YAMLException ? e.reason : "o'qib bo'lmadi"}`,
    });
    return undefined;
  }
}

function describe(issue: z.core.$ZodIssue): string {
  if (issue.code === "unrecognized_keys") return `noma'lum maydon: ${issue.keys.join(", ")}`;
  const path = issue.path.length ? `${String(issue.path[0])}: ` : "";
  return `${path}${issue.message}`;
}

/**
 * `---` … `---` at the top of the file. Only plain YAML is accepted: the
 * fence takes no language, so there is no `---js` frontmatter to run.
 */
function frontmatter<S extends z.ZodType>(
  lines: string[],
  schema: S,
  errors: LineIssue[]
): { data: z.output<S> | null; bodyFrom: number } {
  const end = lines[0]?.trimEnd() === "---" ? lines.findIndex((l, i) => i > 0 && l.trimEnd() === "---") : -1;
  if (end < 0) {
    errors.push({ line: 1, message: "fayl --- bilan ajratilgan YAML sarlavhadan boshlanishi kerak" });
    return { data: null, bodyFrom: 0 };
  }
  const raw = yaml(lines.slice(1, end).join("\n"), 2, errors);
  if (raw === undefined && errors.length) return { data: null, bodyFrom: end + 1 };
  const parsed = schema.safeParse(raw ?? {});
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = issue.code === "unrecognized_keys" ? issue.keys[0] : issue.path[0];
      const at = lines.findIndex((l, i) => i > 0 && i < end && l.startsWith(`${String(key)}:`));
      errors.push({ line: at > 0 ? at + 1 : 1, message: describe(issue) });
    }
    return { data: null, bodyFrom: end + 1 };
  }
  return { data: parsed.data, bodyFrom: end + 1 };
}

const splitLines = (text: string) => text.replace(/^\uFEFF/, "").split(/\r\n?|\n/);

/** Lines [from, to) as trimmed text plus the line its first word is on. */
function part(lines: string[], from: number, scope: EscapeScope): TextPart {
  let skip = 0;
  while (skip < lines.length && !lines[skip]!.trim()) skip++;
  return {
    text: normText(lines.map((l) => unescapeLine(l, scope)).join("\n")),
    line: from + (skip < lines.length ? skip : 0),
  };
}

export function parsePrograms(text: string): ParsedFile<ProgramData[]> {
  const errors: LineIssue[] = [];
  const raw = yaml(splitLines(text).join("\n"), 1, errors);
  if (errors.length) return { data: null, errors, warnings: [] };
  if (!Array.isArray(raw) || raw.length === 0) {
    return { data: null, errors: [{ line: null, message: "katta kurslar ro'yxati bo'lishi kerak (- id: K1 …)" }], warnings: [] };
  }
  const lines = splitLines(text);
  // The n-th "- " at the start of a line opens the n-th entry.
  const starts = lines.flatMap((l, i) => (/^-(\s|$)/.test(l) ? [i + 1] : []));
  const data: ProgramData[] = [];
  const seen = new Set<string>();
  raw.forEach((item, i) => {
    const line = starts.length === raw.length ? starts[i]! : null;
    const parsed = programSchema.safeParse(item);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) errors.push({ line, message: `${i + 1}-yozuv, ${describe(issue)}` });
      return;
    }
    if (seen.has(parsed.data.id)) errors.push({ line, message: `takrorlangan ID: ${parsed.data.id}` });
    seen.add(parsed.data.id);
    data.push(parsed.data);
  });
  return { data: errors.length ? null : data, errors, warnings: [] };
}

export function parseCourse(text: string): ParsedFile<CourseData> & { description: TextPart } {
  const errors: LineIssue[] = [];
  const lines = splitLines(text);
  const { data, bodyFrom } = frontmatter(lines, courseSchema, errors);
  const skipped = lines.slice(bodyFrom);
  let lead = 0;
  while (lead < skipped.length && !skipped[lead]!.trim()) lead++;
  const description = { text: normText(skipped.join("\n")), line: bodyFrom + 1 + (lead < skipped.length ? lead : 0) };
  if (description.text.length > 20000) {
    errors.push({ line: description.line, message: "kurs tavsifi ko'pi bilan 20 000 belgi" });
  }
  return { data, description, errors, warnings: [] };
}

// ---- chapter body ---------------------------------------------------------------

const KINDS: Record<string, "text" | "test" | "problem" | "video"> = {
  matn: "text",
  test: "test",
  masala: "problem",
  video: "video",
};
/** Allowed `key=value` pairs: block form / one-line form. */
const BLOCK_ATTRS: Record<string, string[]> = { matn: [], test: ["ball", "rejim", "xatolik", "daraja"] };
const LINE_ATTRS: Record<string, string[]> = { test: ["ref", "ball"], masala: ["ref", "ball"], video: ["url"] };

interface Head {
  type: string;
  id: string;
  attrs: Record<string, string>;
  ball: number | null;
}

export function parseChapter(text: string): ParsedFile<ChapterData> & { stages: ParsedStage[] } {
  const errors: LineIssue[] = [];
  const warnings: LineIssue[] = [];
  const lines = splitLines(text);
  const { data, bodyFrom } = frontmatter(lines, chapterSchema, errors);
  const stages: ParsedStage[] = [];
  const stepIds = new Map<string, number>();
  let strayFrom = -2;

  const err = (line: number, message: string) => errors.push({ line, message });

  const head = (rest: string, line: number, allowed: Record<string, string[]>, form: string): Head | null => {
    const [type = "", id = "", ...pairs] = rest.trim().split(/\s+/);
    if (!allowed[type]) {
      err(
        line,
        KINDS[type]
          ? `"${type}" qadami "${form}" bilan yozilmaydi`
          : `noma'lum qadam turi: "${type}" (matn, test, masala yoki video)`
      );
      return null;
    }
    if (!STEP_ID.test(id)) {
      err(line, `qadam ID'si noto'g'ri: "${id}" (harf, raqam va -, ko'pi bilan 20 belgi)`);
      return null;
    }
    const attrs: Record<string, string> = {};
    for (const pair of pairs) {
      const eq = pair.indexOf("=");
      const key = eq > 0 ? pair.slice(0, eq) : pair;
      if (eq <= 0 || !allowed[type]!.includes(key)) {
        err(line, `noma'lum belgilash: "${pair}"${allowed[type]!.length ? ` (mumkin: ${allowed[type]!.map((k) => `${k}=…`).join(", ")})` : ""}`);
      } else if (key in attrs) err(line, `"${key}" ikki marta yozilgan`);
      else attrs[key] = pair.slice(eq + 1);
    }
    let ball: number | null = null;
    if (attrs.ball !== undefined) {
      if (/^\d{1,4}$/.test(attrs.ball) && Number(attrs.ball) <= 1000) ball = Number(attrs.ball);
      else err(line, "ball 0 dan 1000 gacha butun son bo'lishi kerak");
    }
    return { type, id, attrs, ball };
  };

  /** Attach a step to the current point; reports a step outside one. */
  const add = (step: ParsedStep) => {
    const first = stepIds.get(step.id);
    if (first !== undefined) {
      err(step.line, `takrorlangan qadam ID'si: ${step.id} (birinchisi ${first}-qatorda)`);
      return;
    }
    stepIds.set(step.id, step.line);
    const point = stages.at(-1)?.points.at(-1);
    if (point) point.steps.push(step);
    else err(step.line, `"${step.id}" qadami bo'lak (### Nom) ichida turishi kerak`);
  };

  let i = bodyFrom;
  while (i < lines.length) {
    const line = i + 1;
    const raw = lines[i]!;
    const t = raw.trim();
    i++;
    if (!t) continue;

    if (/^:::\s*\S/.test(raw)) {
      // Block: up to a line that is just ":::".
      const from = i;
      while (i < lines.length && lines[i]!.trim() !== ":::" && !/^:::\s*\S/.test(lines[i]!)) i++;
      const body = lines.slice(from, i);
      const closed = i < lines.length && lines[i]!.trim() === ":::";
      if (closed) i++;
      else err(line, "blok yopilmagan: oxirida yolg'iz ::: qatori bo'lishi kerak");
      const h = head(raw.slice(3), line, BLOCK_ATTRS, ":::");
      if (!h || !closed) continue;
      if (h.type === "matn") {
        const p = part(body, from + 1, "text");
        if (!p.text) warnings.push({ line, message: `"${h.id}" matni bo'sh` });
        if (p.text.length > 100_000) err(line, "matn ko'pi bilan 100 000 belgi");
        add({ id: h.id, line, kind: "text", body: p });
      } else {
        const test = parseTest(h, body, from + 1, line, err);
        if (test) add({ id: h.id, line, kind: "test", ref: null, ball: h.ball, test });
        else stepIds.set(h.id, line);
      }
      continue;
    }
    if (/^::\s/.test(raw)) {
      const h = head(raw.slice(2), line, LINE_ATTRS, "::");
      if (!h) continue;
      if (h.type === "video") {
        const id = h.attrs.url ? parseYouTubeId(h.attrs.url) : null;
        if (id) add({ id: h.id, line, kind: "video", url: youTubeWatchUrl(id) });
        else err(line, "url= YouTube havolasi bo'lishi kerak");
      } else if (!h.attrs.ref) {
        err(line, "ref=<external_id yoki kod> kerak");
      } else {
        const base = { id: h.id, line, ref: h.attrs.ref, ball: h.ball };
        add(h.type === "test" ? { ...base, kind: "test", test: null } : { ...base, kind: "problem" });
      }
      continue;
    }
    const stage = /^##\s+([1-9]\d{0,3})\.\s+(\S.*)$/.exec(raw);
    if (stage) {
      const number = Number(stage[1]);
      const twin = stages.find((s) => s.number === number);
      if (twin) err(line, `takrorlangan mavzu raqami: ${number} (birinchisi ${twin.line}-qatorda)`);
      stages.push({ number, title: cap(stage[2]!, line), line, points: [] });
      continue;
    }
    const point = /^###\s+(\S.*)$/.exec(raw);
    if (point) {
      const parent = stages.at(-1);
      if (parent) parent.points.push({ title: cap(point[1]!, line), line, steps: [] });
      else err(line, "bo'lak (###) mavzu (## 1. Nom) ichida turishi kerak");
      continue;
    }
    if (/^##(\s|$)/.test(raw)) {
      err(line, 'mavzu sarlavhasi "## 1. Nom" ko\'rinishida bo\'lishi kerak');
      continue;
    }
    // One message per run of stray lines.
    if (strayFrom !== line - 1) err(line, "blokdan tashqarida matn: uni ::: matn … ::: ichiga oling");
    strayFrom = line;
  }

  function cap(title: string, line: number): string {
    const s = title.trim();
    if (s.length > 200) err(line, "sarlavha ko'pi bilan 200 belgi");
    return s;
  }

  if (stages.length === 0) warnings.push({ line: null, message: "mavzu yo'q (## 1. Nom)" });
  if (stepIds.size > COURSE_LIMITS.maxStepsPerChapter) {
    errors.push({ line: null, message: `${stepIds.size} ta qadam bor, ko'pi bilan ${COURSE_LIMITS.maxStepsPerChapter} ta bo'lishi mumkin` });
  }
  return { data, stages, errors, warnings };
}

/** Question → options or `Javob:` → optional `Izoh:` up to the end. */
function parseTest(
  h: Head,
  body: string[],
  firstLine: number,
  headLine: number,
  err: (line: number, message: string) => void
): ParsedTest | null {
  let ok = true;
  const fail = (line: number, message: string) => {
    ok = false;
    err(line, message);
  };
  const upTo = (from: number, stop: (l: string) => boolean) => {
    let j = from;
    while (j < body.length && !stop(body[j]!)) j++;
    return j;
  };
  const marker = (l: string) => OPTION.test(l) || ANSWER.test(l) || EXPLANATION.test(l);

  let j = upTo(0, marker);
  const question = part(body.slice(0, j), firstLine, "test");
  const options: ParsedTest["options"] = [];
  let answers: string[] | null = null;
  let explanation: TextPart | null = null;
  let answerLine = headLine;
  while (j < body.length) {
    const l = body[j]!;
    const line = firstLine + j;
    if (EXPLANATION.test(l)) {
      explanation = part([l.replace(EXPLANATION, "").trimStart(), ...body.slice(j + 1)], line, "text");
      if (!explanation.text) explanation = null;
      break;
    }
    const opt = OPTION.exec(l);
    if (opt) {
      const to = upTo(j + 1, marker);
      options.push({
        ...part([l.slice(opt[0].length), ...body.slice(j + 1, to)], line, "test"),
        isCorrect: opt[1] !== " ",
      });
      j = to;
      continue;
    }
    // Javob:
    if (answers) fail(line, "Javob: ikki marta yozilgan (bir nechta javob ; bilan ajratiladi)");
    answerLine = line;
    answers = l
      .replace(ANSWER, "")
      .split(/(?<!\\);/)
      .map((a) => a.replace(/\\;/g, ";").trim())
      .filter(Boolean);
    if (answers.length === 0) fail(line, "Javob: bo'sh");
    const to = upTo(j + 1, marker);
    const extra = body.slice(j + 1, to).findIndex((x) => x.trim());
    if (extra >= 0) fail(line + 1 + extra, "Javob: dan keyin faqat Izoh: bo'lishi mumkin");
    j = to;
  }
  if (options.length && answers) fail(answerLine, "variantlar va Javob: birga yozilmaydi");
  else if (!options.length && !answers) fail(headLine, "testda variantlar ([ ] / [x]) yoki Javob: bo'lishi kerak");

  const { rejim, xatolik, daraja } = h.attrs;
  if (options.length && (rejim !== undefined || xatolik !== undefined)) {
    fail(headLine, "rejim va xatolik faqat Javob: li testga yoziladi");
  }
  if (rejim !== undefined && rejim !== "matn" && rejim !== "son") fail(headLine, "rejim matn yoki son bo'ladi");
  let tolerance: number | null = null;
  if (xatolik !== undefined) {
    if (rejim !== "son") fail(headLine, "xatolik faqat rejim=son bilan yoziladi");
    if (/^\d+(\.\d+)?(e-?\d+)?$/i.test(xatolik)) tolerance = Number(xatolik);
    else fail(headLine, "xatolik manfiy bo'lmagan son bo'lishi kerak (masalan 0.01)");
  }
  let level: number | null = null;
  if (daraja !== undefined) {
    const parsed = LEVEL.safeParse(daraja);
    if (parsed.success) level = parsed.data;
    else fail(headLine, "daraja 0 dan 5 gacha butun son bo'lishi kerak");
  }
  if (!ok) return null;
  return { body: question, options, answers, explanation, mode: rejim === "son" ? "number" : "text", tolerance, level };
}
