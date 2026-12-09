import "server-only";

import {
  parseTaxonomyXlsx,
  validateTaxonomyBundle,
  type ParsedBundle,
  type ValidationReport,
} from "./taxonomy-xlsx";

/**
 * Topics XLSX import — kept for callers of the v2 API. The engine
 * (slug, parent_slug, upsert, other kinds) lives in taxonomy-xlsx.ts.
 */

export type { ParsedBundle, ValidationReport };
export { MAX_ROWS, MAX_FILE_BYTES, REQUIRED_HEADERS } from "./taxonomy-xlsx";

export function parseTopicsXlsx(bytes: Uint8Array): Promise<ParsedBundle> {
  return parseTaxonomyXlsx(bytes, "topics");
}

/** Parents and duplicates are resolved against `ownerId`'s topics only. */
export function validateTopicsBundle(
  parsed: ParsedBundle,
  ownerId: string
): Promise<ValidationReport> {
  return validateTaxonomyBundle(parsed, ownerId);
}
