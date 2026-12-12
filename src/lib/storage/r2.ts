import { AwsClient } from "aws4fetch";
import { nanoid } from "nanoid";
import { IMAGE_MAX_BYTES } from "./image-upload";
import { looksLikeSvg, sanitizeSvg } from "@/lib/import/svg-sanitize";
import {
  IMAGE_EXTENSION,
  IMAGE_MIME_TYPES,
  sniffImageMime,
  type ImageMime,
} from "./image-mime";

/**
 * R2 over its S3 API, signed with aws4fetch (SigV4 on fetch + WebCrypto).
 * Same code runs on Cloudflare Workers and in Node scripts, at ~1% of the
 * AWS SDK's bundle weight.
 *
 * Config is read lazily so module load never throws when R2 env vars are
 * missing (build steps, smoke tests without secrets).
 */

interface R2Config {
  client: AwsClient;
  /** `https://<account>.r2.cloudflarestorage.com/<bucket>` */
  bucketUrl: string;
  publicUrl: string;
}

let cached: R2Config | null = null;

function loadConfig(): R2Config {
  if (cached) return cached;

  const {
    R2_ACCOUNT_ID: accountId,
    R2_ACCESS_KEY_ID: accessKeyId,
    R2_SECRET_ACCESS_KEY: secretAccessKey,
    R2_BUCKET_NAME: bucket,
    R2_PUBLIC_URL: publicUrl,
  } = process.env;

  const missing = getMissingVars();
  if (missing.length > 0) {
    throw new Error(
      `R2 storage is not configured. Missing env vars: ${missing.join(", ")}. ` +
        `See docs/r2-setup.md for the setup steps.`
    );
  }

  cached = {
    client: new AwsClient({
      accessKeyId: accessKeyId!,
      secretAccessKey: secretAccessKey!,
      service: "s3",
      region: "auto",
    }),
    bucketUrl: `https://${accountId}.r2.cloudflarestorage.com/${bucket}`,
    publicUrl: publicUrl!.replace(/\/+$/, ""),
  };
  return cached;
}

function getMissingVars(): string[] {
  return [
    "R2_ACCOUNT_ID",
    "R2_ACCESS_KEY_ID",
    "R2_SECRET_ACCESS_KEY",
    "R2_BUCKET_NAME",
    "R2_PUBLIC_URL",
  ].filter((name) => !process.env[name]);
}

/** Object URL with each key segment encoded (keys contain `/`). */
function objectUrl(cfg: R2Config, storageKey: string): string {
  return `${cfg.bucketUrl}/${storageKey.split("/").map(encodeURIComponent).join("/")}`;
}

async function r2Fetch(
  storageKey: string,
  init: RequestInit
): Promise<Response> {
  const cfg = loadConfig();
  const res = await cfg.client.fetch(objectUrl(cfg, storageKey), init);
  if (!res.ok && res.status !== 404) {
    throw new Error(
      `R2 ${init.method ?? "GET"} ${storageKey} failed: ${res.status} ${await res.text()}`
    );
  }
  return res;
}

/** Formats accepted for upload — see image-mime.ts for why. */
export const ALLOWED_MIME_TYPES: ReadonlySet<string> = new Set(IMAGE_MIME_TYPES);

/** Per-file cap for ad-hoc uploads. Bulk import passes its own cap. */
export const MAX_SIZE_BYTES = IMAGE_MAX_BYTES;

/**
 * Hard cap for import ZIP staging objects (= BUNDLE_LIMITS.maxBytes).
 * Bundles go browser → R2 via a presigned PUT that can't enforce a size,
 * so readers check `getObjectSize` before downloading. 25 MB keeps the
 * ZIP plus its unpacked images inside a 128 MB Worker isolate.
 */
export const MAX_IMPORT_BYTES = 25 * 1024 * 1024; // 25 MB

export interface UploadResult {
  storageKey: string;
  publicUrl: string;
  sizeBytes: number;
  mimeType: ImageMime | "image/svg+xml";
}

/**
 * Upload an image to R2. The format is taken from the file's magic bytes,
 * never from the client-declared MIME or filename, so a renamed HTML/SVG
 * file can't land in the public bucket.
 *
 * @param params.prefix   - logical folder, e.g. "problems/imported/123"
 * @param params.maxBytes - optional per-file cap (defaults to MAX_SIZE_BYTES)
 */
export async function uploadFile(params: {
  file: Uint8Array;
  prefix: string;
  maxBytes?: number;
  /**
   * Bulk import only: also accept SVG that `sanitizeSvg` already cleaned.
   * It is re-sanitized here (idempotent) so no caller can slip raw SVG
   * in, and served as an attachment so opening the URL directly never
   * renders it as a document. Pages show it only through <img>.
   */
  allowSvg?: boolean;
  /**
   * Fixed file name (without extension) instead of a random one, so a
   * retried upload of the same image lands on the same key. Callers must
   * keep it unique per content within `prefix`.
   */
  name?: string;
}): Promise<UploadResult> {
  const { prefix, maxBytes = MAX_SIZE_BYTES, allowSvg = false, name } = params;
  if (name !== undefined && !/^[A-Za-z0-9_-]{8,64}$/.test(name)) {
    throw new Error("uploadFile: invalid name");
  }
  let file = params.file;

  if (file.byteLength > maxBytes) {
    throw new Error(
      `File too large: ${file.byteLength} bytes (max ${maxBytes})`
    );
  }
  let mimeType: UploadResult["mimeType"] | null = sniffImageMime(file);
  if (!mimeType && allowSvg && looksLikeSvg(file)) {
    file = sanitizeSvg(file);
    mimeType = "image/svg+xml";
  }
  if (!mimeType) {
    throw new Error("File type not allowed: only PNG, JPEG or GIF images");
  }

  const cleanPrefix = prefix.replace(/^\/+|\/+$/g, "");
  const ext = mimeType === "image/svg+xml" ? ".svg" : IMAGE_EXTENSION[mimeType];
  const storageKey = `${cleanPrefix}/${name ?? nanoid(16)}${ext}`;

  await r2Fetch(storageKey, {
    method: "PUT",
    // Callers pass ArrayBuffer-backed views; TS can't prove it.
    body: file as Uint8Array<ArrayBuffer>,
    headers: {
      "Content-Type": mimeType,
      // Keys are random (or fixed per content), so contents are immutable.
      "Cache-Control": "public, max-age=31536000, immutable",
      ...(mimeType === "image/svg+xml"
        ? { "Content-Disposition": 'attachment; filename="image.svg"' }
        : {}),
    },
  });

  return {
    storageKey,
    publicUrl: getPublicUrl(storageKey),
    sizeBytes: file.byteLength,
    mimeType,
  };
}

export async function deleteFile(storageKey: string): Promise<void> {
  await r2Fetch(storageKey, { method: "DELETE" });
}

/**
 * Server-side copy within the bucket. Used by the one-off recovery script
 * that relocates imported images out of the auto-expiring `imports/` prefix.
 */
export async function copyFile(
  sourceKey: string,
  destKey: string
): Promise<void> {
  const cfg = loadConfig();
  const bucket = new URL(cfg.bucketUrl).pathname.slice(1);
  const res = await r2Fetch(destKey, {
    method: "PUT",
    headers: {
      "x-amz-copy-source": `/${bucket}/${sourceKey.split("/").map(encodeURIComponent).join("/")}`,
    },
  });
  if (res.status === 404) throw new Error(`copyFile: ${sourceKey} not found`);
}

/**
 * Presign a PUT so the browser can upload a large object straight to R2.
 * `Content-Type` is part of the signature — the client must send the same
 * header. Requires bucket CORS for PUT (see docs/r2-setup.md).
 */
export async function createPresignedUploadUrl(params: {
  storageKey: string;
  contentType: string;
  expiresIn?: number; // seconds; default 10 minutes
}): Promise<string> {
  const { storageKey, contentType, expiresIn = 600 } = params;
  const cfg = loadConfig();
  const url = new URL(objectUrl(cfg, storageKey));
  url.searchParams.set("X-Amz-Expires", String(expiresIn));
  const signed = await cfg.client.sign(url, {
    method: "PUT",
    headers: { "Content-Type": contentType },
    // allHeaders: aws4fetch skips content-type by default; we want it bound.
    aws: { signQuery: true, allHeaders: true },
  });
  return signed.url;
}

/** Object size in bytes via HEAD, or null when the object doesn't exist. */
export async function getObjectSize(storageKey: string): Promise<number | null> {
  const res = await r2Fetch(storageKey, { method: "HEAD" });
  return res.status === 404 ? null : Number(res.headers.get("content-length"));
}

/** HEAD probe for smoke tests. False on any error. */
export async function fileExists(storageKey: string): Promise<boolean> {
  try {
    return (await r2Fetch(storageKey, { method: "HEAD" })).ok;
  } catch {
    return false;
  }
}

export function getPublicUrl(storageKey: string): string {
  return `${loadConfig().publicUrl}/${storageKey}`;
}

/**
 * Public base URL (trailing slash stripped), or `""` when R2 isn't
 * configured — lets `r2:` image refs degrade instead of crashing.
 */
export function getR2PublicUrlOrEmpty(): string {
  try {
    return loadConfig().publicUrl;
  } catch {
    return "";
  }
}

/**
 * Download an object's bytes via the S3 API (works for private buckets,
 * skips the public CDN hop). Throws if the object is missing.
 *
 * `maxBytes` bounds the download itself with a Range request: at most
 * `maxBytes + 1` bytes are transferred, so the caller can tell "too big"
 * (result longer than `maxBytes`) without buffering an oversized object.
 */
export async function getObjectBytes(
  storageKey: string,
  opts?: { maxBytes?: number }
): Promise<Uint8Array> {
  if (!storageKey) {
    throw new Error("getObjectBytes: storageKey must be a non-empty string");
  }
  const res = await r2Fetch(storageKey, {
    method: "GET",
    headers:
      opts?.maxBytes !== undefined
        ? { Range: `bytes=0-${opts.maxBytes}` }
        : undefined,
  });
  if (res.status === 404) {
    throw new Error(`getObjectBytes: ${storageKey} not found`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

/** Missing R2 env vars (empty == ready), without throwing. */
export function getR2ConfigStatus(): { ready: boolean; missing: string[] } {
  const missing = getMissingVars();
  return { ready: missing.length === 0, missing };
}
