import "server-only";

import { deleteFile } from "@/lib/storage/r2";

/**
 * Keys this app creates for problem images: `problems/<draft|id>/<nanoid>.<ext>`
 * from the editor and `problems/imported/<ts>/<nanoid>.<ext>` from bulk
 * import. The key comes from the client and is later passed to
 * deleteFile(), so anything else (e.g. `backups/…`) must be refused.
 * `.webp` stays for rows stored before WEBP was dropped.
 */
export const PROBLEM_IMAGE_KEY_RE =
  /^problems\/(?:imported\/\d+|[A-Za-z0-9_-]+)\/[A-Za-z0-9_-]+\.(?:png|jpe?g|gif|webp|svg)$/;

/** Images the tests importer stores: `tests/imported/<ts>/<nanoid>.<ext>`. */
export const TEST_IMAGE_KEY_RE = /^tests\/imported\/\d+\/[A-Za-z0-9_-]+\.(?:png|jpe?g|gif|svg)$/;

/** Images the course ZIP importer stores: `courses/imported/<ts>/<hash>.<ext>`. */
export const COURSE_IMAGE_KEY_RE = /^courses\/imported\/\d+\/[A-Za-z0-9_-]+\.(?:png|jpe?g|gif|svg)$/;

/**
 * Best-effort R2 cleanup. Runs after the DB transaction commits so a
 * failure here leaves the DB consistent (worst case: an orphan object
 * costs ~$0.015/GB/month — far cheaper than a half-finished mutation).
 * Errors are logged but never propagated.
 */
export async function cleanupOrphans(keys: string[]) {
  if (keys.length === 0) return;
  await Promise.allSettled(
    keys.map(async (key) => {
      // Rows written before key validation may hold arbitrary keys.
      if (![PROBLEM_IMAGE_KEY_RE, TEST_IMAGE_KEY_RE, COURSE_IMAGE_KEY_RE].some((re) => re.test(key))) {
        console.warn(`[orphan-cleanup] refusing to delete unexpected key ${key}`);
        return;
      }
      try {
        await deleteFile(key);
      } catch (e) {
        console.warn(`[orphan-cleanup] failed to delete ${key}:`, e);
      }
    })
  );
}
