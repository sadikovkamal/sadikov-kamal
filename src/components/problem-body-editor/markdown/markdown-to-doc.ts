/**
 * markdownToDoc — body_md → ProseMirror/TipTap JSON document.
 *
 * Parses with the SAME tokenizer family the canonical renderer uses
 * (`remark-parse` + `remark-gfm` + `remark-math`) so math, tables and
 * strikethrough boundaries are identical, then walks the mdast into the
 * editor's document grammar:
 *
 *   doc        → block+
 *   block      → paragraph | heading | bulletList | orderedList | blockquote
 *              | codeBlock | horizontalRule | table | mathDisplay | image
 *   paragraph  → (text[marks] | mathInline | hardBreak)*
 *   marks      → bold | italic | strike | code | link
 *
 * Anything outside the grammar (raw HTML, footnotes, definitions…) falls back
 * to its text content, so a surprise never throws and no words are lost.
 *
 * ── CRITICAL (Phase 0 spike) ───────────────────────────────────────────────
 * remark-math v6 parses a SINGLE-LINE `$$...$$` block (the common corpus form)
 * as an `inlineMath` node, NOT a block `math` node. So inline-vs-display is
 * decided by the SOURCE DELIMITER (`$$` → display, `$` → inline), read from the
 * original source via the node's `position`, NOT by the mdast node type.
 * ───────────────────────────────────────────────────────────────────────────
 */

import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { toString as mdastToString } from "mdast-util-to-string";
import type { JSONContent } from "@tiptap/core";
import type {
  Root,
  RootContent,
  PhrasingContent,
  Paragraph as MdParagraph,
  Image as MdImage,
  List as MdList,
  ListItem as MdListItem,
  Table as MdTable,
} from "mdast";
import type { InlineMath as MdInlineMath } from "mdast-util-math";

const processor = unified().use(remarkParse).use(remarkGfm).use(remarkMath);

type Mark = { type: string; attrs?: Record<string, unknown> };

/** Convert a body_md string to a TipTap-compatible JSON document. */
export function markdownToDoc(md: string): JSONContent {
  const tree = processor.parse(md) as Root;
  const blocks = convertBlocks(tree.children, md);
  return { type: "doc", content: blocks };
}

/** Convert a run of mdast block nodes; always returns at least one block. */
function convertBlocks(nodes: RootContent[], src: string): JSONContent[] {
  const out: JSONContent[] = [];
  for (const child of nodes) appendBlock(child, src, out);
  // ProseMirror requires at least one block wherever content is `block+`.
  if (out.length === 0) out.push({ type: "paragraph" });
  return out;
}

/** Append the JSON block(s) produced by one mdast block node. */
function appendBlock(node: RootContent, src: string, out: JSONContent[]): void {
  switch (node.type) {
    case "paragraph":
      appendParagraph(node, src, out);
      return;
    case "heading": {
      const content = inlineContent(node.children, src, []);
      out.push(
        content.length > 0
          ? { type: "heading", attrs: { level: Math.min(node.depth, 3) }, content }
          : { type: "heading", attrs: { level: Math.min(node.depth, 3) } }
      );
      return;
    }
    case "math":
      // Block math from remark-math (multi-line `$$...$$`).
      out.push({ type: "mathDisplay", attrs: { latex: node.value } });
      return;
    case "image":
      out.push(imageNode(node));
      return;
    case "list":
      out.push(listNode(node, src));
      return;
    case "blockquote":
      out.push({
        type: "blockquote",
        content: convertBlocks(node.children as RootContent[], src),
      });
      return;
    case "code":
      out.push(
        node.value.length > 0
          ? {
              type: "codeBlock",
              attrs: { language: node.lang ?? null },
              content: [{ type: "text", text: node.value }],
            }
          : { type: "codeBlock", attrs: { language: node.lang ?? null } }
      );
      return;
    case "thematicBreak":
      out.push({ type: "horizontalRule" });
      return;
    case "table":
      out.push(tableNode(node, src));
      return;
    default: {
      // Defensive fallback: any other block becomes a plain paragraph carrying
      // its text content, so nothing is lost and nothing throws.
      const text = mdastToString(node);
      out.push(
        text.length > 0
          ? { type: "paragraph", content: [{ type: "text", text }] }
          : { type: "paragraph" }
      );
    }
  }
}

function listNode(node: MdList, src: string): JSONContent {
  // `spread` (loose list) renders each item's text inside <p>; keep it so a
  // round-trip renders identically.
  const tight = !(node.spread || node.children.some((li) => li.spread));
  const items = node.children.map((li) => listItemNode(li, src));
  return node.ordered
    ? { type: "orderedList", attrs: { start: node.start ?? 1, tight }, content: items }
    : { type: "bulletList", attrs: { tight }, content: items };
}

function listItemNode(node: MdListItem, src: string): JSONContent {
  const blocks = convertBlocks(node.children as RootContent[], src);
  // A list item must start with a paragraph in the editor schema.
  if (blocks[0]?.type !== "paragraph") blocks.unshift({ type: "paragraph" });
  return { type: "listItem", content: blocks };
}

function tableNode(node: MdTable, src: string): JSONContent {
  const rows = node.children.map((row, ri) => ({
    type: "tableRow",
    content: row.children.map((cell) => {
      const content = inlineContent(cell.children, src, []);
      return {
        type: ri === 0 ? "tableHeader" : "tableCell",
        content: [content.length > 0 ? { type: "paragraph", content } : { type: "paragraph" }],
      };
    }),
  }));
  return { type: "table", content: rows };
}

/**
 * Walk a paragraph's phrasing children into inline JSON, applying the
 * promotion rule: a standalone image or `$$…$$` display formula becomes its
 * own top-level block; surrounding text stays in paragraphs.
 */
function appendParagraph(node: MdParagraph, src: string, out: JSONContent[]): void {
  let inline: JSONContent[] = [];

  const flushParagraph = () => {
    // Trim hard breaks left dangling at either edge by a promotion.
    while (inline[0]?.type === "hardBreak") inline.shift();
    while (inline[inline.length - 1]?.type === "hardBreak") inline.pop();
    const meaningful = inline.some(
      (n) => n.type !== "text" || (n.text ?? "").trim().length > 0
    );
    if (meaningful) out.push({ type: "paragraph", content: inline });
    inline = [];
  };

  for (const child of node.children) {
    if (child.type === "image") {
      flushParagraph();
      out.push(imageNode(child));
      continue;
    }
    if (child.type === "inlineMath" && isDisplayDelimited(child, src)) {
      // Display math is a BLOCK node; promote it out like an image.
      flushParagraph();
      out.push({ type: "mathDisplay", attrs: { latex: child.value } });
      continue;
    }
    inline.push(...inlineContent([child], src, []));
  }

  flushParagraph();
}

/** Map phrasing nodes to inline JSON, carrying the active marks down. */
function inlineContent(nodes: PhrasingContent[], src: string, marks: Mark[]): JSONContent[] {
  const out: JSONContent[] = [];
  const withMarks = (n: JSONContent): JSONContent =>
    marks.length > 0 ? { ...n, marks: marks.map((m) => ({ ...m })) } : n;

  for (const node of nodes) {
    switch (node.type) {
      case "text":
        if (node.value.length > 0) pushText(out, withMarks({ type: "text", text: node.value }));
        break;
      case "inlineMath":
        // Inside headings/cells there is no block to promote to: a single-line
        // `$$x$$` renders inline anyway, so an inline node is render-equal.
        out.push({ type: "mathInline", attrs: { latex: node.value } });
        break;
      case "strong":
        out.push(...inlineContent(node.children, src, addMark(marks, { type: "bold" })));
        break;
      case "emphasis":
        out.push(...inlineContent(node.children, src, addMark(marks, { type: "italic" })));
        break;
      case "delete":
        out.push(...inlineContent(node.children, src, addMark(marks, { type: "strike" })));
        break;
      case "inlineCode":
        if (node.value.length > 0) {
          // The code mark excludes every other mark in the editor schema.
          pushText(out, { type: "text", text: node.value, marks: [{ type: "code" }] });
        }
        break;
      case "link":
        out.push(
          ...inlineContent(
            node.children,
            src,
            addMark(marks, { type: "link", attrs: { href: node.url, title: node.title ?? null } })
          )
        );
        break;
      case "break":
        out.push({ type: "hardBreak" });
        break;
      case "image":
        // An image inside a heading/cell cannot become a block here; keep alt.
        if (node.alt) pushText(out, withMarks({ type: "text", text: node.alt }));
        break;
      default: {
        const text = mdastToString(node);
        if (text.length > 0) pushText(out, withMarks({ type: "text", text }));
      }
    }
  }
  return out;
}

function addMark(marks: Mark[], mark: Mark): Mark[] {
  return marks.some((m) => m.type === mark.type) ? marks : [...marks, mark];
}

/** Push a text node, merging with the previous one when marks are equal. */
function pushText(out: JSONContent[], node: JSONContent): void {
  const prev = out[out.length - 1];
  if (prev && prev.type === "text" && JSON.stringify(prev.marks ?? []) === JSON.stringify(node.marks ?? [])) {
    prev.text = (prev.text ?? "") + (node.text ?? "");
    return;
  }
  out.push(node);
}

/**
 * Inspect the original source span of an `inlineMath` node to determine whether
 * the author used `$$` (display) or `$` (inline) delimiters.
 */
function isDisplayDelimited(node: MdInlineMath, src: string): boolean {
  const pos = node.position;
  if (!pos || pos.start.offset == null || pos.end.offset == null) return false;
  return src.slice(pos.start.offset, pos.end.offset).startsWith("$$");
}

/** Build an `image` block node from an mdast image. */
function imageNode(node: MdImage): JSONContent {
  return { type: "image", attrs: { src: node.url ?? "", alt: node.alt ?? "" } };
}
