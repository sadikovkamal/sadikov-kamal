/**
 * The editor schema — a Notion-style block editor that still round-trips
 * losslessly through markdown (see ../markdown).
 *
 *   doc        → block+
 *   block      → paragraph | heading(1–3) | bulletList | orderedList
 *              | blockquote | codeBlock | horizontalRule | table
 *              | mathDisplay | image
 *   inline     → text (bold, italic, strike, code, link) | mathInline | hardBreak
 *
 * Every node and mark here has a markdown form that MarkdownPreview, the
 * Telegram Mini App and the DOCX exporter already render, so richer bodies
 * stay portable. Underline is deliberately left out: markdown has no syntax
 * for it. Table cells hold a single paragraph, matching GFM pipe tables.
 */

import { Extension } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extensions";
import type { MathfieldElement } from "mathlive";

import { MathInline } from "./math-inline";
import { MathDisplay } from "./math-display";
import { ImageNode } from "./image";
import { BlockKeys } from "./block-keys";

/**
 * Per-editor registry of the currently-focused MathLive field. The math
 * node-view writes it on focus; the formula toolbar reads it so a tool click
 * inserts INTO the open formula instead of creating a new node. Lives in
 * `editor.storage.activeMathfield` so both sides reach it through the shared
 * editor instance (TipTap React node-views don't share React context).
 */
export interface ActiveMathfieldStorage {
  field: MathfieldElement | null;
}

export const ActiveMathfield = Extension.create<
  Record<string, never>,
  ActiveMathfieldStorage
>({
  name: "activeMathfield",
  addStorage() {
    return { field: null };
  },
});

/** Remember whether a list is tight or loose so it re-renders identically. */
const ListTightness = Extension.create({
  name: "listTightness",
  addGlobalAttributes() {
    return [
      {
        types: ["bulletList", "orderedList"],
        attributes: {
          tight: { default: true, rendered: false },
        },
      },
    ];
  },
});

const CellParagraph = { content: "paragraph" } as const;

export const editorExtensions = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    underline: false,
    link: {
      openOnClick: false,
      autolink: true,
      defaultProtocol: "https",
      HTMLAttributes: { rel: "noopener noreferrer nofollow", target: null },
    },
    codeBlock: { HTMLAttributes: { class: "pbe-code" } },
    trailingNode: { node: "paragraph" },
  }),
  Table.configure({ resizable: false, HTMLAttributes: { class: "pbe-table" } }),
  TableRow,
  TableHeader.extend(CellParagraph),
  TableCell.extend(CellParagraph),
  ListTightness,
  MathInline,
  MathDisplay,
  ImageNode,
  Placeholder.configure({
    includeChildren: false,
    showOnlyCurrent: true,
    placeholder: ({ node }) => {
      if (node.type.name === "heading") return `Sarlavha ${node.attrs.level}`;
      return "Yozing yoki buyruqlar uchun “/” bosing…";
    },
  }),
  ActiveMathfield,
  BlockKeys,
];
