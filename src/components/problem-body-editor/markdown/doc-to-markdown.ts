/**
 * docToMarkdown — ProseMirror/TipTap JSON document → body_md.
 *
 * We control every node type in the grammar, so a hand-written serializer is
 * the most predictable choice (a generic md stringifier may reflow or escape
 * unexpectedly). Escaping is explicit (see ./escape).
 *
 * Blocks:
 *   paragraph      → inline children
 *   heading        → `#`×level + space + inline
 *   bulletList     → `- item` (tight lists joined by `\n`, loose by `\n\n`)
 *   orderedList    → `1. item` (honours `start`)
 *   blockquote     → children prefixed with `> `
 *   codeBlock      → fenced ``` block with language
 *   horizontalRule → `---`
 *   table          → GFM pipe table (first row is the header)
 *   mathDisplay    → `$$latex$$` (single line — see note below)
 *   image          → `![alt](src)`
 * Inline:
 *   text + marks   → `**bold**`, `*italic*`, `~~strike~~`, `` `code` ``, `[x](href)`
 *   mathInline     → `$latex$` (latex verbatim)
 *   hardBreak      → backslash + newline
 *
 * ── Why single-line `$$...$$` for display math (Phase 0 spike) ──────────────
 * remark-math renders a single-line `$$x$$` as INLINE KaTeX, but a multi-line
 * `$$\nx\n$$` as DISPLAY KaTeX. The corpus authors display math exclusively as
 * single-line `$$...$$`, so we EMIT that form to keep render-equivalence.
 * markdownToDoc promotes it back to a `mathDisplay` block by its delimiter.
 * ───────────────────────────────────────────────────────────────────────────
 *
 * The document ends WITHOUT a trailing newline. An empty document → `""`.
 */

import type { JSONContent } from "@tiptap/core";
import { escapeLineStart, escapeMarkdownText } from "./escape";

/** Convert a TipTap JSON document back to a body_md string. */
export function docToMarkdown(doc: JSONContent): string {
  return serializeBlocks(doc.content ?? [], "\n\n");
}

/** Serialize sibling blocks, separating adjacent lists so they don't merge. */
function serializeBlocks(blocks: JSONContent[], sep: string): string {
  const parts: string[] = [];
  let prevType: string | undefined;
  let bulletAlt = false;
  let orderedAlt = false;
  for (const block of blocks) {
    // Two lists of the same kind back to back would re-parse as ONE list;
    // switching the marker character starts a new list in CommonMark.
    if (block.type === "bulletList") bulletAlt = prevType === "bulletList" ? !bulletAlt : false;
    if (block.type === "orderedList") orderedAlt = prevType === "orderedList" ? !orderedAlt : false;
    const s = serializeBlock(block, { bulletAlt, orderedAlt });
    if (s !== null) {
      parts.push(s);
      prevType = block.type;
    }
  }
  return parts.join(sep);
}

interface BlockCtx {
  bulletAlt: boolean;
  orderedAlt: boolean;
}

/** Serialize one block node; returns null for blocks that emit nothing. */
function serializeBlock(node: JSONContent, ctx: BlockCtx): string | null {
  switch (node.type) {
    case "paragraph": {
      const text = serializeInline(node.content ?? []);
      // Drop a truly empty paragraph rather than emitting a blank block, which
      // would otherwise survive a re-parse as nothing and break stability.
      return text.length > 0 ? text : null;
    }
    case "heading": {
      const text = serializeInline(node.content ?? [], { inHeading: true });
      if (text.length === 0) return null;
      const level = Math.min(Math.max(Number(node.attrs?.level ?? 1), 1), 3);
      return `${"#".repeat(level)} ${text}`;
    }
    case "mathDisplay": {
      const latex = String(node.attrs?.latex ?? "");
      // Never emit a bare `$$` for an empty formula — it would re-parse as a
      // display delimiter and corrupt the surrounding text. Drop empties.
      if (latex.trim() === "") return null;
      return `$$${latex}$$`;
    }
    case "image": {
      const src = String(node.attrs?.src ?? "");
      const alt = String(node.attrs?.alt ?? "");
      return `![${escapeMarkdownText(alt)}](${linkDestination(src)})`;
    }
    case "bulletList":
    case "orderedList":
      return serializeList(node, ctx);
    case "blockquote": {
      const inner = serializeBlocks(node.content ?? [], "\n\n");
      if (inner.length === 0) return null;
      return inner
        .split("\n")
        .map((line) => (line.length > 0 ? `> ${line}` : ">"))
        .join("\n");
    }
    case "codeBlock": {
      const text = (node.content ?? []).map((c) => c.text ?? "").join("");
      const longest = Math.max(2, ...Array.from(text.matchAll(/`+/g), (m) => m[0].length));
      const fence = "`".repeat(longest + 1);
      const lang = node.attrs?.language ? String(node.attrs.language) : "";
      return `${fence}${lang}\n${text}\n${fence}`;
    }
    case "horizontalRule":
      return "---";
    case "table":
      return serializeTable(node);
    default:
      return null;
  }
}

function serializeList(node: JSONContent, ctx: BlockCtx): string | null {
  const ordered = node.type === "orderedList";
  const tight = node.attrs?.tight !== false;
  const start = Number(node.attrs?.start ?? 1) || 1;
  const items: string[] = [];
  (node.content ?? []).forEach((item, i) => {
    const marker = ordered
      ? `${start + i}${ctx.orderedAlt ? ")" : "."} `
      : `${ctx.bulletAlt ? "*" : "-"} `;
    const indent = " ".repeat(marker.length);
    const body = serializeBlocks(item.content ?? [], tight ? "\n" : "\n\n");
    const lines = body.length > 0 ? body.split("\n") : [""];
    items.push(
      lines
        .map((line, li) =>
          li === 0 ? (marker + line).trimEnd() : line.length > 0 ? indent + line : ""
        )
        .join("\n")
    );
  });
  if (items.length === 0) return null;
  return items.join(tight ? "\n" : "\n\n");
}

function serializeTable(node: JSONContent): string | null {
  const rows = (node.content ?? []).map((row) =>
    (row.content ?? []).map((cell) =>
      (cell.content ?? [])
        .map((p) => serializeInline(p.content ?? [], { inTable: true }))
        .join(" ")
        .trim()
    )
  );
  if (rows.length === 0) return null;
  const cols = Math.max(1, ...rows.map((r) => r.length));
  const line = (cells: string[]) =>
    `| ${Array.from({ length: cols }, (_, i) => cells[i] ?? "").join(" | ")} |`;
  const out = [line(rows[0]!), `| ${Array.from({ length: cols }, () => "---").join(" | ")} |`];
  for (const r of rows.slice(1)) out.push(line(r));
  return out.join("\n");
}

// ── Inline ─────────────────────────────────────────────────────────────────

const MARK_ORDER = ["link", "bold", "italic", "strike"] as const;
type MarkKey = string; // "bold" | "italic" | "strike" | `link:<href>`

interface InlineOpts {
  inTable?: boolean;
  inHeading?: boolean;
}

/** Ordered list of mark keys for a text node (code handled separately). */
function markKeys(node: JSONContent): MarkKey[] {
  const marks = node.marks ?? [];
  const keys: MarkKey[] = [];
  for (const type of MARK_ORDER) {
    const m = marks.find((x) => x.type === type);
    if (!m) continue;
    keys.push(type === "link" ? `link:${JSON.stringify([m.attrs?.href ?? "", m.attrs?.title ?? null])}` : type);
  }
  return keys;
}

function openDelim(key: MarkKey): string {
  if (key.startsWith("link:")) return "[";
  return key === "bold" ? "**" : key === "italic" ? "*" : "~~";
}

function closeDelim(key: MarkKey): string {
  if (key.startsWith("link:")) {
    const [href, title] = JSON.parse(key.slice(5)) as [string, string | null];
    const t = title ? ` "${title.replace(/"/g, '\\"')}"` : "";
    return `](${linkDestination(href)}${t})`;
  }
  return openDelim(key);
}

function linkDestination(href: string): string {
  return /[\s()<>]/.test(href) ? `<${href.replace(/[<>]/g, encodeURIComponent)}>` : href;
}

/** Wrap inline code in a backtick fence longer than any run inside it. */
function codeSpan(text: string): string {
  const longest = Math.max(0, ...Array.from(text.matchAll(/`+/g), (m) => m[0].length));
  const fence = "`".repeat(longest + 1);
  const pad = text.startsWith("`") || text.endsWith("`") || /^ .* $/.test(text) ? " " : "";
  return `${fence}${pad}${text}${pad}${fence}`;
}

/** Concatenate inline children into a markdown string. */
function serializeInline(nodes: JSONContent[], opts: InlineOpts = {}): string {
  let out = "";
  let open: MarkKey[] = [];
  let pendingWs = ""; // trailing whitespace held back until marks close
  let atLineStart = true;

  const transition = (target: MarkKey[]) => {
    let i = 0;
    while (i < open.length && i < target.length && open[i] === target[i]) i++;
    for (let j = open.length - 1; j >= i; j--) out += closeDelim(open[j]!);
    open = open.slice(0, i);
    return i;
  };
  const emitText = (raw: string) => {
    let s = escapeMarkdownText(raw);
    if (opts.inTable) s = s.replace(/\|/g, "\\|");
    if (atLineStart) s = escapeLineStart(s);
    out += s;
    if (raw.trim().length > 0) atLineStart = false;
  };

  for (const node of nodes) {
    if (node.type === "text") {
      const text = node.text ?? "";
      const isCode = (node.marks ?? []).some((m) => m.type === "code");
      const target = isCode ? [] : markKeys(node);
      const lead = /^\s*/.exec(text)![0];
      const core = text.slice(lead.length).trimEnd();
      const trail = text.slice(lead.length + core.length);

      if (core.length === 0) {
        // Whitespace only: keep the current marks open, defer the space.
        pendingWs += text;
        continue;
      }
      const keep = transition(target);
      out += pendingWs;
      pendingWs = "";
      emitText(lead);
      for (const key of target.slice(keep)) {
        out += openDelim(key);
        open.push(key);
      }
      if (isCode) {
        out += codeSpan(opts.inTable ? core.replace(/\|/g, "\\|") : core);
        atLineStart = false;
      } else {
        emitText(core);
      }
      pendingWs = trail;
      continue;
    }

    // Non-text inline nodes carry no marks: close everything first.
    transition([]);
    out += pendingWs;
    pendingWs = "";
    switch (node.type) {
      case "mathInline": {
        const latex = String(node.attrs?.latex ?? "");
        // Skip empty inline formulas — a bare `$$` would re-parse wrongly.
        if (latex.trim() !== "") {
          out += `$${opts.inTable ? latex.replace(/\|/g, "\\|") : latex}$`;
          atLineStart = false;
        }
        break;
      }
      case "hardBreak":
        if (opts.inTable || opts.inHeading) {
          out += " ";
        } else {
          out += "\\\n";
          atLineStart = true;
        }
        break;
      default:
        break;
    }
  }
  transition([]);
  out += pendingWs;
  // A trailing hard break would leave a dangling backslash line.
  return out.replace(/\\\n$/, "").trimEnd();
}
