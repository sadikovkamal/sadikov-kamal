/**
 * The one image-format policy for the whole app.
 *
 * We store only formats that browsers render AND `docx@9` embeds natively
 * (png/jpg/gif), so the Word export never needs a server-side transcoder.
 * SVG stays out on purpose: inline SVG from the public bucket is an XSS
 * vector.
 *
 * Pure module (no I/O) — safe in client and server bundles.
 */

export const IMAGE_MIME_TYPES = ["image/png", "image/jpeg", "image/gif"] as const;
export type ImageMime = (typeof IMAGE_MIME_TYPES)[number];

/** `accept` attribute for <input type="file">. */
export const IMAGE_ACCEPT = IMAGE_MIME_TYPES.join(",");

export const IMAGE_EXTENSION: Record<ImageMime, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/gif": ".gif",
};

/**
 * Detect the real format from magic bytes. Never trust the client's
 * declared MIME or the filename — returns `null` for anything else.
 */
export function sniffImageMime(b: Uint8Array): ImageMime | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    return "image/png";
  }
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) {
    return "image/gif";
  }
  return null;
}
