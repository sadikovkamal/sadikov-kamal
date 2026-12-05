/**
 * Problem identifier conventions.
 *
 * Same shape as the topics/sources/age-category helpers: stable code,
 * never reused, monotonic. Difference is the padding width — problems
 * can scale to millions, so we reserve 7 digits instead of 6:
 *
 *   T000001     (topic — 6 digits)
 *   S000001     (source — 6 digits)
 *   A000001     (age category — 6 digits)
 *   P0000001    (problem — 7 digits)
 *
 * The internal UUID `id` still drives joins; `code` is what admins
 * read, search for, and reference in conversation.
 */

import { makeCodeFamily } from "@/lib/codes";

const problemCodes = makeCodeFamily({ prefix: "P", pad: 7 });

export const PROBLEM_CODE_REGEX = problemCodes.regex;
export const formatProblemCode = problemCodes.format;

// `nextProblemCode` was removed: each call site reads
// `select max(code)` itself (single round-trip) and feeds the parsed
// integer into `formatProblemCode`. See `createProblemTx` and
// `executeImport` for the inline version.
