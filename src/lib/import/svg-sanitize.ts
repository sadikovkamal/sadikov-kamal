/**
 * SVG sanitizer for imported images (import v3, item 5). Pure: no DOM, no
 * I/O, so it runs in Workers, Node and smokes alike.
 *
 * Allowlist, not blocklist: the input is tokenized, and only known SVG
 * drawing elements and safe attributes are written back out, re-escaped.
 * Everything else goes:
 *  - <script>, <foreignObject>, animation (<animate>, <set>…), <iframe>,
 *    any unknown element: dropped with everything inside it;
 *  - <a>: unwrapped (its drawing kept, the link dropped);
 *  - on* event attributes, href/xlink:href that isn't a local `#id` (or,
 *    on <image>, an inline PNG/JPEG/GIF data URI), url(...) to anything
 *    but `#id`, javascript:, @import, expression(), CSS escapes;
 *  - comments, processing instructions, CDATA outside <style>, DOCTYPE.
 * A DOCTYPE with an internal subset or any <!ENTITY> is refused outright
 * (entity expansion), as is malformed markup or a root other than <svg>.
 *
 * The result is still only ever shown through <img> (which never runs
 * scripts) and served with Content-Disposition: attachment; this is the
 * second wall, for a file someone opens directly.
 */

export const SVG_MAX_BYTES = 1024 * 1024;

export class SvgSanitizeError extends Error {}

/** Is this text an SVG document (after an optional BOM, XML prolog, comments, DOCTYPE)? */
export function looksLikeSvg(bytes: Uint8Array): boolean {
  const head = new TextDecoder("utf-8", { fatal: false })
    .decode(bytes.subarray(0, 4096))
    .replace(/^﻿/, "");
  const stripped = head
    .replace(/^\s*<\?xml[\s\S]*?\?>/, "")
    .replace(/^(\s*<!--[\s\S]*?-->)+/, "")
    .replace(/^\s*<!DOCTYPE[^>[]*(\[[\s\S]*?\])?\s*>/i, "")
    .replace(/^(\s*<!--[\s\S]*?-->)+/, "");
  return /^\s*<svg[\s>]/i.test(stripped);
}

const ELEMENTS = new Set(
  [
    "svg", "g", "defs", "symbol", "use", "title", "desc",
    "path", "rect", "circle", "ellipse", "line", "polyline", "polygon",
    "text", "tspan", "textPath",
    "linearGradient", "radialGradient", "stop", "pattern",
    "clipPath", "mask", "marker", "style", "image", "switch", "view",
    "filter", "feBlend", "feColorMatrix", "feComponentTransfer", "feComposite",
    "feConvolveMatrix", "feDiffuseLighting", "feDisplacementMap", "feDistantLight",
    "feDropShadow", "feFlood", "feFuncA", "feFuncB", "feFuncG", "feFuncR",
    "feGaussianBlur", "feMerge", "feMergeNode", "feMorphology", "feOffset",
    "fePointLight", "feSpecularLighting", "feSpotLight", "feTile", "feTurbulence",
  ].map((e) => e.toLowerCase())
);

/** Dropped but their children kept. */
const UNWRAP = new Set(["a"]);

const ATTR_NAME = /^[A-Za-z_][-A-Za-z0-9_.]*(:[A-Za-z_][-A-Za-z0-9_.]*)?$/;
const DATA_IMAGE = /^data:image\/(png|jpeg|gif);base64,[A-Za-z0-9+/=\s]+$/i;

function unsafeCss(css: string): boolean {
  const c = css.toLowerCase();
  if (/\\|@import|expression\s*\(|javascript:|behavior\s*:|-moz-binding/.test(c)) return true;
  for (const m of c.matchAll(/url\s*\(\s*(['"]?)([^)'"]*)\1\s*\)/g)) {
    if (!m[2]!.trim().startsWith("#")) return true;
  }
  // A url( the regex above couldn't parse is refused too.
  return (c.match(/url\s*\(/g)?.length ?? 0) !== [...c.matchAll(/url\s*\(\s*(['"]?)([^)'"]*)\1\s*\)/g)].length;
}

function escapeAttr(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function escapeText(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** Resolve the five XML entities and numeric references; anything else is refused. */
function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);?/gi, (whole, body: string) => {
    if (!whole.endsWith(";")) throw new SvgSanitizeError("SVG: noto'g'ri belgi (&)");
    if (body[0] === "#") {
      const cp = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(cp) || cp < 1 || cp > 0x10ffff) throw new SvgSanitizeError("SVG: noto'g'ri belgi kodi");
      return String.fromCodePoint(cp);
    }
    const v = NAMED[body.toLowerCase()];
    if (v === undefined) throw new SvgSanitizeError(`SVG: noma'lum entity &${body};`);
    return v;
  });
}

function cleanAttrs(tag: string, raw: string): string {
  const out: string[] = [];
  const re = /([^\s=/>]+)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m: RegExpExecArray | null;
  const seen = new Set<string>();
  while ((m = re.exec(raw)) !== null) {
    const name = m[1]!;
    const value = decodeEntities(m[3] ?? m[4] ?? m[5] ?? "");
    const lname = name.toLowerCase();
    if (!ATTR_NAME.test(name) || seen.has(lname)) continue;
    seen.add(lname);
    if (lname.startsWith("on")) continue;
    if (lname === "xml:base" || lname === "src" || lname === "formaction") continue;
    if (/^xmlns(:|$)/.test(lname)) {
      // Keep the SVG / XLink namespace declarations only.
      if (value === "http://www.w3.org/2000/svg" || value === "http://www.w3.org/1999/xlink") {
        out.push(`${name}="${escapeAttr(value)}"`);
      }
      continue;
    }
    const v = value.trim();
    if (lname === "href" || lname.endsWith(":href")) {
      if (v.startsWith("#") || (tag === "image" && DATA_IMAGE.test(v))) {
        out.push(`${name}="${escapeAttr(v.replace(/\s+/g, ""))}"`);
      }
      continue;
    }
    if (/javascript:|vbscript:|data:/i.test(v.replace(/[\s\u0000-\u001f]/g, ""))) continue;
    if (lname === "style" ? unsafeCss(v) : /url\s*\(/i.test(v) && unsafeCss(v)) continue;
    out.push(`${name}="${escapeAttr(value)}"`);
  }
  return out.length ? ` ${out.join(" ")}` : "";
}

/**
 * Sanitize SVG bytes. Returns the cleaned UTF-8 bytes or throws
 * SvgSanitizeError with a teacher-facing (Uzbek) reason.
 */
export function sanitizeSvg(bytes: Uint8Array): Uint8Array {
  if (bytes.byteLength > SVG_MAX_BYTES) {
    throw new SvgSanitizeError(`SVG ${SVG_MAX_BYTES / 1024 / 1024} MB dan katta`);
  }
  let src: string;
  try {
    src = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, "");
  } catch {
    throw new SvgSanitizeError("SVG UTF-8 emas");
  }
  if (/<!ENTITY/i.test(src)) throw new SvgSanitizeError("SVG ichida <!ENTITY> taqiqlangan");

  const out: string[] = [];
  /** Open elements: name, and whether it is written out. */
  const stack: Array<{ name: string; kept: boolean; drop: boolean }> = [];
  const dropping = () => stack.some((s) => s.drop);
  let sawRoot = false;
  let i = 0;

  while (i < src.length) {
    const lt = src.indexOf("<", i);
    const textEnd = lt === -1 ? src.length : lt;
    if (textEnd > i) {
      const text = src.slice(i, textEnd);
      if (stack.length === 0) {
        if (text.trim()) throw new SvgSanitizeError("SVG: ildiz elementdan tashqarida matn");
      } else if (!dropping()) {
        const decoded = decodeEntities(text);
        if (stack.at(-1)!.name === "style" && unsafeCss(decoded)) {
          throw new SvgSanitizeError("SVG: xavfli CSS");
        }
        out.push(escapeText(decoded));
      }
    }
    if (lt === -1) break;
    i = lt;

    if (src.startsWith("<!--", i)) {
      const end = src.indexOf("-->", i + 4);
      if (end === -1) throw new SvgSanitizeError("SVG: yopilmagan izoh");
      i = end + 3;
      continue;
    }
    if (src.startsWith("<![CDATA[", i)) {
      const end = src.indexOf("]]>", i + 9);
      if (end === -1) throw new SvgSanitizeError("SVG: yopilmagan CDATA");
      const data = src.slice(i + 9, end);
      const top = stack.at(-1);
      if (top && !dropping() && top.name === "style") {
        if (unsafeCss(data)) throw new SvgSanitizeError("SVG: xavfli CSS");
        out.push(escapeText(data));
      }
      i = end + 3;
      continue;
    }
    if (src.startsWith("<?", i)) {
      const end = src.indexOf("?>", i + 2);
      if (end === -1) throw new SvgSanitizeError("SVG: yopilmagan <?…?>");
      i = end + 2;
      continue;
    }
    if (/^<!DOCTYPE/i.test(src.slice(i, i + 9))) {
      const end = src.indexOf(">", i);
      if (end === -1) throw new SvgSanitizeError("SVG: yopilmagan DOCTYPE");
      if (src.slice(i, end).includes("[")) {
        throw new SvgSanitizeError("SVG: DOCTYPE ichki qismi taqiqlangan");
      }
      if (sawRoot) throw new SvgSanitizeError("SVG: DOCTYPE joyi noto'g'ri");
      i = end + 1;
      continue;
    }
    if (src[i + 1] === "/") {
      const m = /^<\/([^\s>]+)\s*>/.exec(src.slice(i));
      if (!m) throw new SvgSanitizeError("SVG: yopuvchi teg buzuq");
      const open = stack.pop();
      if (!open || open.name !== m[1]!.toLowerCase().replace(/^svg:/, "")) {
        throw new SvgSanitizeError(`SVG: </${m[1]}> mos emas`);
      }
      if (open.kept) out.push(`</${open.name === "svg" ? "svg" : canonical(open.name)}>`);
      i += m[0].length;
      continue;
    }

    // Start tag: name, attributes (quoted values may hold '>'), end.
    const m = /^<([A-Za-z_][-A-Za-z0-9_.:]*)((?:\s+[^\s=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>/.exec(
      src.slice(i)
    );
    if (!m) throw new SvgSanitizeError("SVG: teg buzuq");
    i += m[0].length;
    const name = m[1]!.toLowerCase().replace(/^svg:/, "");
    const selfClosing = m[3] === "/";
    if (!sawRoot) {
      if (name !== "svg" || stack.length) throw new SvgSanitizeError("SVG: ildiz element <svg> emas");
      sawRoot = true;
    } else if (stack.length === 0) {
      throw new SvgSanitizeError("SVG: ildizdan keyin yana element");
    }
    const parentDrops = dropping();
    const known = ELEMENTS.has(name);
    const unwrap = UNWRAP.has(name);
    let kept = !parentDrops && known;
    if (kept && name === "image") {
      // Only an inline raster image survives; otherwise drop it.
      const href = /(?:^|\s)(?:xlink:)?href\s*=\s*("([^"]*)"|'([^']*)')/i.exec(m[2]!);
      kept = !!href && DATA_IMAGE.test(decodeEntities(href[2] ?? href[3] ?? "").trim());
    }
    const drop = !parentDrops && !known && !unwrap;
    if (kept) {
      const attrs = cleanAttrs(name, m[2]!);
      const tag = name === "svg" ? "svg" : canonical(name);
      out.push(`<${tag}${name === "svg" && !/\sxmlns="/.test(attrs) ? ' xmlns="http://www.w3.org/2000/svg"' : ""}${attrs}${selfClosing ? "/>" : ">"}`);
    }
    if (!selfClosing) stack.push({ name, kept, drop: drop || (name === "image" && !kept && !parentDrops) });
  }

  if (!sawRoot) throw new SvgSanitizeError("SVG: <svg> topilmadi");
  if (stack.length) throw new SvgSanitizeError(`SVG: <${stack.at(-1)!.name}> yopilmagan`);
  const cleaned = out.join("");
  // Text inside <style> was escaped on the way out; CSS needs '>' as-is.
  return new TextEncoder().encode(
    cleaned.replace(/(<style[^>]*>)([\s\S]*?)(<\/style>)/g, (_, a: string, css: string, b: string) => {
      const raw = css.replace(/&gt;/g, ">");
      return `${a}${raw}${b}`;
    })
  );
}

const CANON = new Map([...ELEMENTS].map((e) => [e, e]));
for (const e of [
  "linearGradient", "radialGradient", "clipPath", "textPath", "foreignObject",
  "feBlend", "feColorMatrix", "feComponentTransfer", "feComposite", "feConvolveMatrix",
  "feDiffuseLighting", "feDisplacementMap", "feDistantLight", "feDropShadow", "feFlood",
  "feFuncA", "feFuncB", "feFuncG", "feFuncR", "feGaussianBlur", "feMerge", "feMergeNode",
  "feMorphology", "feOffset", "fePointLight", "feSpecularLighting", "feSpotLight", "feTile",
  "feTurbulence",
]) {
  CANON.set(e.toLowerCase(), e);
}

/** SVG element names are case-sensitive: restore camelCase. */
function canonical(lower: string): string {
  return CANON.get(lower) ?? lower;
}
