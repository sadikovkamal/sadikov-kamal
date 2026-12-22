/**
 * Data → text files of the course ZIP: the inverse of parse-chapter.ts.
 * Pure module. Reading back what this writes gives the same data.
 */
import { DEFAULT_BALL, escapeLines, normText, type ChapterData, type CourseData, type EscapeScope, type ProgramData } from "./format";

export type OutStep = { id: string } & (
  | { kind: "text"; bodyMd: string }
  | { kind: "video"; url: string }
  | { kind: "problem" | "ref-test"; ref: string; ball: number | null }
  | {
      kind: "test";
      ball: number | null;
      bodyMd: string;
      explanationMd: string | null;
      /** Written as `daraja=` when set. */
      level: number | null;
      options: { bodyMd: string; isCorrect: boolean }[] | null;
      answers: { texts: string[]; mode: "text" | "number"; tolerance: number | null } | null;
    }
);
export interface OutStage {
  number: number;
  title: string;
  points: { title: string; steps: OutStep[] }[];
}

/** A YAML scalar: plain when that is unambiguous, else double-quoted. */
function scalar(v: string): string {
  const plain = /^[\p{L}\d]/u.test(v) && !/: |:$| #|[\n\r\t]|\s$/.test(v);
  return plain ? v : JSON.stringify(v);
}
const field = (key: string, v: string | number | boolean | null | undefined) =>
  v === null || v === undefined || v === "" ? [] : [`${key}: ${typeof v === "string" ? scalar(v) : v}`];
const listField = (key: string, v: string[]) => (v.length ? [`${key}: [${v.join(", ")}]`] : []);

export function programsFile(programs: ProgramData[]): string {
  return programs
    .map((p) => {
      const lines = [
        ...field("id", p.id),
        ...field("order", p.order),
        ...field("title", p.title),
        ...field("grade", p.grade),
        ...field("requires", p.requires),
        ...field("outcome", p.outcome),
      ];
      return `- ${lines.join("\n  ")}\n`;
    })
    .join("\n");
}

export function courseFile(c: CourseData, descriptionMd: string): string {
  const head = [
    ...field("id", c.id),
    ...field("program", c.program),
    ...field("order", c.order),
    ...field("title", c.title),
    ...field("outcome", c.outcome),
    ...listField("requires", c.requires),
  ];
  const body = normText(descriptionMd);
  return `---\n${head.join("\n")}\n---\n${body ? `\n${body}\n` : ""}`;
}

const block = (head: string, body: string) => `::: ${head}\n${body ? `${body}\n` : ""}:::`;
const esc = (md: string, scope: EscapeScope) => escapeLines(normText(md), scope);

function stepText(s: OutStep): string {
  if (s.kind === "text") return block(`matn ${s.id}`, esc(s.bodyMd, "text"));
  if (s.kind === "video") return `:: video ${s.id} url=${s.url}`;
  const kind = s.kind === "problem" ? "problem" : "test";
  const ball = s.ball !== null && s.ball !== DEFAULT_BALL[kind] ? ` ball=${s.ball}` : "";
  if (s.kind !== "test") return `:: ${kind === "problem" ? "masala" : "test"} ${s.id} ref=${s.ref}${ball}`;

  const attrs = [
    s.answers?.mode === "number" ? " rejim=son" : "",
    ball,
    s.answers && s.answers.tolerance !== null ? ` xatolik=${s.answers.tolerance}` : "",
    s.level !== null ? ` daraja=${s.level}` : "",
  ].join("");
  const parts = [esc(s.bodyMd, "test")];
  if (s.options) parts.push(s.options.map((o) => `[${o.isCorrect ? "x" : " "}] ${esc(o.bodyMd, "test")}`).join("\n"));
  const tail = [
    ...(s.answers ? [`Javob: ${s.answers.texts.map((t) => t.replace(/;/g, "\\;")).join("; ")}`] : []),
    ...(s.explanationMd ? [`Izoh: ${esc(s.explanationMd, "text")}`] : []),
  ].join("\n");
  if (tail) parts.push(tail);
  return block(`test ${s.id}${attrs}`, parts.join("\n\n"));
}

const oneLine = (title: string) => title.trim().replace(/\s+/g, " ");

export function chapterFile(d: ChapterData, stages: OutStage[]): string {
  const head = [
    ...field("id", d.id),
    ...field("order", d.order),
    ...field("title", d.title),
    ...field("outcome", d.outcome),
    ...field("optional", d.optional),
    ...listField("topics", d.topics),
    ...field("level", d.level),
  ];
  const body = stages.flatMap((st) => [
    `## ${st.number}. ${oneLine(st.title)}`,
    ...st.points.flatMap((p) => [`### ${oneLine(p.title)}`, ...p.steps.map(stepText)]),
  ]);
  return `---\n${head.join("\n")}\n---\n${body.length ? `\n${body.join("\n\n")}\n` : ""}`;
}
