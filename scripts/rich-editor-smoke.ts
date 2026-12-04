// Rich-block smoke test for the Notion-style editor's markdown I/O.
//
// For every sample (headings, lists, quotes, tables, code, marks, links,
// hard breaks, tricky escapes):
//   • the parsed document is VALID against the real editor schema;
//   • md → doc → md2 → doc2 is stable (doc2 deep-equals doc);
//   • md and md2 render to the same HTML through MarkdownPreview.
//
// Run: npx tsx scripts/rich-editor-smoke.ts

import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getSchema } from "@tiptap/core";
import { Node as PMNode } from "@tiptap/pm/model";
import { MarkdownPreview } from "../src/components/markdown-preview";
import { markdownToDoc } from "../src/components/problem-body-editor/markdown/markdown-to-doc";
import { docToMarkdown } from "../src/components/problem-body-editor/markdown/doc-to-markdown";

const SAMPLES: Record<string, string> = {
  headings: "# Kvadrat tenglamalar\n\n## Ta'rif\n\n### $D$ ning ishorasi",
  marks: "Bu **qalin**, *kursiv*, ~~chizilgan~~, `kod` va **qalin *ichida kursiv***.",
  link: "Qarang: [Viyet teoremasi](https://example.com/viet \"Viyet\") va https://example.com.",
  bullet: "- birinchi\n- ikkinchi $x^2$\n- uchinchi",
  ordered: "3. uch\n4. to'rt\n5. besh",
  loose: "- birinchi\n\n- ikkinchi",
  nested: "1. Standart ko'rinish\n   - $a \\neq 0$\n   - $b$ ixtiyoriy\n2. Diskriminant",
  quote: "> Agar $D < 0$ bo'lsa, **ildiz yo'q**.\n>\n> Ikkinchi qator.",
  code: "```python\nprint('salom')\n```",
  hr: "Yuqori\n\n---\n\nPast",
  table: "| D | Ildizlar |\n| --- | --- |\n| $D > 0$ | 2 ta |\n| $D = 0$ | **1 ta** |",
  hardBreak: "Birinchi qator\\\nikkinchi qator",
  display: "Formula:\n\n$$x_{1,2}=\\frac{-b\\pm\\sqrt{D}}{2a}$$\n\nTamom.",
  escapes: "Narx \\$5, 2 \\* 3, \\_a\\_, \\~b\\~, \\# yo'q, \\[x\\]",
  lineStart: "\\- bu ro'yxat emas\n\n1\\. bu ham emas\n\n\\---",
  adjacentLists: "- a\n- b\n\n* c\n* d",
  image: "Rasm:\n\n![chizma](r2:problems/x.png)",
};

// The schema module pulls in node-views that import CSS; tsx can't load CSS,
// so stub it before importing the extensions.
require.extensions[".css"] = () => {};

async function main() {
const { editorExtensions } = await import("../src/components/problem-body-editor/schema/extensions");
const schema = getSchema(editorExtensions);
let failures = 0;
const render = (md: string) =>
  renderToStaticMarkup(React.createElement(MarkdownPreview, { source: md })).replace(/\s+/g, " ").trim();

for (const [name, md] of Object.entries(SAMPLES)) {
  const doc = markdownToDoc(md);
  let valid = true;
  try {
    PMNode.fromJSON(schema, doc).check();
  } catch (e) {
    valid = false;
    console.error(`FAIL ${name}: schema-invalid — ${(e as Error).message}\n  ${JSON.stringify(doc)}`);
  }
  const md2 = docToMarkdown(doc);
  const doc2 = markdownToDoc(md2);
  const stable = JSON.stringify(doc) === JSON.stringify(doc2);
  const renderEqual = render(md) === render(md2);
  if (!stable) console.error(`FAIL ${name}: not round-trip stable\n  md2: ${JSON.stringify(md2)}`);
  if (!renderEqual) {
    console.error(`FAIL ${name}: render differs\n  md : ${JSON.stringify(md)}\n  md2: ${JSON.stringify(md2)}\n  a: ${render(md)}\n  b: ${render(md2)}`);
  }
  if (valid && stable && renderEqual) console.log(`pass: ${name}`);
  else failures++;
}

if (failures > 0) {
  console.error(`\nRich editor smoke: ${failures} FAILED`);
  process.exit(1);
}
console.log("\nRich editor smoke: PASSED");
}

void main();
