// Course sales, end to end against a real DB with a stubbed Bot API:
//   - shop list / offer page, promo quotes, Mini App deep links
//   - free course, 100% promo (single use under parallel claims),
//     discount, promo limits (other course, expired, stopped, used up)
//   - card transfer: order → admin confirms / rejects
//   - Telegram payment through the webhook: pre-checkout checks, payment
//     recorded once, paid twice, Stars refund closes the course
// Throwaway rows are deleted in `finally`.
//
// Run: NODE_OPTIONS=--conditions=react-server npx tsx scripts/sales-smoke.ts

import "../src/db/load-env";

import { createHmac } from "node:crypto";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "../src/db";
import {
  appSettings,
  auditLog,
  courseEnrollments,
  courses,
  orders,
  promoCodes,
  rateLimits,
  students,
  users,
} from "../src/db/schema";
import { addNode, addSteps, createCourse, updateCourse } from "../src/lib/courses/mutations";
import { cancelOrder, confirmOrder, listOrders, refundOrder, salesSummary } from "../src/lib/sales/orders";
import { createPromo, setPromoDisabled } from "../src/lib/sales/promo";
import { courseLink, parseStartParam } from "../src/lib/sales/links";
import { quote, SaleError } from "../src/lib/sales/shop";
import { saveSettings } from "../src/lib/settings";
import { GET as shopRoute } from "../src/app/api/tg/shop/route";
import { GET as offerRoute } from "../src/app/api/tg/shop/[id]/route";
import { POST as orderRoute } from "../src/app/api/tg/shop/[id]/order/route";
import { POST as promoRoute } from "../src/app/api/tg/promo/route";
import { GET as courseRoute } from "../src/app/api/tg/student/courses/[id]/route";
import { POST as webhook } from "../src/app/api/telegram/webhook/route";

const TOKEN = "123456:FAKE-sales-smoke-token";
process.env.TELEGRAM_BOT_TOKEN = TOKEN;
process.env.TELEGRAM_BOT_USERNAME = "smoke_bot";
process.env.TELEGRAM_WEBHOOK_SECRET = "hook-secret";
process.env.TELEGRAM_PAYMENT_PROVIDER_TOKEN = "provider:TEST";

const pendingTasks: Promise<unknown>[] = [];
const flush = async () => {
  while (pendingTasks.length) await Promise.all(pendingTasks.splice(0));
};
(globalThis as Record<symbol, unknown>)[Symbol.for("__cloudflare-context__")] = {
  cf: undefined,
  ctx: { waitUntil: (p: Promise<unknown>) => pendingTasks.push(p) },
  env: {},
};

// Stubbed Bot API: every call recorded; `failRefund` makes the next refund fail.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- smoke reads loose JSON
const api: Array<{ method: string; body: any }> = [];
let failRefund = false;
globalThis.fetch = (async (url: string, init?: RequestInit) => {
  const method = String(url).split("/").pop()!;
  api.push({ method, body: JSON.parse(String(init?.body)) });
  if (method === "refundStarPayment" && failRefund) {
    return new Response(JSON.stringify({ ok: false, description: "Bad Request: CHARGE_NOT_FOUND" }), { status: 400 });
  }
  const result = method === "createInvoiceLink" ? "https://t.me/$invoice" : true;
  return new Response(JSON.stringify({ ok: true, result }), { status: 200 });
}) as typeof fetch;
const to = (chatId: number) => api.filter((c) => c.method === "sendMessage" && c.body.chat_id === chatId).map((c) => c.body.text as string);

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}
const refused = (p: Promise<unknown>, status: number) =>
  p.then(
    () => false,
    (e) => e instanceof SaleError && e.status === status
  );

function initData(telegramId: number): string {
  const fields: Record<string, string> = {
    auth_date: String(Math.floor(Date.now() / 1000)),
    user: JSON.stringify({ id: telegramId, first_name: "Xaridor", last_name: String(telegramId % 100) }),
  };
  const dcs = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(TOKEN).digest();
  const hash = createHmac("sha256", secret).update(dcs).digest("hex");
  return new URLSearchParams({ ...fields, hash }).toString();
}

type Handler = (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;

async function call(handler: Handler | ((req: Request) => Promise<Response>), tgId: number, id = "", json?: unknown, query = "") {
  const res = await (handler as Handler)(
    new Request(`http://local.test/x${query}`, {
      method: json !== undefined ? "POST" : "GET",
      headers: { authorization: `tma ${initData(tgId)}`, "content-type": "application/json" },
      body: json !== undefined ? JSON.stringify(json) : undefined,
    }),
    { params: Promise.resolve({ id }) }
  );
  await flush();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- smoke reads loose JSON
  return { status: res.status, body: (await res.json()) as any };
}

async function hook(update: unknown, secret = "hook-secret") {
  const res = await webhook(
    new Request("http://local.test/api/telegram/webhook", {
      method: "POST",
      headers: { "x-telegram-bot-api-secret-token": secret },
      body: JSON.stringify(update),
    })
  );
  await flush();
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const TAG = Date.now();
const tg = (n: number) => 7_500_000_000_000 + (TAG % 1_000_000_000) * 100 + n;

async function main() {
  const ownerIds: string[] = [];
  const tgIds: number[] = [];
  const promoIds: string[] = [];
  const settingsBefore = await db.select().from(appSettings);
  const [seeded] = await db.select({ id: users.id, telegramId: users.telegramId }).from(users).where(eq(users.isAdmin, true));
  assert(seeded, "seeded admin missing — run npm run db:seed");
  try {
    const [owner] = await db
      .insert(users)
      .values({ email: `sales-smoke-${TAG}@local.test`, passwordHash: "!", fullName: "Sales smoke" })
      .returning();
    const A = owner!.id;
    ownerIds.push(A);
    // Sale messages go to the platform's admin.
    const adminTg = tg(1);
    await db.update(users).set({ telegramId: adminTg }).where(eq(users.id, seeded.id));

    const mk = async (title: string, priceUzs: number | null, priceStars: number | null = null) => {
      const id = await createCourse(A, title);
      const point = await addNode(A, "point", await addNode(A, "stage", await addNode(A, "chapter", id, "b"), "s"), "p");
      await addSteps(A, point, null, [{ kind: "text", bodyMd: "Salom" }]);
      await updateCourse(A, id, { status: "published", priceUzs, priceStars });
      return id;
    };
    const paid = await mk("Pullik kurs", 200_000, 500);
    const free = await mk("Bepul kurs", 0);
    const closed = await mk("Yopiq kurs", null);
    const buyer = (n: number) => {
      tgIds.push(tg(n));
      return tg(n);
    };
    const has = async (tgId: number, courseId: string) => (await call(courseRoute, tgId, courseId)).status === 200;
    const promo = async (input: Partial<Parameters<typeof createPromo>[1]>) => {
      const code = await createPromo(A, { code: "", courseId: null, percentOff: 100, maxUses: null, expiresAt: null, note: "", ...input });
      const [p] = await db.select({ id: promoCodes.id }).from(promoCodes).where(eq(promoCodes.code, code));
      promoIds.push(p!.id);
      return code;
    };

    // ---- [1] shop, quotes, links ---------------------------------------------
    const b1 = buyer(11);
    const shop = (await call(shopRoute, b1)).body.courses.map((c: { id: string }) => c.id);
    assert(shop.includes(paid) && shop.includes(free) && !shop.includes(closed), "priced courses listed, the rest not");
    assert(quote({ priceUzs: 1000, priceStars: 3 }, 50).stars === 2 && quote({ priceUzs: 1, priceStars: null }, 99).uzs === 1, "discount rounds, never to 0");
    const param = new URL(courseLink(paid, "SALE50")!).searchParams.get("startapp")!;
    const parsed = parseStartParam(param);
    assert(param.length <= 64 && parsed?.kind === "course" && parsed.courseId === paid && parsed.promo === "SALE50", "course link round-trips");
    await saveSettings({ payment_instructions: "", support_contact: "" });
    assert((await call(offerRoute, b1, paid)).body.methods.join() === "provider,stars", "no card details → no card transfer");
    await saveSettings({ payment_instructions: "Karta 8600", support_contact: "@help" });
    const offer = (await call(offerRoute, b1, paid)).body;
    assert(offer.methods.join() === "provider,stars,manual" && offer.price.uzs === 200_000 && !offer.enrolled, "offer");
    assert(offer.outline[0].title === "b" && offer.outline[0].stages[0] === "s" && offer.counts.total === 1, `outline ${JSON.stringify(offer.outline)}`);
    assert(!(await has(b1, paid)), "not bought → closed");
    console.log("[1] shop, offer, quotes, links");

    // ---- [2] free and promo ------------------------------------------------------
    assert((await call(orderRoute, b1, free, {})).body.status === "granted" && (await has(b1, free)), "free course opens at once");
    assert((await call(orderRoute, b1, free, {})).status === 409, "already open");
    assert((await call(orderRoute, b1, closed, { method: "manual" })).status === 409, "not on sale");
    const once = await promo({ courseId: closed, maxUses: 1 });
    assert((await call(promoRoute, b1, "", { code: once.toLowerCase() })).body.courseId === closed, "typed code → its course");
    assert((await call(promoRoute, b1, "", { code: "YOQKOD" })).status === 404, "unknown code");
    assert((await call(orderRoute, b1, paid, { promo: once })).status === 409, "code of another course");
    const many = await Promise.all([21, 22, 23, 24].map((n) => call(orderRoute, buyer(n), closed, { promo: once })));
    assert(many.filter((r) => r.status === 200).length === 1, `max_uses 1 under parallel claims (${many.map((r) => r.status)})`);
    const enrolled = await db.select().from(courseEnrollments).where(and(eq(courseEnrollments.courseId, closed), isNull(courseEnrollments.removedAt)));
    assert(enrolled.length === 1, "exactly one enrolled");
    const stopped = await promo({});
    await setPromoDisabled(A, promoIds.at(-1)!, true);
    assert((await call(orderRoute, b1, paid, { promo: stopped })).status === 409, "stopped code");
    const past = await promo({ expiresAt: new Date(Date.now() - 1000) });
    assert((await call(offerRoute, b1, paid, undefined, `?promo=${past}`)).body.promo.error, "expired code explained on the offer");
    console.log("[2] free course, promo codes: single use, wrong course, stopped, expired");

    // ---- [3] card transfer -----------------------------------------------------------
    const half = await promo({ percentOff: 50 });
    api.length = 0;
    const m = await call(orderRoute, b1, paid, { method: "manual", promo: half });
    assert(m.body.status === "manual" && m.body.amount === 100_000 && m.body.instructions === "Karta 8600", JSON.stringify(m.body));
    assert(to(adminTg).length === 1 && /Yangi buyurtma/.test(to(adminTg)[0]!), "admin told");
    await call(orderRoute, b1, paid, { method: "manual", promo: half });
    assert(to(adminTg).length === 1 && (await listOrders(A, "waiting")).total === 1, "a second tap makes no second order");
    assert(!(await has(b1, paid)), "closed until confirmed");
    const [w] = (await listOrders(A, "waiting")).rows;
    await cancelOrder(A, w!.id);
    await flush();
    assert(to(b1).some((t) => /tasdiqlanmadi/.test(t)), "rejection told");
    assert(await refused(confirmOrder(A, w!.id), 409), "a rejected order can't be confirmed");
    await call(orderRoute, b1, paid, { method: "manual", promo: half });
    const [w2] = (await listOrders(A, "waiting")).rows;
    await confirmOrder(A, w2!.id);
    await flush();
    assert(await has(b1, paid), "confirmed → open");
    assert(await refused(confirmOrder(A, w2!.id), 409), "confirmed once");
    const [used] = await db.select({ n: promoCodes.useCount }).from(promoCodes).where(eq(promoCodes.code, half));
    assert(used!.n === 1, `promo counted when paid (${used!.n})`);
    const sum = await salesSummary(A);
    assert(sum.sold30 === 1 && sum.uzs30 === 100_000 && sum.given30 === 2 && sum.waiting === 0, JSON.stringify(sum));
    await refundOrder(A, w2!.id);
    assert(!(await has(b1, paid)), "refund closes the course");
    console.log("[3] card transfer: order, reject, confirm, discount, refund");

    // ---- [4] Telegram payments through the webhook --------------------------------------
    const b2 = buyer(12);
    api.length = 0;
    const inv = await call(orderRoute, b2, paid, { method: "stars" });
    const sentInvoice = api.find((c) => c.method === "createInvoiceLink")!.body;
    assert(inv.body.status === "invoice" && sentInvoice.currency === "XTR" && sentInvoice.prices[0].amount === 500, "Stars invoice");
    const payload = sentInvoice.payload as string;
    await call(orderRoute, buyer(13), paid, { method: "provider" });
    const click = api.filter((c) => c.method === "createInvoiceLink").at(-1)!.body;
    assert(click.currency === "UZS" && click.prices[0].amount === 20_000_000 && click.provider_token === "provider:TEST", "so'm in tiyin, with the provider token");
    const check = (extra: object) =>
      hook({ pre_checkout_query: { id: "q", from: { id: b2 }, invoice_payload: payload, currency: "XTR", total_amount: 500, ...extra } });
    assert((await hook({ pre_checkout_query: { id: "q" } }, "wrong")).status === 401, "webhook secret");
    const okq = (await check({})).body;
    assert(okq.method === "answerPreCheckoutQuery" && okq.ok === true, "pre-checkout ok");
    assert((await check({ total_amount: 1 })).body.ok === false, "wrong amount refused");
    assert((await check({ invoice_payload: "order:nope" })).body.ok === false, "unknown order refused");
    await updateCourse(A, paid, { status: "draft" });
    assert((await check({})).body.ok === false, "closed course refused");
    await updateCourse(A, paid, { status: "published" });
    const pay = (charge: string) =>
      hook({
        message: {
          chat: { id: b2, type: "private" },
          from: { id: b2, first_name: "X" },
          successful_payment: { currency: "XTR", total_amount: 500, invoice_payload: payload, telegram_payment_charge_id: charge, provider_payment_charge_id: "p" },
        },
      });
    const charge = `ch1-${TAG}`;
    const twice = await Promise.all([pay(charge), pay(charge)]);
    assert(twice.every((r) => r.status === 200) && (await has(b2, paid)), "paid → open");
    const [s2] = await db.select({ id: students.id }).from(students).where(eq(students.telegramId, b2));
    const mine = () => db.select().from(orders).where(eq(orders.studentId, s2!.id));
    assert((await mine()).filter((o) => o.status === "paid").length === 1, "the same update twice → one payment");
    assert((await check({})).body.ok === false, "a paid order can't be paid again");
    await pay(`ch2-${TAG}`);
    assert((await mine()).filter((o) => o.status === "paid").length === 2, "a second charge is kept to refund it");
    const [o1, o2] = (await mine()).filter((o) => o.status === "paid");
    failRefund = true;
    assert(await refused(refundOrder(A, o1!.id), 502), "Telegram refused → nothing recorded");
    failRefund = false;
    assert((await mine()).filter((o) => o.status === "paid").length === 2, "still paid");
    await refundOrder(A, o1!.id);
    const r = api.filter((c) => c.method === "refundStarPayment").at(-1)!.body;
    assert(r.user_id === b2 && r.telegram_payment_charge_id === o1!.telegramChargeId, "Stars sent back to the payer");
    assert(await has(b2, paid), "the other payment still covers the course");
    await refundOrder(A, o2!.id);
    await flush();
    assert(!(await has(b2, paid)), "last refund closes the course");
    assert((await hook({ message: { text: "/paysupport", chat: { id: b2, type: "private" }, from: { id: b2, first_name: "X" } } })).body.text.includes("@help"), "/paysupport");
    console.log("[4] Telegram payments: invoice, pre-checkout, idempotent, paid twice, Stars refund");
  } finally {
    await flush();
    await db.update(users).set({ telegramId: seeded.telegramId }).where(eq(users.id, seeded.id));
    await db.delete(appSettings);
    if (settingsBefore.length) await db.insert(appSettings).values(settingsBefore);
    if (ownerIds.length) {
      const cids = (await db.select({ id: courses.id }).from(courses).where(inArray(courses.ownerId, ownerIds))).map((c) => c.id);
      if (cids.length) await db.delete(orders).where(inArray(orders.courseId, cids));
      if (promoIds.length) await db.delete(promoCodes).where(inArray(promoCodes.id, promoIds));
      await db.delete(auditLog).where(inArray(auditLog.actorId, ownerIds));
      await db.delete(courses).where(inArray(courses.ownerId, ownerIds));
    }
    if (tgIds.length) {
      const sids = (await db.select({ id: students.id }).from(students).where(inArray(students.telegramId, tgIds))).map((s) => s.id);
      const keys = [...tgIds.map((t) => `api:tg${t}`), ...sids.flatMap((id) => [`order:${id}`, `promo:${id}`])];
      await db.delete(rateLimits).where(inArray(rateLimits.key, keys));
      await db.delete(students).where(inArray(students.telegramId, tgIds));
    }
    if (ownerIds.length) await db.delete(users).where(inArray(users.id, ownerIds));
  }
  console.log("\nSales smoke: PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error("Sales smoke FAILED:", e);
  process.exit(1);
});
