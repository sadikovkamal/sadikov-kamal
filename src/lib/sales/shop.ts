import "server-only";

import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { courseEnrollments, coursePrograms, courses, orders, promoCodes, type OrderMethod } from "@/db/schema";
import { PROGRAM_JSON, type ProgramRef } from "@/lib/courses/student";
import { getSettings, type Settings } from "@/lib/settings";
import { resolveImageRefs } from "@/lib/storage/image-ref";
import { getR2PublicUrlOrEmpty } from "@/lib/storage/r2";
import { PROMO_CODE } from "./links";

/** Courses on sale in the Mini App: list, offer page, promo quotes. */

/** Refusal: the HTTP status the route answers and a message for the student. */
export class SaleError extends Error {
  constructor(
    public status: 400 | 404 | 409 | 502,
    message: string
  ) {
    super(message);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const COUNTS = sql`
  SELECT count(*)::int AS total,
    count(*) FILTER (WHERE s.kind = 'problem')::int AS problems,
    count(*) FILTER (WHERE s.kind = 'test')::int AS tests,
    count(*) FILTER (WHERE s.kind = 'video')::int AS videos
  FROM course_steps s
  JOIN course_points p ON p.id = s.point_id
  JOIN course_stages st ON st.id = p.stage_id
  JOIN course_chapters ch ON ch.id = st.chapter_id
  WHERE ch.course_id = c.id AND s.hidden_at IS NULL`;

/** Published courses with a price that the student doesn't have yet. */
export async function listShop(studentId: string) {
  const rows = (await db.execute(sql`
    SELECT c.id, c.title, c.outcome, ${PROGRAM_JSON} AS program,
      c.price_uzs, c.price_stars, n.problems, n.tests, n.videos
    FROM courses c LEFT JOIN course_programs g ON g.id = c.program_id CROSS JOIN LATERAL (${COUNTS}) n
    WHERE c.status = 'published' AND c.price_uzs IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM course_enrollments e
        WHERE e.course_id = c.id AND e.student_id = ${studentId} AND e.removed_at IS NULL)
    -- Programs and their courses in order; the rest newest first.
    ORDER BY g.position NULLS LAST, g.id, CASE WHEN g.id IS NOT NULL THEN c.position END,
      c.first_published_at DESC NULLS LAST, c.id
  `)) as unknown as Array<{
    id: string;
    title: string;
    outcome: string | null;
    program: ProgramRef | null;
    price_uzs: number;
    price_stars: number | null;
    problems: number;
    tests: number;
    videos: number;
  }>;
  return rows.map(({ price_uzs, price_stars, ...r }) => ({
    ...r,
    priceUzs: price_uzs,
    priceStars: price_stars,
  }));
}

export type Reader = Pick<typeof db, "select">;

/** A published course as something to buy or claim; throws 404. */
export async function sellable(tx: Reader, courseId: string) {
  const [c] = UUID.test(courseId)
    ? await tx
        .select({
          id: courses.id,
          ownerId: courses.ownerId,
          title: courses.title,
          descriptionMd: courses.descriptionMd,
          outcome: courses.outcome,
          requires: courses.requires,
          programId: courses.programId,
          priceUzs: courses.priceUzs,
          priceStars: courses.priceStars,
        })
        .from(courses)
        .where(and(eq(courses.id, courseId), eq(courses.status, "published")))
    : [];
  if (!c) throw new SaleError(404, "Kurs topilmadi yoki yopilgan");
  return c;
}

export async function isEnrolled(tx: Reader, studentId: string, courseId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: courseEnrollments.studentId })
    .from(courseEnrollments)
    .where(
      and(
        eq(courseEnrollments.courseId, courseId),
        eq(courseEnrollments.studentId, studentId),
        isNull(courseEnrollments.removedAt)
      )
    );
  return !!row;
}

export const normalizePromo = (raw: string) => raw.replace(/\s+/g, "").toUpperCase();

/** Why a promo code can't be used now, or null. */
export function promoProblem(
  p: Pick<typeof promoCodes.$inferSelect, "disabledAt" | "expiresAt" | "maxUses" | "useCount">,
  now = new Date()
): string | null {
  if (p.disabledAt) return "Bu promokod to'xtatilgan";
  if (p.expiresAt && p.expiresAt <= now) return "Promokod muddati tugagan";
  if (p.maxUses !== null && p.useCount >= p.maxUses) return "Promokod ishlatib bo'lingan";
  return null;
}

/** The usable promo code for this course; throws with the reason. */
export async function findPromo(tx: Reader, raw: string, courseId?: string) {
  const code = normalizePromo(raw);
  const [p] = PROMO_CODE.test(code)
    ? await tx.select().from(promoCodes).where(eq(promoCodes.code, code))
    : [];
  if (!p) throw new SaleError(404, "Bunday promokod yo'q");
  const problem = promoProblem(p);
  if (problem) throw new SaleError(409, problem);
  if (courseId && p.courseId && p.courseId !== courseId) {
    throw new SaleError(409, "Bu promokod boshqa kurs uchun");
  }
  return p;
}

/**
 * What the student pays. `uzs` / `stars` null = that currency isn't
 * offered; both null and not free = the course isn't on sale (it can
 * still be opened with a 100% promo code).
 */
export function quote(
  course: { priceUzs: number | null; priceStars: number | null },
  percentOff = 0
): { free: boolean; uzs: number | null; stars: number | null } {
  if (percentOff >= 100 || course.priceUzs === 0) return { free: true, uzs: 0, stars: 0 };
  const cut = (n: number) => Math.max(1, Math.round((n * (100 - percentOff)) / 100));
  const onSale = course.priceUzs !== null;
  return {
    free: false,
    uzs: onSale ? cut(course.priceUzs!) : null,
    stars: onSale && course.priceStars !== null ? cut(course.priceStars) : null,
  };
}

/** Ways to pay that are set up now, for a price with these currencies. */
export function paymentMethods(
  price: { uzs: number | null; stars: number | null },
  settings: Settings
) {
  const list: Exclude<OrderMethod, "free">[] = [];
  if (price.uzs !== null && process.env.TELEGRAM_PAYMENT_PROVIDER_TOKEN) list.push("provider");
  if (price.stars !== null) list.push("stars");
  if (price.uzs !== null && settings.payment_instructions) list.push("manual");
  return list;
}

/** The offer page: description, outline, price with the promo applied. */
export async function getOffer(studentId: string, courseId: string, promo?: string | null) {
  const course = await sellable(db, courseId);
  const [settings, enrolled, [program], requires, outline, [counts], [pending], applied] = await Promise.all([
    getSettings(),
    isEnrolled(db, studentId, course.id),
    course.programId
      ? db
          .select({ title: coursePrograms.title, grade: coursePrograms.grade })
          .from(coursePrograms)
          .where(eq(coursePrograms.id, course.programId))
      : [],
    // Advice only; a course that can't be opened yet is no advice.
    course.requires.length
      ? db
          .select({ id: courses.id, title: courses.title })
          .from(courses)
          .where(
            and(
              eq(courses.ownerId, course.ownerId),
              eq(courses.status, "published"),
              inArray(courses.externalId, course.requires)
            )
          )
          .orderBy(asc(courses.position), asc(courses.id))
      : [],
    db.execute(sql`
      SELECT ch.title, ch.outcome, ch.optional, -- json: the driver leaves Postgres arrays unparsed in raw queries
        coalesce(json_agg(st.title ORDER BY st.position, st.id) FILTER (WHERE st.id IS NOT NULL), '[]') AS stages
      FROM course_chapters ch LEFT JOIN course_stages st ON st.chapter_id = ch.id
      WHERE ch.course_id = ${course.id} GROUP BY ch.id ORDER BY ch.position, ch.id
    `) as unknown as Promise<
      Array<{ title: string; outcome: string | null; optional: boolean; stages: string[] }>
    >,
    db.execute(sql`SELECT n.* FROM courses c CROSS JOIN LATERAL (${COUNTS}) n WHERE c.id = ${course.id}`) as unknown as Promise<
      Array<{ total: number; problems: number; tests: number; videos: number }>
    >,
    db
      .select({ number: orders.number, amount: orders.amount })
      .from(orders)
      .where(
        and(
          eq(orders.courseId, course.id),
          eq(orders.studentId, studentId),
          eq(orders.status, "pending"),
          eq(orders.method, "manual")
        )
      ),
    promo
      ? findPromo(db, promo, course.id).then(
          (p) => ({ code: p.code, percentOff: p.percentOff, error: null }),
          (e) => {
            if (!(e instanceof SaleError)) throw e;
            return { code: normalizePromo(promo), percentOff: 0, error: e.message };
          }
        )
      : null,
  ]);
  const price = quote(course, applied?.percentOff);
  return {
    course: {
      id: course.id,
      title: course.title,
      outcome: course.outcome,
      program: program ?? null,
      descriptionMd: resolveImageRefs(course.descriptionMd, getR2PublicUrlOrEmpty()),
      priceUzs: course.priceUzs,
      priceStars: course.priceStars,
    },
    /** Courses to take first (a recommendation, not a gate). */
    requires,
    counts: counts!,
    outline: [...outline],
    enrolled,
    promo: applied,
    price,
    methods: price.free ? [] : paymentMethods(price, settings),
    /** Card-transfer order waiting for the admin, with what to do. */
    pending: pending ? { ...pending, instructions: settings.payment_instructions } : null,
    supportContact: settings.support_contact || null,
  };
}

export type Offer = Awaited<ReturnType<typeof getOffer>>;
