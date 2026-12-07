/**
 * Single-image upload limit + user-facing guard.
 *
 * Manual image uploads ("Rasm yuklash", editor drag-drop) go through a
 * server action whose body limit is 4 MB (next.config.ts). We surface a clear
 * client-side message BEFORE attempting the upload instead of the generic
 * error the framework limit would produce.
 *
 * Bulk ZIP import is NOT affected: it uploads straight to R2 via a presigned
 * PUT (cap there is the 25 MB bundle limit).
 *
 * Pure module (no I/O) — safe to import in both client and server bundles.
 */

/** Max bytes for a single manual image upload. */
export const IMAGE_MAX_BYTES = 4 * 1024 * 1024; // 4 MB
/** Same cap in MB, for messages. */
export const IMAGE_MAX_MB = 4;

/**
 * Returns an Uzbek error message if the file is too big to upload as a single
 * image, or `null` when it's within the limit.
 */
export function imageSizeError(file: { size: number }): string | null {
  if (file.size > IMAGE_MAX_BYTES) {
    return `${IMAGE_MAX_MB} MB dan ortiq hajmdagi rasmni yuklay olmaysiz.`;
  }
  return null;
}
