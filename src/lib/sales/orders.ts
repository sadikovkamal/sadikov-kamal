import "server-only";

import { and, eq, gt, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  courseEnrollments,
  courses,
  orders,
  promoCodes,
  students,
  teacherStudents,
  users,
  type Currency,
  type Order,
  type OrderMethod,
} from "@/db/schema";
import { audit } from "@/lib/audit";
import { upsertEnrollment } from "@/lib/courses/mutations";
import { getSettings } from "@/lib/settings";
import { createInvoiceLink, refundStarPayment, telegramAmount } from "@/lib/telegram/bot-api";
import { appButton, background, deliver } from "@/lib/telegram/notify";
import { formatPrice } from "./price";
import { findPromo, isEnrolled, paymentMethods, promoProblem, quote, SaleError, sellable } from "./shop";

/**
 * Orders: created in the Mini App, paid through Telegram (Click/Payme or
 * Stars) or by card transfer that the admin confirms. Whatever the way,
 * `settle` opens the course in the transaction that marks the order paid.
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAYLOAD = "order:";

/** Put the student in the admin's list (keeping an existing name) and in the course. */
async function grant(tx: Tx, course: { id: string; ownerId: string }, studentId: string) {
  const [s] = await tx
    .select({ first: students.firstName, last: students.lastName, username: students.tgUsername })
    .from(students)
    .where(eq(students.id, studentId));
  const fullName =
    [s?.first, s?.last].filter(Boolean).join(" ").trim().slice(0, 100) || s?.username || "O'quvchi";
  await tx
    .insert(teacherStudents)
    .values({ teacherId: course.ownerId, studentId, fullName })
    .onConflictDoUpdate({
      target: [teacherStudents.teacherId, teacherStudents.studentId],
      set: { removedAt: null, updatedAt: new Date() },
    });
  await upsertEnrollment(tx, course.id, studentId);
}

/** Mark a locked order paid, open the course, close the student's other open orders for it. */
async function settle(
  tx: Tx,
  order: Order,
  paid: Partial<Pick<Order, "telegramChargeId" | "providerChargeId" | "payerTelegramId">> = {}
) {
  const now = new Date();
  await tx
    .update(orders)
    .set({ ...paid, status: "paid", paidAt: now, decidedAt: now })
    .where(eq(orders.id, order.id));
  if (order.promoCodeId && order.method !== "free") {
    // A paid order always counts, even if the last use was taken meanwhile.
    await tx
      .update(promoCodes)
      .set({ useCount: sql`${promoCodes.useCount} + 1` })
      .where(eq(promoCodes.id, order.promoCodeId));
  }
  await tx
    .update(orders)
    .set({ status: "cancelled", decidedAt: now })
    .where(
      and(
        eq(orders.studentId, order.studentId),
        eq(orders.courseId, order.courseId),
        eq(orders.status, "pending"),
        ne(orders.id, order.id)
      )
    );
  const [course] = await tx
    .select({ id: courses.id, ownerId: courses.ownerId })
    .from(courses)
    .where(eq(courses.id, order.courseId));
  await grant(tx, course!, order.studentId);
}

/** Bot messages after a sale; never blocks or fails the request. */
async function announce(orderId: string, what: "paid" | "manual" | "cancelled" | "refunded") {
  const task = (async () => {
    const [[row], [admin]] = await Promise.all([
      db
        .select({
          number: orders.number,
          method: orders.method,
          amount: orders.amount,
          currency: orders.currency,
          courseId: courses.id,
          title: courses.title,
          telegramId: students.telegramId,
          name: sql<string>`coalesce(${teacherStudents.fullName}, ${students.firstName}, 'O''quvchi')`,
        })
        .from(orders)
        .innerJoin(courses, eq(courses.id, orders.courseId))
        .innerJoin(students, eq(students.id, orders.studentId))
        .leftJoin(
          teacherStudents,
          and(
            eq(teacherStudents.teacherId, courses.ownerId),
            eq(teacherStudents.studentId, students.id)
          )
        )
        .where(eq(orders.id, orderId)),
      db
        .select({ telegramId: users.telegramId })
        .from(users)
        .where(and(eq(users.isAdmin, true), isNull(users.disabledAt))),
    ]);
    if (!row) return;
    const price =
      row.method === "free" ? "bepul / promokod" : formatPrice(row.amount, row.currency);
    if (what === "paid") {
      await deliver(
        row.telegramId,
        `"${row.title}" kursi siz uchun ochildi.\n\n` +
          `Masalalarni ustozingiz tekshirishi uchun kurs sahifasida "Ustozni belgilash" tugmasini bosib, ` +
          `unga havola yuboring.`,
        appButton("Kursni ochish", `/tg/c/${row.courseId}`)
      );
    } else if (what === "cancelled") {
      await deliver(
        row.telegramId,
        `"${row.title}" kursi uchun №${row.number} buyurtmangiz tasdiqlanmadi. ` +
          `To'lov qilgan bo'lsangiz, bizga yozing: /paysupport`
      );
    } else if (what === "refunded") {
      await deliver(
        row.telegramId,
        `"${row.title}" kursi uchun №${row.number} buyurtma bekor qilindi, to'lov qaytarildi. Kurs yopildi.`
      );
    }
    if (admin?.telegramId && (what === "paid" || what === "manual")) {
      await deliver(
        admin.telegramId,
        what === "manual"
          ? `Yangi buyurtma №${row.number}: ${row.name} — "${row.title}", ${price} (karta orqali). ` +
              `To'lov tushganini tekshirib, panelda tasdiqlang: Buyurtmalar.`
          : `Kurs ochildi №${row.number}: ${row.name} — "${row.title}", ${price}.`
      );
    }
  })().catch((e) => console.error("[orders] announce:", e));
  await background(task);
}

export type OrderResult =
  | { status: "granted" }
  | { status: "invoice"; url: string }
  | { status: "manual"; number: number; amount: number; instructions: string };

/**
 * Buy (or claim) a course. A free price — 0 so'm or a 100% promo code —
 * opens it at once; otherwise one pending order per method is created or
 * refreshed and the student gets an invoice link / the card details.
 */
export async function placeOrder(
  studentId: string,
  courseId: string,
  input: { method?: unknown; promo?: unknown }
): Promise<OrderResult> {
  const promoRaw = typeof input.promo === "string" ? input.promo.trim() : "";
  // Read first: a second connection inside the transaction could wait for this one.
  const settings = await getSettings();
  const out = await db.transaction(async (tx) => {
    const course = await sellable(tx, courseId);
    // Double taps queue here and then see each other's order / enrollment.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`order:${studentId}:${course.id}`}, 0))`
    );
    if (await isEnrolled(tx, studentId, course.id)) {
      throw new SaleError(409, "Bu kurs sizda allaqachon ochiq");
    }
    const promo = promoRaw ? await findPromo(tx, promoRaw, course.id) : null;
    const price = quote(course, promo?.percentOff);

    if (price.free) {
      if (promo && course.priceUzs !== 0) await claimPromo(tx, promo.id);
      const [order] = await tx
        .insert(orders)
        .values({
          courseId: course.id,
          studentId,
          method: "free",
          currency: "UZS",
          listAmount: course.priceUzs ?? 0,
          amount: 0,
          promoCodeId: course.priceUzs !== 0 ? (promo?.id ?? null) : null,
        })
        .returning();
      await settle(tx, order!);
      return { order: order!, course, fresh: true, instructions: "" };
    }

    if (price.uzs === null) {
      throw new SaleError(409, "Bu kurs sotuvda emas. Uni faqat maxsus promokod bilan ochish mumkin.");
    }
    const method = paymentMethods(price, settings).find((m) => m === input.method);
    if (!method) throw new SaleError(400, "To'lov usulini tanlang");
    const currency: Currency = method === "stars" ? "XTR" : "UZS";
    const terms = {
      currency,
      listAmount: method === "stars" ? course.priceStars! : course.priceUzs!,
      amount: method === "stars" ? price.stars! : price.uzs,
      promoCodeId: promo?.id ?? null,
    };
    const [open] = await tx
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.studentId, studentId),
          eq(orders.courseId, course.id),
          eq(orders.method, method),
          eq(orders.status, "pending")
        )
      )
      .for("update");
    const [order] = open
      ? await tx.update(orders).set(terms).where(eq(orders.id, open.id)).returning()
      : await tx.insert(orders).values({ courseId: course.id, studentId, method, ...terms }).returning();
    return {
      order: order!,
      course,
      // The admin hears about a card order once, and again if its price changed.
      fresh: !open || open.amount !== terms.amount,
      instructions: settings.payment_instructions,
    };
  });

  const { order, course } = out;
  if (order.method === "free") {
    await announce(order.id, "paid");
    return { status: "granted" };
  }
  if (order.method === "manual") {
    if (out.fresh) await announce(order.id, "manual");
    return { status: "manual", number: order.number, amount: order.amount, instructions: out.instructions };
  }
  const link = await createInvoiceLink({
    // Telegram's caps: title 32, description 255 characters.
    title: course.title.length > 32 ? `${course.title.slice(0, 31)}…` : course.title,
    description: `"${course.title}" kursiga kirish. Buyurtma №${order.number}`.slice(0, 255),
    payload: `${PAYLOAD}${order.id}`,
    currency: order.currency,
    amount: order.amount,
  });
  if (!link.ok) {
    console.error(`[orders] createInvoiceLink failed: ${link.status} ${link.description}`);
    throw new SaleError(502, "To'lov oynasini ochib bo'lmadi. Birozdan keyin urinib ko'ring.");
  }
  return { status: "invoice", url: link.result };
}

/** Take one use of a promo code; the condition makes parallel claims safe. */
async function claimPromo(tx: Tx, promoId: string) {
  const [claimed] = await tx
    .update(promoCodes)
    .set({ useCount: sql`${promoCodes.useCount} + 1` })
    .where(
      and(
        eq(promoCodes.id, promoId),
        isNull(promoCodes.disabledAt),
        or(isNull(promoCodes.expiresAt), gt(promoCodes.expiresAt, new Date())),
        or(isNull(promoCodes.maxUses), lt(promoCodes.useCount, promoCodes.maxUses))
      )
    )
    .returning({ id: promoCodes.id });
  if (!claimed) throw new SaleError(409, "Promokod ishlatib bo'lingan");
}

// ---- Telegram payments (webhook) ---------------------------------------------

const orderIdOf = (payload: unknown) => {
  if (typeof payload !== "string" || !payload.startsWith(PAYLOAD)) return null;
  const id = payload.slice(PAYLOAD.length);
  return UUID.test(id) ? id : null;
};

/**
 * pre_checkout_query: the last word before the money moves. Returns the
 * refusal shown to the payer, or null to go ahead.
 */
export async function checkPayment(q: {
  invoice_payload?: unknown;
  currency?: unknown;
  total_amount?: unknown;
}): Promise<string | null> {
  const id = orderIdOf(q.invoice_payload);
  const stale = "Buyurtma eskirgan. Ilovani ochib, qaytadan sotib oling.";
  if (!id) return stale;
  const [row] = await db
    .select({ order: orders, courseStatus: courses.status, promo: promoCodes })
    .from(orders)
    .innerJoin(courses, eq(courses.id, orders.courseId))
    .leftJoin(promoCodes, eq(promoCodes.id, orders.promoCodeId))
    .where(eq(orders.id, id));
  if (!row || row.order.status !== "pending") return stale;
  const { order } = row;
  if (q.currency !== order.currency || q.total_amount !== telegramAmount(order.currency, order.amount)) {
    return stale;
  }
  if (row.courseStatus !== "published") return "Kurs hozir sotuvda emas";
  if (await isEnrolled(db, order.studentId, order.courseId)) return "Bu kurs allaqachon ochilgan";
  return row.promo ? promoProblem(row.promo) : null;
}

/**
 * successful_payment. Idempotent: Telegram repeats the update until the
 * webhook answers 200, and the charge id is unique. Throws on a database
 * failure so the webhook answers 500 and the update comes again.
 */
export async function recordPayment(
  payerTelegramId: number,
  p: {
    invoice_payload?: unknown;
    telegram_payment_charge_id?: unknown;
    provider_payment_charge_id?: unknown;
  }
): Promise<void> {
  const id = orderIdOf(p.invoice_payload);
  const charge = p.telegram_payment_charge_id;
  if (!id || typeof charge !== "string" || !charge) {
    console.error("[orders] payment without a known order:", p.invoice_payload);
    return;
  }
  const paid = {
    telegramChargeId: charge,
    providerChargeId:
      typeof p.provider_payment_charge_id === "string" ? p.provider_payment_charge_id : null,
    payerTelegramId,
  };
  const done = await db.transaction(async (tx) => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, id)).for("update");
    if (!order) {
      console.error("[orders] payment for a missing order:", id);
      return null;
    }
    const [seen] = await tx
      .select({ id: orders.id })
      .from(orders)
      .where(eq(orders.telegramChargeId, charge));
    if (seen) return null;
    if (order.status === "paid" || order.status === "refunded") {
      // Paid twice (two open invoice windows): keep a row to refund it by.
      const [extra] = await tx
        .insert(orders)
        .values({
          courseId: order.courseId,
          studentId: order.studentId,
          method: order.method,
          currency: order.currency,
          listAmount: order.listAmount,
          amount: order.amount,
          status: "paid",
          paidAt: new Date(),
          decidedAt: new Date(),
          ...paid,
        })
        .returning({ id: orders.id });
      return extra!.id;
    }
    await settle(tx, order, paid);
    return order.id;
  });
  if (done) await announce(done, "paid");
}

// ---- admin -------------------------------------------------------------------

async function lockOrder(tx: Tx, orderId: string): Promise<Order> {
  const [order] = UUID.test(orderId)
    ? await tx.select().from(orders).where(eq(orders.id, orderId)).for("update")
    : [];
  if (!order) throw new SaleError(404, "Buyurtma topilmadi");
  return order;
}

const auditOrder = (tx: Tx, adminId: string, action: string, o: Order) =>
  audit(tx, {
    actorId: adminId,
    action,
    targetType: "order",
    targetId: o.id,
    details: { number: o.number, amount: o.amount, currency: o.currency, method: o.method },
  });

/** The card transfer arrived: open the course. */
export async function confirmOrder(adminId: string, orderId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const order = await lockOrder(tx, orderId);
    if (order.status !== "pending" || order.method !== "manual") {
      throw new SaleError(409, "Bu buyurtma allaqachon yopilgan");
    }
    await settle(tx, order);
    await auditOrder(tx, adminId, "order.confirm", order);
  });
  await announce(orderId, "paid");
}

/** Turn down a pending order. Only a card order was announced, so only it is answered. */
export async function cancelOrder(adminId: string, orderId: string): Promise<void> {
  const order = await db.transaction(async (tx) => {
    const o = await lockOrder(tx, orderId);
    if (o.status !== "pending") throw new SaleError(409, "Bu buyurtma allaqachon yopilgan");
    await tx
      .update(orders)
      .set({ status: "cancelled", decidedAt: new Date() })
      .where(eq(orders.id, o.id));
    await auditOrder(tx, adminId, "order.cancel", o);
    return o;
  });
  if (order.method === "manual") await announce(orderId, "cancelled");
}

/**
 * Undo a paid order: Stars go back through Telegram; for so'm the admin
 * returns the money themselves (provider's cabinet / card) and this only
 * records it. The course closes unless another paid order still covers it.
 */
export async function refundOrder(adminId: string, orderId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const order = await lockOrder(tx, orderId);
    if (order.status !== "paid" || order.method === "free") throw new SaleError(409, "Faqat to'langan buyurtma qaytariladi");
    if (order.method === "stars") {
      const back = await refundStarPayment(order.payerTelegramId!, order.telegramChargeId!);
      // Refunded earlier but not recorded (we failed after the call): go on.
      if (!back.ok && !/CHARGE_ALREADY_REFUNDED/i.test(back.description)) {
        throw new SaleError(502, `Telegram qaytarmadi: ${back.description}`);
      }
    }
    await tx
      .update(orders)
      .set({ status: "refunded", decidedAt: new Date() })
      .where(eq(orders.id, order.id));
    const [other] = await tx
      .select({ id: orders.id })
      .from(orders)
      .where(
        and(
          eq(orders.studentId, order.studentId),
          eq(orders.courseId, order.courseId),
          eq(orders.status, "paid")
        )
      )
      .limit(1);
    if (!other) {
      await tx
        .update(courseEnrollments)
        .set({ removedAt: new Date() })
        .where(
          and(
            eq(courseEnrollments.courseId, order.courseId),
            eq(courseEnrollments.studentId, order.studentId),
            isNull(courseEnrollments.removedAt)
          )
        );
    }
    await auditOrder(tx, adminId, "order.refund", order);
  });
  await announce(orderId, "refunded");
}

export const ORDER_PAGE_SIZE = 50;

export type OrderFilter = "waiting" | "paid" | "closed" | "all";

/** Newest first. "waiting" = card transfers the admin has to confirm. */
export async function listOrders(ownerId: string, filter: OrderFilter, page = 1) {
  const where = and(
    eq(courses.ownerId, ownerId),
    filter === "waiting"
      ? and(eq(orders.status, "pending"), eq(orders.method, "manual"))
      : filter === "paid"
        ? eq(orders.status, "paid")
        : filter === "closed"
          ? inArray(orders.status, ["cancelled", "refunded"])
          : undefined
  );
  const [rows, [n]] = await Promise.all([
    db
      .select({
        id: orders.id,
        number: orders.number,
        status: orders.status,
        method: orders.method,
        currency: orders.currency,
        listAmount: orders.listAmount,
        amount: orders.amount,
        createdAt: orders.createdAt,
        paidAt: orders.paidAt,
        promo: promoCodes.code,
        courseId: courses.id,
        courseTitle: courses.title,
        studentId: students.id,
        inGroup: sql<boolean>`${teacherStudents.studentId} IS NOT NULL`,
        tgUsername: students.tgUsername,
        telegramId: students.telegramId,
        studentName: sql<string>`coalesce(${teacherStudents.fullName}, nullif(concat_ws(' ', ${students.firstName}, ${students.lastName}), ''), 'O''quvchi')`,
      })
      .from(orders)
      .innerJoin(courses, eq(courses.id, orders.courseId))
      .innerJoin(students, eq(students.id, orders.studentId))
      .leftJoin(promoCodes, eq(promoCodes.id, orders.promoCodeId))
      .leftJoin(
        teacherStudents,
        and(eq(teacherStudents.teacherId, courses.ownerId), eq(teacherStudents.studentId, students.id))
      )
      .where(where)
      .orderBy(sql`${orders.createdAt} DESC`, sql`${orders.number} DESC`)
      .limit(ORDER_PAGE_SIZE)
      .offset((page - 1) * ORDER_PAGE_SIZE),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(orders)
      .innerJoin(courses, eq(courses.id, orders.courseId))
      .where(where),
  ]);
  return { rows, total: n?.n ?? 0 };
}

/** Dashboard / orders header numbers. */
export async function salesSummary(ownerId: string) {
  const [row] = (await db.execute(sql`
    SELECT
      count(*) FILTER (WHERE o.status = 'pending' AND o.method = 'manual')::int AS waiting,
      count(*) FILTER (WHERE o.status = 'paid' AND o.amount > 0 AND o.paid_at > now() - interval '30 days')::int AS sold30,
      count(*) FILTER (WHERE o.status = 'paid' AND o.amount = 0 AND o.paid_at > now() - interval '30 days')::int AS given30,
      coalesce(sum(o.amount) FILTER (WHERE o.status = 'paid' AND o.currency = 'UZS' AND o.paid_at > now() - interval '30 days'), 0)::float8 AS uzs30,
      coalesce(sum(o.amount) FILTER (WHERE o.status = 'paid' AND o.currency = 'XTR' AND o.paid_at > now() - interval '30 days'), 0)::float8 AS stars30
    FROM orders o JOIN courses c ON c.id = o.course_id WHERE c.owner_id = ${ownerId}
  `)) as unknown as Array<{ waiting: number; sold30: number; given30: number; uzs30: number; stars30: number }>;
  return row!;
}

/** /paysupport answer (Telegram requires bots that take payments to have one). */
export async function paySupportText(): Promise<string> {
  const { support_contact } = await getSettings();
  return (
    "To'lov bo'yicha savol bo'lsa, buyurtma raqamini yozib yuboring" +
    (support_contact ? `: ${support_contact}` : ". Aloqa manzili tez orada qo'shiladi.")
  );
}

export type { OrderMethod };
