import type { Editor } from "@tiptap/react";

/**
 * One entry of the "/" menu and the block "turn into" menus.
 *
 * `run` receives the editor with the slash query ALREADY removed, so every
 * command acts on the block the caret is in.
 */
export interface BlockCommand {
  id: string;
  label: string;
  description?: string;
  group: string;
  /** Short glyph shown in the menu tile. */
  glyph: string;
  /** Markdown shortcut hint shown on the right, e.g. "##". */
  hint?: string;
  /** Extra search words (Uzbek + English). */
  keywords?: string[];
  run: (editor: Editor) => void;
}

function mathNode(type: "mathInline" | "mathDisplay") {
  return { type, attrs: { latex: "", justInserted: true } };
}

export const TEXT_COMMANDS: BlockCommand[] = [
  {
    id: "text",
    label: "Matn",
    description: "Oddiy paragraf",
    group: "Matn",
    glyph: "Aa",
    keywords: ["paragraf", "text", "matn"],
    run: (e) => e.chain().focus().setParagraph().run(),
  },
  {
    id: "h1",
    label: "Sarlavha 1",
    description: "Katta bo'lim sarlavhasi",
    group: "Matn",
    glyph: "H1",
    hint: "#",
    keywords: ["heading", "sarlavha", "title"],
    run: (e) => e.chain().focus().setHeading({ level: 1 }).run(),
  },
  {
    id: "h2",
    label: "Sarlavha 2",
    description: "O'rta sarlavha",
    group: "Matn",
    glyph: "H2",
    hint: "##",
    keywords: ["heading", "sarlavha"],
    run: (e) => e.chain().focus().setHeading({ level: 2 }).run(),
  },
  {
    id: "h3",
    label: "Sarlavha 3",
    description: "Kichik sarlavha",
    group: "Matn",
    glyph: "H3",
    hint: "###",
    keywords: ["heading", "sarlavha"],
    run: (e) => e.chain().focus().setHeading({ level: 3 }).run(),
  },
  {
    id: "bullet",
    label: "Belgili ro'yxat",
    description: "Nuqtali ro'yxat",
    group: "Matn",
    glyph: "•",
    hint: "-",
    keywords: ["list", "royxat", "bullet"],
    run: (e) => e.chain().focus().toggleBulletList().run(),
  },
  {
    id: "ordered",
    label: "Raqamli ro'yxat",
    description: "1, 2, 3 tartibda",
    group: "Matn",
    glyph: "1.",
    hint: "1.",
    keywords: ["list", "royxat", "number", "raqam"],
    run: (e) => e.chain().focus().toggleOrderedList().run(),
  },
  {
    id: "quote",
    label: "Izoh (iqtibos)",
    description: "Ajratib ko'rsatilgan eslatma",
    group: "Matn",
    glyph: "∴",
    hint: ">",
    keywords: ["quote", "callout", "izoh", "eslatma"],
    run: (e) => e.chain().focus().toggleBlockquote().run(),
  },
  {
    id: "table",
    label: "Jadval",
    description: "2 ustun, 3 qator",
    group: "Matn",
    glyph: "▦",
    keywords: ["table", "jadval"],
    run: (e) =>
      e.chain().focus().insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run(),
  },
  {
    id: "hr",
    label: "Ajratgich",
    description: "Gorizontal chiziq",
    group: "Matn",
    glyph: "—",
    hint: "---",
    keywords: ["divider", "hr", "chiziq", "ajratgich"],
    run: (e) => e.chain().focus().setHorizontalRule().run(),
  },
  {
    id: "code",
    label: "Kod bloki",
    description: "Monoshrift, formatlashsiz",
    group: "Matn",
    glyph: "{}",
    hint: "```",
    keywords: ["code", "kod"],
    run: (e) => e.chain().focus().toggleCodeBlock().run(),
  },
];

export const MATH_COMMANDS: BlockCommand[] = [
  {
    id: "math-inline",
    label: "Qator ichida formula",
    description: "Matn orasida LaTeX",
    group: "Matematika va media",
    glyph: "x",
    hint: "$",
    keywords: ["formula", "math", "latex", "inline"],
    run: (e) => e.chain().focus().insertContent(mathNode("mathInline")).run(),
  },
  {
    id: "math-display",
    label: "Formula bloki",
    description: "Markazlangan formula",
    group: "Matematika va media",
    glyph: "√x",
    hint: "$$",
    keywords: ["formula", "math", "latex", "display", "blok"],
    run: (e) => e.chain().focus().insertContent(mathNode("mathDisplay")).run(),
  },
];

/** Commands the block menu's "Turini o'zgartirish" offers. */
export const TURN_INTO = TEXT_COMMANDS.filter((c) =>
  ["text", "h1", "h2", "h3", "bullet", "ordered", "quote", "code"].includes(c.id)
);

/** Case/diacritic-insensitive match of a slash query against a command. */
/**
 * 3: a word of the label starts with the query; 2: a keyword does;
 * 1: the query appears anywhere. 0: no match.
 */
function matchScore(cmd: BlockCommand, query: string): number {
  const q = normalize(query);
  if (!q) return 1;
  const wordStarts = (s: string) => normalize(s).split(/[\s-]+/).some((w) => w.startsWith(q));
  if (wordStarts(cmd.label)) return 3;
  if ((cmd.keywords ?? []).some(wordStarts)) return 2;
  return [cmd.label, cmd.description ?? "", ...(cmd.keywords ?? [])].some((s) => normalize(s).includes(q))
    ? 1
    : 0;
}

/** Commands matching `query`, best matches first (stable within a score). */
export function rankCommands(cmds: BlockCommand[], query: string): BlockCommand[] {
  return cmds
    .map((cmd, i) => ({ cmd, i, score: matchScore(cmd, query) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((x) => x.cmd);
}

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ'ʻʼ‘’`]/g, "");
}

/** Which TURN_INTO entry describes the block the caret is in. */
export function currentBlockId(editor: Editor): string {
  if (editor.isActive("heading", { level: 1 })) return "h1";
  if (editor.isActive("heading", { level: 2 })) return "h2";
  if (editor.isActive("heading", { level: 3 })) return "h3";
  if (editor.isActive("bulletList")) return "bullet";
  if (editor.isActive("orderedList")) return "ordered";
  if (editor.isActive("blockquote")) return "quote";
  if (editor.isActive("codeBlock")) return "code";
  return "text";
}
