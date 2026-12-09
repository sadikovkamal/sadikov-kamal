// Smoke for the SVG sanitizer (import v3 item 5). Pure: no DB, no R2.
//
// Run: npx tsx scripts/svg-sanitize-smoke.ts

import { looksLikeSvg, sanitizeSvg, SvgSanitizeError, SVG_MAX_BYTES } from "../src/lib/import/svg-sanitize";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

const enc = (s: string) => new TextEncoder().encode(s);
const clean = (s: string) => new TextDecoder().decode(sanitizeSvg(enc(s)));
function refused(s: string | Uint8Array): string {
  try {
    sanitizeSvg(typeof s === "string" ? enc(s) : s);
  } catch (e) {
    if (e instanceof SvgSanitizeError) return e.message;
    throw e;
  }
  throw new Error(`expected refusal: ${String(s).slice(0, 80)}`);
}

// [1] detection
assert(looksLikeSvg(enc('<?xml version="1.0"?>\n<!-- x -->\n<svg xmlns="http://www.w3.org/2000/svg"/>')), "prolog svg");
assert(looksLikeSvg(enc('﻿<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x.dtd">\n<svg>')), "doctype svg");
assert(!looksLikeSvg(enc("<html><svg></svg></html>")), "html is not svg");
assert(!looksLikeSvg(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), "png is not svg");
console.log("[1] SVG detected after BOM / prolog / comments / DOCTYPE");

// [2] a normal drawing survives intact (camelCase, gradients, text, style)
const drawing = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100">
  <defs><linearGradient id="g"><stop offset="0" stop-color="#000"/></linearGradient></defs>
  <style>.a{fill:url(#g);stroke:#333}</style>
  <path class="a" d="M0 0 L10 10" fill="url(#g)"/>
  <use xlink:href="#g"/>
  <text x="1" y="2">A &amp; B &lt; C &#916;</text>
</svg>`;
const out = clean(drawing);
assert(out.includes("<linearGradient") && out.includes("</linearGradient>"), out);
assert(out.includes('fill="url(#g)"') && out.includes('xlink:href="#g"'), out);
assert(out.includes("A &amp; B &lt; C Δ") && out.includes(".a{fill:url(#g);stroke:#333}"), out);
assert(!out.includes("DOCTYPE") && !out.includes("<?xml"), out);
console.log("[2] ordinary drawing kept (gradients, use #id, style, entities)");

// [3] active content stripped
const evil = clean(`<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)">
  <script>alert(1)</script>
  <script><![CDATA[ alert(2) ]]></script>
  <foreignObject><body xmlns="http://www.w3.org/1999/xhtml"><iframe src="x"/></body></foreignObject>
  <a href="javascript:alert(3)"><circle r="5" onclick="alert(4)" OnMouseOver="x()"/></a>
  <animate attributeName="href" to="javascript:alert(5)"/>
  <set attributeName="onload" to="alert(6)"/>
  <image href="https://evil.example/x.png"/>
  <image href="data:image/svg+xml;base64,PHN2Zz4="/>
  <use href="https://evil.example/s.svg#a"/>
  <rect style="fill:url(https://evil.example/t)" width="1"/>
  <rect style="background:url('javascript:x')" filter="url(http://e/x#f)"/>
  <g xml:base="http://e/"><title>t</title></g>
</svg>`);
for (const bad of ["script", "alert", "foreignObject", "iframe", "javascript", "onclick", "onload", "OnMouseOver", "animate", "<set", "evil.example", "http://e", "xml:base", "<a "]) {
  assert(!evil.includes(bad), `"${bad}" survived: ${evil}`);
}
assert(evil.includes("<circle") && evil.includes("<title>t</title>"), `drawing lost: ${evil}`);
const okImg = clean('<svg><image href="data:image/png;base64,iVBORw0KGgo="/></svg>');
assert(okImg.includes("data:image/png;base64,iVBORw0KGgo="), okImg);
console.log("[3] scripts, events, foreignObject, links, external resources removed");

// [4] refused outright
assert(refused('<!DOCTYPE svg [<!ENTITY a "aaaa">]><svg>&a;</svg>').includes("ENTITY"), "entity");
assert(refused('<!DOCTYPE svg [ <!ELEMENT svg ANY> ]><svg/>').includes("DOCTYPE"), "internal subset");
assert(refused("<html><body/></html>").includes("<svg>"), "non-svg root");
assert(refused("<svg><g></svg>").length > 0, "mismatched");
assert(refused("<svg><g>").length > 0, "unclosed");
assert(refused("<svg><style>@import url(http://e/x.css);</style></svg>").includes("CSS"), "css import");
assert(refused("<svg>&nbsp;</svg>").includes("entity"), "unknown entity");
assert(refused(new Uint8Array([0x3c, 0x73, 0x76, 0x67, 0x3e, 0xff, 0xfe])).includes("UTF-8"), "bad utf-8");
assert(refused(new Uint8Array(SVG_MAX_BYTES + 1).fill(0x20)).includes("MB"), "too big");
console.log("[4] ENTITY, DOCTYPE subset, non-svg root, broken markup, @import, >1 MB refused");

// [5] idempotent
assert(clean(out) === out, "sanitizing twice changes the output");
console.log("[5] idempotent");

console.log("\nSVG sanitize smoke: PASSED");
