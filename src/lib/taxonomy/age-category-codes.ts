/**
 * Age-category identifier conventions.
 *
 * Mirror of `topic-codes.ts` but for the flat `age_categories` taxonomy.
 * Age categories don't nest, so there's no path computation — only a
 * stable `code` (A######) plus a numeric `sortOrder` for display order
 * (1-sinf < 2-sinf < … < 11-sinf < Talaba).
 *
 * The internal UUID `id` still drives joins; `code` is the human handle
 * referenced in conversation ("masalan, A000012" = Talaba).
 */

import { makeCodeFamily } from "@/lib/codes";

const ageCategoryCodes = makeCodeFamily({ prefix: "A", pad: 6 });

export const AGE_CATEGORY_CODE_REGEX = ageCategoryCodes.regex;

/** Next `A######` code after the highest in `existingCodes`. */
export const nextAgeCategoryCode = ageCategoryCodes.next;

/**
 * Standard ladder every new teacher starts with (A000001 = 1-sinf …
 * A000012 = Talaba). Used by the seeds and teacher creation.
 */
const DEFAULT_AGE_CATEGORY_NAMES = [
  ...Array.from({ length: 11 }, (_, i) => `${i + 1}-sinf`),
  "Talaba",
];

export function defaultAgeCategories(ownerId: string) {
  return DEFAULT_AGE_CATEGORY_NAMES.map((name, i) => ({
    ownerId,
    code: ageCategoryCodes.format(i + 1),
    name,
  }));
}
