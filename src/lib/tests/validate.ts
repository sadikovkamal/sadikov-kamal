import { z } from "zod";
import { parseNumber } from "./check-answer";

/**
 * Server-side shape + rules for a test question (roadmap 3.1.4):
 * closed = 2–8 options with exactly one correct; open = ≥ 1 accepted
 * answer. The mutations re-run this on every write, so no caller can
 * skip it. Messages are shown to the teacher as-is.
 */

const MAX_TEXT = 100_000;
const MAX_OPTION = 20_000;
/** Students may type at most 200 characters (answerTest), so a longer key could never match. */
const MAX_ANSWER = 200;
const MAX_TAGS = 50;

const md = (msg: string, max = MAX_TEXT) =>
  z
    .string()
    .max(max, `Matn juda uzun (ko'pi bilan ${max.toLocaleString("ru-RU")} belgi)`)
    .refine((s) => s.trim() !== "", msg);

const common = {
  bodyMd: md("Savol matni bo'sh bo'lmasligi kerak"),
  explanationMd: z
    .string()
    .max(MAX_TEXT, `Izoh juda uzun (ko'pi bilan ${MAX_TEXT.toLocaleString("ru-RU")} belgi)`)
    .nullish()
    .transform((s) => (s?.trim() ? s : null)),
  topicIds: z.array(z.uuid()).max(MAX_TAGS, "Mavzular juda ko'p").default([]),
  ageCategoryIds: z.array(z.uuid()).max(MAX_TAGS, "Yosh toifalari juda ko'p").default([]),
  /** Difficulty 0–5. Undefined = leave as is on update (the form doesn't send it). */
  level: z
    .number()
    .int("Daraja 0 dan 5 gacha butun son bo'lishi kerak")
    .min(0, "Daraja 0 dan 5 gacha butun son bo'lishi kerak")
    .max(5, "Daraja 0 dan 5 gacha butun son bo'lishi kerak")
    .nullish(),
  /**
   * Import v3 (migration 0036). The form doesn't send these: undefined
   * leaves the stored value; the importer sends null to clear.
   */
  sourceId: z.uuid().nullish(),
  originalMd: z
    .string()
    .max(MAX_TEXT, `Asl matn juda uzun (ko'pi bilan ${MAX_TEXT.toLocaleString("ru-RU")} belgi)`)
    .nullish()
    .transform((s) => (s === undefined ? undefined : s?.trim() ? s : null)),
  originalLang: z
    .string()
    .regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/, "asl_til noto'g'ri (masalan ru, en, uz-Cyrl)")
    .nullish(),
};

const closedSchema = z.object({
  kind: z.literal("closed"),
  ...common,
  options: z
    .array(
      z.object({
        /** Existing option being edited (kept so submissions stay linked). */
        id: z.uuid().optional(),
        bodyMd: md("Variant matni bo'sh bo'lmasligi kerak", MAX_OPTION),
        isCorrect: z.boolean(),
      })
    )
    .min(2, "Kamida 2 ta variant kerak")
    .max(8, "Ko'pi bilan 8 ta variant bo'lishi mumkin")
    .refine(
      (opts) => opts.filter((o) => o.isCorrect).length === 1,
      "Aynan bitta to'g'ri variantni belgilang"
    ),
});

const openSchema = z.object({
  kind: z.literal("open"),
  ...common,
  answers: z
    .array(
      z
        .object({
          text: md("Javob bo'sh bo'lmasligi kerak", MAX_ANSWER).transform((s) => s.trim()),
          matchMode: z.enum(["text", "number"]),
          tolerance: z
            .number({ error: "Xatolik son bo'lishi kerak" })
            .finite()
            .min(0, "Xatolik manfiy bo'lmasin")
            .nullish(),
        })
        .refine(
          (a) => a.matchMode === "text" || parseNumber(a.text) !== null,
          "Son rejimida javob son bo'lishi kerak (masalan 0.5 yoki 1/2)"
        )
        // Tolerance only means something for numbers.
        .transform((a) => ({
          ...a,
          tolerance: a.matchMode === "number" ? (a.tolerance ?? null) : null,
        }))
    )
    .min(1, "Kamida bitta to'g'ri javob kiriting")
    .max(20, "Ko'pi bilan 20 ta to'g'ri javob bo'lishi mumkin"),
});

export const testInputSchema = z.discriminatedUnion("kind", [
  closedSchema,
  openSchema,
]);

export type TestInput = z.output<typeof testInputSchema>;
export type TestInputRaw = z.input<typeof testInputSchema>;

/** Rule violation written for the teacher (shown as-is by the actions). */
export class TestRuleError extends Error {}

export function parseTestInput(raw: unknown): TestInput {
  const parsed = testInputSchema.safeParse(raw);
  if (!parsed.success) {
    throw new TestRuleError(parsed.error.issues[0]?.message ?? "Noto'g'ri ma'lumot");
  }
  return parsed.data;
}
