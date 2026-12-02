import "server-only";

import { getCloudflareContext } from "@opennextjs/cloudflare";

/**
 * The PRIVATE bucket for student solution photos (wrangler.jsonc binding
 * `SUBMISSIONS`). No public URL: bytes are only served by
 * /api/files/submissions/[id] after an ownership check. `next dev` gets a
 * local emulated bucket from initOpenNextCloudflareForDev (next.config).
 *
 * Only the slice of the R2Bucket API the app uses, so smokes can pass an
 * in-memory stub.
 */
export interface SubmissionsBucket {
  put(
    key: string,
    value: Uint8Array,
    options?: { httpMetadata?: { contentType?: string } }
  ): Promise<unknown>;
  get(key: string): Promise<{ body: ReadableStream } | null>;
  delete(keys: string | string[]): Promise<void>;
}

export function submissionsBucket(): SubmissionsBucket {
  const bucket = (getCloudflareContext().env as { SUBMISSIONS?: SubmissionsBucket }).SUBMISSIONS;
  if (!bucket) throw new Error("R2 binding SUBMISSIONS is not configured (wrangler.jsonc)");
  return bucket;
}
