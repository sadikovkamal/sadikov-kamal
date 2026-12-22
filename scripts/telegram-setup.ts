// One-off ops script: register the bot webhook and the chat menu button.
//
// Usage (env vars only, nothing is read from files):
//   TELEGRAM_BOT_TOKEN=... TELEGRAM_WEBHOOK_SECRET=... APP_URL=https://sadikov-kamal.uz \
//     npx tsx scripts/telegram-setup.ts
//
// Re-run after changing the domain or rotating TELEGRAM_WEBHOOK_SECRET
// (the Worker secret and the value registered here must match).
// See docs/deployment.md → "Telegram bot".

import { setChatMenuButton, setWebhook } from "../src/lib/telegram/bot-api";

async function main() {
  const { TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, APP_URL } = process.env;
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_WEBHOOK_SECRET || !APP_URL) {
    throw new Error(
      "Set TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET and APP_URL in the environment."
    );
  }
  // Bot API rule for secret_token.
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(TELEGRAM_WEBHOOK_SECRET)) {
    throw new Error("TELEGRAM_WEBHOOK_SECRET must be 1-256 chars of A-Z a-z 0-9 _ -");
  }
  const origin = new URL(APP_URL).origin;
  if (!origin.startsWith("https://")) throw new Error("APP_URL must be https");

  const webhook = await setWebhook({
    url: `${origin}/api/telegram/webhook`,
    secret_token: TELEGRAM_WEBHOOK_SECRET,
    // my_chat_member: the user blocked / unblocked the bot;
    // pre_checkout_query: a course payment is about to go through.
    allowed_updates: ["message", "my_chat_member", "pre_checkout_query"],
  });
  if (!webhook.ok) throw new Error(`setWebhook failed: ${webhook.description}`);
  console.log(`webhook -> ${origin}/api/telegram/webhook`);

  const menu = await setChatMenuButton("Ilovani ochish", `${origin}/tg`);
  if (!menu.ok) throw new Error(`setChatMenuButton failed: ${menu.description}`);
  console.log(`menu button -> ${origin}/tg`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
