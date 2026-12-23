/**
 * Lesson text: markdown ⇄ TipTap JSON for the course editor.
 *
 * Unlike the problem editor's converters (a closed math-only grammar that
 * flattens everything else to plain text), these cover what lessons use:
 * headings, lists, quotes, bold / italic / strike / code, links, images
 * and formulas. Anything the visual editor can't hold (tables, code
 * blocks, HTML…) makes `toVisual` return null, and the block is then
 * edited as markdown — saving must never lose part of a lesson.
 */

import type { JSONContent } from "@tiptap/core";
import type { BlockContent, List, ListItem, Paragraph, PhrasingContent, Root, RootContent } from "mdast";
import { gfmToMarkdown } from "mdast-util-gfm";
import { mathToMarkdown } from "mdast-util-math";
import { toMarkdown } from "mdast-util-to-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath);
const parse = (md: string) => parser.parse(md) as Root;

class Unsupported extends Error {}

// ---- markdown → editor -----------------------------------------------------

type Mark = { type: string; attrs?: Record<string, unknown> };

function inline(nodes: readonly PhrasingContent[], marks: Mark[] = []): JSONContent[] {
  const withMark = (children: readonly PhrasingContent[], mark: Mark) => inline(children, [...marks, mark]);
  return nodes.flatMap((n): JSONContent[] => {
    switch (n.type) {
      case "text":
        return n.value ? [{ type: "text", text: n.value, ...(marks.length && { marks }) }] : [];
      case "strong":
        return withMark(n.children, { type: "bold" });
      case "emphasis":
        return withMark(n.children, { type: "italic" });
      case "delete":
        return withMark(n.children, { type: "strike" });
      case "link":
        if (n.title) throw new Unsupported("link title");
        return withMark(n.children, { type: "link", attrs: { href: n.url } });
      case "inlineCode":
        return [{ type: "text", text: n.value, marks: [...marks, { type: "code" }] }];
      case "break":
        return [{ type: "hardBreak" }];
      case "inlineMath":
        return [{ type: "mathInline", attrs: { latex: n.value }, ...(marks.length && { marks }) }];
      default:
        throw new Unsupported(n.type);
    }
  });
}

/** A paragraph that is only a `$$…$$` formula or only an image is a block of its own. */
function paragraph(node: Paragraph, md: string): JSONContent {
  const only = node.children.length === 1 ? node.children[0]! : null;
  if (only?.type === "image") {
    if (only.title) throw new Unsupported("image title");
    return { type: "image", attrs: { src: only.url, alt: only.alt ?? "" } };
  }
  if (only?.type === "inlineMath" && md.startsWith("$$", only.position?.start.offset)) {
    return { type: "mathDisplay", attrs: { latex: only.value } };
  }
  return { type: "paragraph", content: inline(node.children) };
}

function block(node: RootContent, md: string): JSONContent {
  switch (node.type) {
    case "paragraph":
      return paragraph(node, md);
    case "heading":
      return { type: "heading", attrs: { level: node.depth }, content: inline(node.children) };
    case "math":
      if (node.meta) throw new Unsupported("math meta");
      return { type: "mathDisplay", attrs: { latex: node.value } };
    case "thematicBreak":
      return { type: "horizontalRule" };
    case "blockquote":
      return { type: "blockquote", content: blocks(node.children, md) };
    case "list":
      return {
        type: node.ordered ? "orderedList" : "bulletList",
        ...(node.ordered && { attrs: { start: node.start ?? 1 } }),
        content: node.children.map((item) => {
          // Checkboxes, and items that don't start with text, have no visual form.
          if (typeof item.checked === "boolean") throw new Unsupported("task list");
          const content = blocks(item.children, md);
          if (content[0]?.type !== "paragraph") throw new Unsupported("list item");
          return { type: "listItem", content };
        }),
      };
    default:
      throw new Unsupported(node.type);
  }
}

const blocks = (nodes: readonly RootContent[], md: string): JSONContent[] =>
  nodes.length ? nodes.map((n) => block(n, md)) : [{ type: "paragraph" }];

// ---- editor → markdown -----------------------------------------------------

const sameMark = (a: Mark, b: Mark) => a.type === b.type && a.attrs?.href === b.attrs?.href;

/** Flat marked text → nested strong / emphasis / … nodes. */
function phrasing(nodes: readonly JSONContent[]): PhrasingContent[] {
  const out: PhrasingContent[] = [];
  for (let i = 0; i < nodes.length; ) {
    const node = nodes[i]!;
    const marks = ((node.marks ?? []) as Mark[]).filter((m) => m.type !== "code");
    if (marks.length === 0) {
      const code = node.marks?.some((m) => m.type === "code");
      if (node.type === "text") {
        out.push(code ? { type: "inlineCode", value: node.text ?? "" } : { type: "text", value: node.text ?? "" });
      } else if (node.type === "hardBreak") out.push({ type: "break" });
      else if (node.type === "mathInline" && String(node.attrs?.latex ?? "").trim()) {
        out.push({ type: "inlineMath", value: String(node.attrs!.latex) });
      }
      i++;
      continue;
    }
    // The mark that spans the most neighbours goes outside.
    const run = (m: Mark) => {
      let j = i;
      while (j < nodes.length && nodes[j]!.marks?.some((x) => sameMark(x as Mark, m))) j++;
      return j;
    };
    const outer = marks.reduce((best, m) => (run(m) > run(best) ? m : best));
    const end = run(outer);
    const children = phrasing(
      nodes.slice(i, end).map((n) => ({ ...n, marks: n.marks?.filter((m) => !sameMark(m as Mark, outer)) }))
    );
    // "**so'z **" isn't bold in markdown: edge spaces go outside the mark.
    const [head, tail] = [children[0], children.at(-1)];
    const lead = head?.type === "text" ? head.value.slice(0, head.value.length - head.value.trimStart().length) : "";
    if (lead && head?.type === "text") head.value = head.value.trimStart();
    const trail = tail?.type === "text" ? tail.value.slice(tail.value.trimEnd().length) : "";
    if (trail && tail?.type === "text") tail.value = tail.value.trimEnd();
    if (lead) out.push({ type: "text", value: lead });
    if (children.every((c) => c.type === "text" && !c.value)) {
      // nothing but spaces was marked
    } else if (outer.type === "link") out.push({ type: "link", url: String(outer.attrs?.href ?? ""), children });
    else {
      const type = outer.type === "bold" ? "strong" : outer.type === "italic" ? "emphasis" : "delete";
      out.push({ type, children } as PhrasingContent);
    }
    if (trail) out.push({ type: "text", value: trail });
    i = end;
  }
  return out;
}

/** The text of a whole paragraph / heading. */
function line(nodes: readonly JSONContent[]): PhrasingContent[] {
  const out: PhrasingContent[] = [];
  for (const n of phrasing(nodes)) {
    const last = out.at(-1);
    if (n.type === "text" && last?.type === "text") last.value += n.value;
    else out.push(n);
  }
  // Spaces at the edges mean nothing, and would be written as `&#x20;`.
  const first = out[0];
  if (first?.type === "text") first.value = first.value.trimStart();
  const last = out.at(-1);
  if (last?.type === "text") last.value = last.value.trimEnd();
  return out.filter((n) => n.type !== "text" || n.value !== "");
}

function toMdast(nodes: readonly JSONContent[]): RootContent[] {
  return nodes.flatMap((n): RootContent[] => {
    switch (n.type) {
      case "paragraph": {
        const children = line(n.content ?? []);
        return children.length ? [{ type: "paragraph", children }] : [];
      }
      case "heading": {
        const children = line(n.content ?? []);
        return children.length ? [{ type: "heading", depth: n.attrs?.level ?? 2, children }] : [];
      }
      case "mathDisplay": {
        const value = String(n.attrs?.latex ?? "");
        return value.trim() ? [{ type: "math", value }] : [];
      }
      case "image":
        return [
          {
            type: "paragraph",
            children: [{ type: "image", url: String(n.attrs?.src ?? ""), alt: String(n.attrs?.alt ?? "") }],
          },
        ];
      case "horizontalRule":
        return [{ type: "thematicBreak" }];
      case "blockquote": {
        const children = toMdast(n.content ?? []) as BlockContent[];
        return children.length ? [{ type: "blockquote", children }] : [];
      }
      case "bulletList":
      case "orderedList": {
        const items = (n.content ?? []).flatMap((li): ListItem[] => {
          const children = toMdast(li.content ?? []) as BlockContent[];
          return children.length ? [{ type: "listItem", spread: false, children }] : [];
        });
        if (items.length === 0) return [];
        const ordered = n.type === "orderedList";
        const list: List = { type: "list", ordered, spread: false, children: items };
        if (ordered) list.start = Number(n.attrs?.start ?? 1);
        return [list];
      }
      default:
        return [];
    }
  });
}

export function docToMarkdown(doc: JSONContent): string {
  return toMarkdown(
    { type: "root", children: toMdast(doc.content ?? []) },
    { bullet: "-", rule: "-", listItemIndent: "one", extensions: [gfmToMarkdown(), mathToMarkdown()] }
  ).trimEnd();
}

// ---- nothing lost ----------------------------------------------------------

/** What a reader sees of a document: no positions, one form for display formulas. */
function meaning(md: string): string {
  const strip = (n: unknown): unknown => {
    if (Array.isArray(n)) return n.map(strip);
    if (typeof n !== "object" || n === null) return n;
    const node = n as Record<string, unknown>;
    if (node.type === "math" || node.type === "inlineMath") return { math: node.value, block: node.type === "math" };
    if (node.type === "paragraph") {
      const p = paragraphMath(node as unknown as Paragraph, md);
      if (p !== null) return { math: p, block: true };
    }
    return Object.fromEntries(
      Object.entries(node)
        .filter(([k, v]) => !["position", "spread", "data"].includes(k) && v !== null && v !== undefined)
        .map(([k, v]) => [k, strip(v)])
    );
  };
  return JSON.stringify(strip(parse(md)));
}

function paragraphMath(node: Paragraph, md: string): string | null {
  const only = node.children.length === 1 ? node.children[0]! : null;
  return only?.type === "inlineMath" && md.startsWith("$$", only.position?.start.offset) ? only.value : null;
}

/** The visual editor's document, or null when it couldn't hold this text whole. */
export function toVisual(md: string): JSONContent | null {
  try {
    const doc: JSONContent = { type: "doc", content: blocks(parse(md).children, md) };
    return meaning(docToMarkdown(doc)) === meaning(md) ? doc : null;
  } catch (e) {
    if (e instanceof Unsupported) return null;
    throw e;
  }
}
