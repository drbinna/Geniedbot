/**
 * One-shot script: register Genie's webhook URL with Telegram.
 *
 * Usage:
 *   npm run telegram:set-webhook
 *
 * Reads from env:
 *   TELEGRAM_BOT_TOKEN        (required)
 *   GENIE_PUBLIC_URL          (required) e.g. https://abc.trycloudflare.com
 *   TELEGRAM_WEBHOOK_SECRET   (optional but strongly recommended)
 *
 * The webhook URL Genie registers is `${GENIE_PUBLIC_URL}/webhooks/telegram`.
 */
import { loadConfig } from '../config.js';
import { createTelegramClient } from '../telegram/client.js';

async function main(): Promise<void> {
  // Skip the encryption-key requirement for this CLI \u2014 we only need telegram bits.
  if (!process.env.GENIE_ENCRYPTION_KEY) process.env.GENIE_ENCRYPTION_KEY = 'cli-skip';
  const cfg = loadConfig();

  if (!cfg.telegramBotToken) {
    console.error('TELEGRAM_BOT_TOKEN is required');
    process.exit(1);
  }
  if (!cfg.publicUrl) {
    console.error('GENIE_PUBLIC_URL is required (e.g. cloudflared tunnel URL)');
    process.exit(1);
  }

  const tg = createTelegramClient({ token: cfg.telegramBotToken });
  const me = await tg.getMe();
  const webhookUrl = `${cfg.publicUrl.replace(/\/+$/, '')}/webhooks/telegram`;

  console.log(`Bot: @${me.username ?? me.id}`);
  console.log(`Setting webhook -> ${webhookUrl}`);
  if (!cfg.telegramWebhookSecret) {
    console.warn('\u26a0\ufe0f  No TELEGRAM_WEBHOOK_SECRET set \u2014 anyone who learns the URL can POST. Strongly recommended.');
  }

  await tg.setWebhook({
    url: webhookUrl,
    secretToken: cfg.telegramWebhookSecret,
    allowedUpdates: ['message'],
    dropPendingUpdates: true,
  });

  console.log('\u2705 Webhook registered.');
  console.log('Send /start to the bot to test.');
}

main().catch((err) => {
  console.error('\u274c Failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
