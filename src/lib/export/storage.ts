import "server-only";

import { getObjectBytes, getObjectSize, getR2PublicUrlOrEmpty } from "@/lib/storage/r2";

/**
 * Image reads for the temporary export (see ./config.ts).
 *
 * The export must write every image a problem has: a ref it can't fill
 * stops the export (see streamPart). So a read is tried the ways the site
 * itself can reach the object before giving up:
 *   1. the S3 API (private, no CDN; aws4fetch already retries 5xx);
 *   2. the same key tidied (stray spaces, leading `/`, %-escapes) — rows
 *      written by outside tools don't always store the bare key;
 *   3. the public URL — what the problem page shows, `R2_PUBLIC_URL/KEY`.
 * The error says what each attempt got.
 */

function keyVariants(key: string): string[] {
  const out = [key];
  const add = (k: string) => {
    if (k && !out.includes(k)) out.push(k);
  };
  const tidy = key.trim().replace(/^\/+/, "");
  add(tidy);
  try {
    add(decodeURIComponent(tidy));
  } catch {
    /* not %-encoded */
  }
  return out;
}

function publicUrls(key: string): string[] {
  const base = getR2PublicUrlOrEmpty();
  if (!base) return [];
  const raw = `${base}/${key.replace(/^\/+/, "")}`;
  const enc = `${base}/${key.replace(/^\/+/, "").split("/").map(encodeURIComponent).join("/")}`;
  return raw === enc ? [raw] : [raw, enc];
}

const why = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 160);

/** Bytes of a stored image, unchanged; throws with every attempt's reason. */
export async function readImageBytes(key: string): Promise<Uint8Array> {
  const errors: string[] = [];
  for (const k of keyVariants(key)) {
    try {
      return await getObjectBytes(k);
    } catch (e) {
      errors.push(`R2 "${k}": ${why(e)}`);
    }
  }
  for (const url of publicUrls(key)) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (res.ok) return new Uint8Array(await res.arrayBuffer());
      errors.push(`${url}: HTTP ${res.status}`);
    } catch (e) {
      errors.push(`${url}: ${why(e)}`);
    }
  }
  throw new Error(errors.join("; ") || "R2 sozlanmagan");
}

/** Size of a stored image, or null when no attempt finds it. */
export async function imageSize(key: string): Promise<number | null> {
  for (const k of keyVariants(key)) {
    try {
      const s = await getObjectSize(k);
      if (s != null) return s;
    } catch {
      /* next */
    }
  }
  for (const url of publicUrls(key)) {
    try {
      const res = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(20_000) });
      if (res.ok) return Number(res.headers.get("content-length") ?? 0);
    } catch {
      /* next */
    }
  }
  return null;
}
