// Telegram foundation smoke (pure: no network, fetch is stubbed).
//   - verifyInitData: valid, tampered, wrong token, missing hash, expired,
//     future, duplicate keys, bad user
//   - webhook secret check + /start, /help reply payloads
//   - Bot API client: 429 retry_after once, 403 blocked, token scrubbing
//
// Run: npx tsx scripts/telegram-smoke.ts

import { createHmac } from "node:crypto";
import { verifyInitData } from "../src/lib/telegram/init-data";
import { botAccessChange, checkWebhookSecret, commandOf, paymentOf, replyForUpdate, HELP_TEXT } from "../src/lib/telegram/webhook";
import { BOT_COMMANDS, sendMessage } from "../src/lib/telegram/bot-api";

const TOKEN = "123456:FAKE-test-token-not-real";
const NOW = 1_800_000_000;

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

/** Sign like Telegram does, with node:crypto (independent of the code under test). */
function sign(fields: Record<string, string>, token = TOKEN): string {
  const dcs = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  const hash = createHmac("sha256", secret).update(dcs).digest("hex");
  return new URLSearchParams({ ...fields, hash }).toString();
}

const user = JSON.stringify({ id: 987654321, first_name: "Ali", username: "ali_k" });
const base = {
  auth_date: String(NOW - 60),
  query_id: "AAF",
  user,
  start_param: "inv_abc",
  // Third-party signature field: covered by `hash`, not verified itself.
  signature: "ignored-ed25519-sig",
};

async function expectFail(name: string, raw: string, reason: string, token = TOKEN) {
  const r = await verifyInitData(raw, token, { now: NOW });
  assert(!r.ok && r.reason === reason, `${name}: expected ${reason}, got ${JSON.stringify(r)}`);
  console.log(`[ok] ${name} -> ${reason}`);
}

async function main() {
  const valid = await verifyInitData(sign(base), TOKEN, { now: NOW });
  assert(valid.ok, `valid initData rejected: ${JSON.stringify(valid)}`);
  assert(valid.user.id === 987654321 && valid.user.first_name === "Ali", "user parsed");
  assert(valid.startParam === "inv_abc" && valid.authDate === NOW - 60, "fields parsed");
  console.log("[ok] valid initData accepted");

  const tampered = sign(base).replace("Ali", "Bob");
  await expectFail("tampered user", tampered, "bad_hash");
  await expectFail("wrong token", sign(base, "999:other"), "bad_hash");
  await expectFail("missing hash", new URLSearchParams(base).toString(), "missing_hash");
  await expectFail("empty token", sign(base), "missing_token", "");
  await expectFail(
    "expired auth_date",
    sign({ ...base, auth_date: String(NOW - 24 * 3600 - 1) }),
    "expired"
  );
  await expectFail("future auth_date", sign({ ...base, auth_date: String(NOW + 61) }), "future");
  await expectFail("duplicate key", `${sign(base)}&user=${encodeURIComponent(user)}`, "duplicate_key");
  await expectFail("signed but no user", sign({ auth_date: String(NOW) }), "invalid_user");
  const okSkew = await verifyInitData(sign({ ...base, auth_date: String(NOW + 30) }), TOKEN, { now: NOW });
  assert(okSkew.ok, "30s clock skew must be accepted");
  console.log("[ok] 30s future skew accepted");

  assert(checkWebhookSecret("s3cret", "s3cret"), "right secret");
  assert(!checkWebhookSecret("s3creT", "s3cret"), "wrong secret");
  assert(!checkWebhookSecret("s3cret-longer", "s3cret"), "longer secret");
  assert(!checkWebhookSecret(null, "s3cret"), "missing header");
  assert(!checkWebhookSecret("", ""), "unset secret must reject");
  console.log("[ok] webhook secret check");

  const msg = (text: string, type = "private") => ({
    message: { text, chat: { id: 42, type }, from: { id: 42, first_name: "Ali" } },
  });
  const reply = (text: string, data = {}) => replyForUpdate(msg(text), "https://example.test/", data);
  const urls0 = (r: ReturnType<typeof reply>) => r?.reply_markup?.inline_keyboard.flat().map((b) => b.web_app.url) ?? [];
  const start = replyForUpdate(
    { message: { ...msg("/start inv_abc").message, from: { id: 42, first_name: "A<b>&" } } },
    "https://example.test/",
    { exams: [{ id: "x", title: "Bahor <1>", when: "ertaga" }] }
  );
  assert(start?.chat_id === 42 && start.parse_mode === "HTML", "start reply");
  assert(start.text.includes("A&lt;b&gt;&amp;") && start.text.includes("Bahor &lt;1&gt;"), "names are escaped");
  assert(urls0(start)[0] === "https://example.test/tg", "first button opens the app");
  for (const p of ["/o", "/p", "/courses", "/profile", "/ranking"]) {
    assert(urls0(start).includes(`https://example.test/tg${p}`), `menu has ${p}`);
  }
  const help = replyForUpdate(msg("/help@SomeBot"), "https://example.test");
  assert(help?.text === HELP_TEXT && /Yechdim/.test(help.text) && /Baholarim/.test(help.text), "help = student guide");
  assert(HELP_TEXT.length < 4096, "help fits one Telegram message");
  assert(reply("/paysupport", { paySupport: "PAY" })?.text === "PAY", "paysupport answered");
  assert(urls0(reply("/olimpiadalar", { exams: [{ id: "x", title: "T", when: "" }] }))[0]?.endsWith("/tg/o/x"), "exam button");
  assert(/Hozircha/.test(reply("/olimpiadalar")!.text), "no exams");
  assert(urls0(reply("/masala", { today: { code: "P0000001", text: "2+2" } }))[0]?.endsWith("/tg/p/P0000001"), "problem of the day");
  assert(/5.*3-o'rin/.test(reply("/natijalar", { stats: { points: 5, place: 3, problems: 1, tests: 1, exams: 0 } })!.text.replaceAll("\n", " ").replace(/<\/?b>/g, "")), "stats");
  assert(commandOf(msg("/started")) === "other" && commandOf(msg("hello")) === "other", "other text gets the menu");
  assert(urls0(reply("hello")).length > 3, "menu for plain text");
  assert(replyForUpdate(msg("/start"), undefined)?.reply_markup === undefined, "no buttons without APP_URL");
  assert(replyForUpdate(msg("/start", "group"), "https://x.test") === null, "group ignored");
  assert(replyForUpdate({}, "https://x.test") === null, "non-message update ignored");
  for (const c of BOT_COMMANDS) assert(commandOf(msg(`/${c.command}`)) === c.command, `/${c.command} answered`);
  const pay = { message: { chat: { id: 42, type: "private" }, successful_payment: { invoice_payload: "order:x" } } };
  assert(paymentOf(pay)?.payerId === 42 && paymentOf(msg("/start")) === null, "paymentOf");
  const member = (status: string, type = "private") => ({
    my_chat_member: { chat: { id: 42, type }, new_chat_member: { status } },
  });
  assert(botAccessChange(member("kicked"))?.blocked === true, "my_chat_member kicked → blocked");
  assert(botAccessChange(member("member"))?.blocked === false, "my_chat_member member → unblocked");
  assert(botAccessChange(member("kicked", "group")) === null, "group membership ignored");
  assert(botAccessChange(msg("/start")) === null, "messages are not access changes");
  console.log("[ok] webhook replies");

  // Bot API client against a stubbed fetch.
  process.env.TELEGRAM_BOT_TOKEN = TOKEN;
  const replies: Array<[number, object]> = [];
  const urls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    urls.push(url);
    const [status, body] = replies.shift()!;
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;

  replies.push(
    [429, { ok: false, description: "Too Many Requests", parameters: { retry_after: 1 } }],
    [200, { ok: true, result: { message_id: 1 } }]
  );
  const t0 = Date.now();
  const retried = await sendMessage(42, "hi");
  assert(retried.ok && urls.length === 2, "429 then 200 -> ok after one retry");
  assert(Date.now() - t0 >= 900, "waited retry_after");
  assert(urls[0] === `https://api.telegram.org/bot${TOKEN}/sendMessage`, "default base url");
  console.log("[ok] 429 retried once after retry_after");

  replies.push(
    [429, { ok: false, description: "Too Many Requests", parameters: { retry_after: 0 } }],
    [429, { ok: false, description: "Too Many Requests", parameters: { retry_after: 0 } }]
  );
  const twice = await sendMessage(42, "hi");
  assert(!twice.ok && twice.status === 429 && replies.length === 0, "max one retry");
  replies.push([429, { ok: false, description: "Too Many Requests", parameters: { retry_after: 30 } }]);
  const long = await sendMessage(42, "hi");
  assert(!long.ok && long.retryAfter === 30 && replies.length === 0, "no retry when wait > 5s");
  console.log("[ok] retry bounded");

  replies.push([403, { ok: false, description: "Forbidden: bot was blocked by the user" }]);
  const blocked = await sendMessage(42, "hi");
  assert(!blocked.ok && blocked.blocked, "403 blocked flagged");
  console.log("[ok] 403 blocked flagged");

  globalThis.fetch = (async (url: string) => {
    throw new Error(`connect failed ${url}`);
  }) as typeof fetch;
  const net = await sendMessage(42, "hi");
  assert(!net.ok && net.status === 0 && !net.description.includes(TOKEN), "token scrubbed");
  console.log("[ok] network error does not leak the token");

  console.log("\nSmoke: PASSED");
}

main().catch((err) => {
  console.error(err);
  console.error("\nSmoke: FAILED");
  process.exit(1);
});
