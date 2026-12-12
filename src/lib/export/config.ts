/**
 * TEMPORARY admin export (problems, taxonomy, tests → import v3 files).
 *
 * Built to pull the old problem bank out before it is deleted, re-sorted
 * outside and imported back. To switch it off, set EXPORT_ENABLED to
 * false: the page shows "o'chirilgan", every /api/admin/export/* route
 * answers 404 and the sidebar item disappears.
 *
 * To remove it for good, delete:
 *   src/lib/export/
 *   src/app/admin/export/
 *   src/app/api/admin/export/
 *   scripts/export-problems.ts, scripts/export-smoke.ts, scripts/export-http-smoke.ts
 * and the lines marked "export (temporary)" in
 *   src/app/admin/sidebar-nav.tsx, src/lib/admin/overview.ts,
 *   src/app/admin/audit/page.tsx, scripts/run-all-smokes.sh.
 */
export const EXPORT_ENABLED = true;

/**
 * Size budget of one problems_NN.zip. The importer accepts 500 problems,
 * 25 MB zipped, 32 MB unpacked and 2000 entries (BUNDLE_LIMITS); images
 * are stored as they are (no recompression), so the unpacked total is
 * what we plan against, with headroom.
 */
export const PART_LIMITS = {
  maxProblems: 500,
  /** Markdown + image bytes, before zipping. */
  maxBytes: 24 * 1024 * 1024,
  /**
   * Image files in one part. Each is one R2 read, and a Worker request may
   * make only 50 subrequests (Workers Free plan): past that every read fails
   * with "Too many subrequests". 40 leaves room for the database connection
   * and a retry. Raise it only with a plan / `limits.subrequests` that
   * allows more.
   */
  maxImages: 40,
} as const;

/**
 * Storage lookups the plan (manifest) request makes for images the
 * `images` table doesn't size (answer, solution, original-text refs), for
 * the same subrequest budget. Keys past it aren't checked at plan time; a
 * part that can't read one still stops with the reason.
 */
export const MAX_PLAN_LOOKUPS = 40;

/** Size assumed for an image the plan didn't look up (for the byte budget). */
export const UNCHECKED_IMAGE_BYTES = 512 * 1024;

/** Rows per taxonomy / tests XLSX (the importers' MAX_ROWS). */
export const XLSX_MAX_ROWS = 500;
