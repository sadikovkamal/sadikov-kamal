// One-off ops script: register the bot webhook, menu button, commands and
// descriptions. The same runs from the panel: Sozlamalar → Telegram bot.
//
// Usage (env vars only, nothing is read from files):
//   TELEGRAM_BOT_TOKEN=... TELEGRAM_WEBHOOK_SECRET=... APP_URL=https://sadikov-kamal.uz \
//     npx tsx scripts/telegram-setup.ts
//
// Re-run after changing the domain or rotating TELEGRAM_WEBHOOK_SECRET
// (the Worker secret and the value registered here must match).
// See docs/deployment.md → "Telegram bot".

import { setupBot } from "../src/lib/telegram/bot-api";

async function main() {
  const { TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, APP_URL } = process.env;
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_WEBHOOK_SECRET || !APP_URL) {
    throw new Error(
      "Set TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET and APP_URL in the environment."
    );
  }
  const done = await setupBot(APP_URL, TELEGRAM_WEBHOOK_SECRET);
  console.log(`done: ${done.join(", ")}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
