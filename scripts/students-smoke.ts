// Phase 4.3 students + invites + Mini App auth, against a real DB with a
// fake bot token and a stubbed fetch (no Telegram calls):
//   - add by Telegram ID, duplicate, rename/remove, owner isolation,
//     one student in two groups, removal keeps the link row
//   - invites: join, idempotent re-open, max uses, expired, revoked,
//     invalid, parallel redemption never exceeds max_uses
//   - requireTelegramUser: teacher / student / both / blocked teacher /
//     unknown / forged initData; /api/tg/me with start_param
//   - notify: 429 retried after retry_after, 403 -> bot_blocked_at,
//     delivery clears it
// Throwaway rows are deleted in `finally`.
//
// Run: NODE_OPTIONS=--conditions=react-server npx tsx scripts/students-smoke.ts

import "../src/db/load-env";

import { createHmac } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db } from "../src/db";
import { invites, students, teacherStudents, users } from "../src/db/schema";
import {
  addStudent,
  answerStudentRequest,
  cancelStudentRequest,
  createInvite,
  markBotStarted,
  redeemInvite,
  removeStudent,
  renameStudent,
  requestStudent,
  revokeInvite,
  StudentConflictError,
} from "../src/lib/students/mutations";
import {
  listActiveInvites,
  listRequestsFor,
  listStudentRequests,
  listStudents,
} from "../src/lib/students/queries";
import { requireTelegramUser } from "../src/lib/telegram/request";
import { notify } from "../src/lib/telegram/notify";
import { GET as meRoute } from "../src/app/api/tg/me/route";

const TOKEN = "123456:FAKE-students-smoke-token";
process.env.TELEGRAM_BOT_TOKEN = TOKEN;
delete process.env.TELEGRAM_API_BASE;

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

async function rejects(fn: () => Promise<unknown>, label: string, cls?: new () => Error) {
  try {
    await fn();
  } catch (e) {
    if (cls) assert(e instanceof cls, `${label}: wrong error ${e}`);
    return;
  }
  throw new Error(`expected rejection: ${label}`);
}

/** initData signed like Telegram does (node:crypto, independent of the code). */
function initData(user: object, extra: Record<string, string> = {}, token = TOKEN): string {
  const fields: Record<string, string> = {
    auth_date: String(Math.floor(Date.now() / 1000)),
    user: JSON.stringify(user),
    ...extra,
  };
  const dcs = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  const hash = createHmac("sha256", secret).update(dcs).digest("hex");
  return new URLSearchParams({ ...fields, hash }).toString();
}

const req = (raw?: string) =>
  new Request("http://local.test/api/tg/me", {
    headers: raw === undefined ? {} : { authorization: `tma ${raw}` },
  });

// Stubbed Bot API: queued [status, body] replies, default = delivered.
const replies: Array<[number, object]> = [];
const sent: Array<{ chat_id: number; text: string }> = [];
globalThis.fetch = (async (_url: string, init?: RequestInit) => {
  sent.push(JSON.parse(String(init?.body)));
  const [status, body] = replies.shift() ?? [200, { ok: true, result: {} }];
  return new Response(JSON.stringify(body), { status });
}) as typeof fetch;

async function main() {
  const tag = Date.now();
  const tg = (n: number) => 7_000_000_000_000 + (tag % 1_000_000_000) * 100 + n;
  const teacherIds: string[] = [];
  const tgIds: number[] = [];
  const mkTeacher = async (n: number, disabled = false) => {
    const [u] = await db
      .insert(users)
      .values({
        email: `students-smoke-${n}-${tag}@local.test`,
        passwordHash: "x",
        fullName: `Students smoke ${n}`,
        isTeacher: true,
        telegramId: tg(n),
        disabledAt: disabled ? new Date() : null,
      })
      .returning({ id: users.id });
    teacherIds.push(u!.id);
    tgIds.push(tg(n));
    return u!.id;
  };
  const studentTg = (n: number) => {
    tgIds.push(tg(n));
    return tg(n);
  };

  try {
    const A = await mkTeacher(1);
    const B = await mkTeacher(2);
    await mkTeacher(3, true);

    // ---- add / duplicate / isolation ------------------------------------
    const s1 = await addStudent(A, { telegramId: studentTg(10), fullName: "Ali Valiyev" });
    await rejects(
      () => addStudent(A, { telegramId: tg(10), fullName: "Ali again" }),
      "duplicate add",
      StudentConflictError
    );
    assert((await listStudents(A)).map((s) => s.id).join() === s1, "A sees s1");
    assert((await listStudents(B)).length === 0, "B sees nobody");
    await rejects(() => renameStudent(B, s1, "Hacked"), "B can't rename A's student");
    await rejects(() => removeStudent(B, s1), "B can't remove A's student");
    console.log("[1] add by ID, duplicate, owner isolation");

    const s1b = await addStudent(B, { telegramId: tg(10), fullName: "Ali (B guruhi)" });
    assert(s1b === s1, "same students row for both teachers");
    assert((await listStudents(A))[0]!.fullName === "Ali Valiyev", "A keeps its own name");
    assert((await listStudents(B))[0]!.fullName === "Ali (B guruhi)", "B has its own name");
    await renameStudent(A, s1, "Ali V.");
    assert((await listStudents(B))[0]!.fullName === "Ali (B guruhi)", "rename is per teacher");
    console.log("[2] one student in two groups");

    await removeStudent(A, s1);
    assert((await listStudents(A)).length === 0, "removed from A");
    assert((await listStudents(B)).length === 1, "still in B");
    const links = await db.select().from(teacherStudents).where(eq(teacherStudents.studentId, s1));
    assert(links.length === 2 && links.some((l) => l.removedAt), "link row kept with removed_at");
    await rejects(() => removeStudent(A, s1), "double remove");
    await addStudent(A, { telegramId: tg(10), fullName: "Ali qaytdi" });
    assert((await listStudents(A))[0]!.fullName === "Ali qaytdi", "re-add restores link");
    console.log("[3] remove keeps history, re-add restores");

    // ---- invites ----------------------------------------------------------
    const prof = (n: number) => ({ id: studentTg(n), first_name: `Talaba${n}`, last_name: "T", username: `t${n}` });
    const inv = await createInvite(A, { days: 1, maxUses: 2 });
    const r1 = await redeemInvite(inv, prof(20));
    assert(r1.ok && r1.joined && r1.teacherId === A, "first redemption joins A");
    const again = await redeemInvite(inv, prof(20));
    assert(again.ok && !again.joined, "re-open is idempotent");
    const [row] = await db.select().from(invites).where(eq(invites.token, inv));
    assert(row!.useCount === 1, `re-open uses nothing (${row!.useCount})`);
    const joined = (await listStudents(A)).find((s) => s.telegramId === tg(20));
    assert(joined?.fullName === "Talaba20 T" && joined.tgUsername === "t20", "name from Telegram");
    assert((await redeemInvite(inv, prof(21))).ok, "second use");
    const full = await redeemInvite(inv, prof(22));
    assert(!full.ok && full.reason === "used_up", `max uses (${JSON.stringify(full)})`);
    assert(!(await listActiveInvites(A)).some((i) => i.token === inv), "used-up invite not listed");
    // The existing B student joins A through a link too.
    const invB = await createInvite(B, { days: 1, maxUses: 5 });
    assert((await redeemInvite(invB, prof(20))).ok, "A's student joins B as well");

    const expired = await createInvite(A, { days: 1, maxUses: 5 });
    await db.update(invites).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(invites.token, expired));
    const ex = await redeemInvite(expired, prof(23));
    assert(!ex.ok && ex.reason === "expired", "expired");

    const revoked = await createInvite(A, { days: 1, maxUses: 5 });
    const [rv] = await db.select().from(invites).where(eq(invites.token, revoked));
    await rejects(() => revokeInvite(B, rv!.id), "B can't revoke A's invite");
    await revokeInvite(A, rv!.id);
    const rr = await redeemInvite(revoked, prof(23));
    assert(!rr.ok && rr.reason === "revoked", "revoked");
    const bad = await redeemInvite("not-a-real-token-xxxxx", prof(23));
    assert(!bad.ok && bad.reason === "invalid", "invalid token");
    assert(
      (await db.select().from(students).where(eq(students.telegramId, tg(23)))).length === 0,
      "failed redemptions create no student"
    );

    const race = await createInvite(A, { days: 1, maxUses: 3 });
    const results = await Promise.all([30, 31, 32, 33, 34, 35, 36, 37].map((n) => redeemInvite(race, prof(n))));
    const [rc] = await db.select().from(invites).where(eq(invites.token, race));
    assert(results.filter((r) => r.ok).length === 3 && rc!.useCount === 3, "parallel: exactly max_uses");
    console.log("[4] invites: join, idempotent, max uses, expired, revoked, invalid, parallel");

    // ---- requireTelegramUser ---------------------------------------------
    const status = async (raw: string | undefined, role: "teacher" | "student") => {
      const r = await requireTelegramUser(req(raw), role);
      return r.ok ? 200 : r.response.status;
    };
    const u = (n: number) => ({ id: tg(n), first_name: "X" });
    assert((await status(initData(u(1)), "teacher")) === 200, "teacher A ok");
    assert((await status(initData(u(1)), "student")) === 403, "teacher A not a student yet");
    assert((await status(initData(u(10)), "student")) === 200, "student ok");
    assert((await status(initData(u(10)), "teacher")) === 403, "student is not a teacher");
    await addStudent(B, { telegramId: tg(1), fullName: "A o'qituvchi, B o'quvchisi" });
    assert((await status(initData(u(1)), "teacher")) === 200, "both: teacher");
    assert((await status(initData(u(1)), "student")) === 200, "both: student");
    assert((await status(initData(u(3)), "teacher")) === 403, "blocked teacher refused");
    assert((await status(initData(u(99)), "student")) === 403, "unknown refused");
    assert((await status(initData(u(1), {}, "999:other-token"), "teacher")) === 401, "forged → 401");
    assert((await status(initData(u(1)).replace("X", "Y"), "teacher")) === 401, "tampered → 401");
    assert((await status(undefined, "teacher")) === 401, "no header → 401");
    const okA = await requireTelegramUser(req(initData(u(1))), "teacher");
    assert(okA.ok && okA.account.id === A, "account id = teacher id");
    console.log("[5] requireTelegramUser: teacher / student / both / blocked / unknown / forged");

    // /api/tg/me: roles + invite through start_param (+ greeting sent)
    const meInv = await createInvite(B, { days: 1, maxUses: 1 });
    sent.length = 0;
    const me = await meRoute(req(initData({ ...u(40), allows_write_to_pm: true }, { start_param: meInv })));
    tgIds.push(tg(40));
    const meBody = await me.json();
    assert(me.status === 200 && meBody.student && !meBody.teacher && meBody.invite === "ok", `me ${JSON.stringify(meBody)}`);
    assert(sent.length === 1 && sent[0]!.chat_id === tg(40), "welcome message sent");
    const [st40] = await db.select().from(students).where(eq(students.telegramId, tg(40)));
    assert(st40?.botStartedAt, "write access marks bot started");
    const meAgain = await (await meRoute(req(initData(u(40), { start_param: meInv })))).json();
    assert(meAgain.invite === "ok" && sent.length === 1, "reload: no second use, no second greeting");
    const meBoth = await (await meRoute(req(initData(u(1))))).json();
    assert(meBoth.teacher && meBoth.student && meBoth.invite === undefined, "me: both roles");
    assert((await meRoute(req(initData(u(1), {}, "999:x")))).status === 401, "me: forged → 401");
    console.log("[6] /api/tg/me: invite via start_param, roles");

    // Add by ID = a request the student accepts (nothing linked before).
    await requestStudent(A, { telegramId: tg(50), fullName: "So'rov 1" });
    await requestStudent(A, { telegramId: tg(50), fullName: "So'rov 2" });
    const reqs = await listStudentRequests(A);
    assert(reqs.filter((x) => x.telegramId === tg(50)).length === 1, "re-asking keeps one request");
    assert(!(await listStudents(A)).some((x) => x.telegramId === tg(50)), "not in the group before consent");
    const forMe = await listRequestsFor(tg(50));
    assert(forMe.length === 1 && forMe[0]!.teacherName.length > 0, "student sees the request");
    assert((await answerStudentRequest(forMe[0]!.id, u(51), true)) === null, "another account can't accept it");
    tgIds.push(tg(50));
    assert((await answerStudentRequest(forMe[0]!.id, u(50), true)) !== null, "accepted");
    const accepted = (await listStudents(A)).find((x) => x.telegramId === tg(50));
    assert(accepted?.fullName === "So'rov 2", "joined under the teacher's latest name");
    assert((await listRequestsFor(tg(50))).length === 0, "request gone after answer");
    await rejects(
      () => requestStudent(A, { telegramId: tg(50), fullName: "x" }),
      "already a member → conflict",
      StudentConflictError
    );
    await requestStudent(A, { telegramId: tg(52), fullName: "Rad" });
    const [r52] = await listRequestsFor(tg(52));
    assert((await answerStudentRequest(r52!.id, u(52), false)) !== null, "declined");
    assert(!(await listStudents(A)).some((x) => x.telegramId === tg(52)), "declined → not linked");
    await requestStudent(A, { telegramId: tg(53), fullName: "Bekor" });
    const [r53] = await listStudentRequests(A);
    await cancelStudentRequest(A, r53!.id);
    assert((await listRequestsFor(tg(53))).length === 0, "teacher cancelled");
    console.log("[6b] add by ID asks the student first: accept / decline / cancel");

    // ---- notify ------------------------------------------------------------
    replies.push([403, { ok: false, description: "Forbidden: bot was blocked by the user" }]);
    await notify(tg(10), "hi");
    let [st] = await db.select().from(students).where(eq(students.telegramId, tg(10)));
    assert(st?.botBlockedAt, "403 blocked → bot_blocked_at");
    replies.push(
      [429, { ok: false, description: "Too Many Requests", parameters: { retry_after: 1 } }],
      [200, { ok: true, result: {} }]
    );
    sent.length = 0;
    const t0 = Date.now();
    await notify(tg(10), "hi");
    assert(sent.length === 2 && Date.now() - t0 >= 900, "429 retried after retry_after");
    [st] = await db.select().from(students).where(eq(students.telegramId, tg(10)));
    assert(!st!.botBlockedAt && st!.botStartedAt, "delivery clears blocked, marks started");
    replies.push([403, { ok: false, description: "Forbidden: bot can't initiate conversation with a user" }]);
    await notify(tg(21), "hi");
    [st] = await db.select().from(students).where(eq(students.telegramId, tg(21)));
    assert(!st!.botBlockedAt, "never-started 403 is not 'blocked'");
    await db.update(students).set({ botBlockedAt: new Date() }).where(eq(students.telegramId, tg(21)));
    await markBotStarted(tg(21));
    [st] = await db.select().from(students).where(eq(students.telegramId, tg(21)));
    assert(st!.botStartedAt && !st!.botBlockedAt, "/start clears blocked");
    console.log("[7] notify: 429 retry, 403 → bot_blocked_at, /start");
  } finally {
    if (teacherIds.length) await db.delete(users).where(inArray(users.id, teacherIds));
    if (tgIds.length) await db.delete(students).where(inArray(students.telegramId, tgIds));
  }
  console.log("\nStudents smoke: PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error("Students smoke FAILED:", e);
  process.exit(1);
});
