/**
 * Unregister Genie's webhook with Telegram.
 *
 * Usage: npm run telegram:delete-webhook
 */
import { loadConfig } from '../config.js';
import { createTelegramClient } from '../telegram/client.js';

async function main(): Promise<void> {
  if (!process.env.GENIE_ENCRYPTION_KEY) process.env.GENIE_ENCRYPTION_KEY = 'cli-skip';
  const cfg = loadConfig();
  if (!cfg.telegramBotToken) {
    console.error('TELEGRAM_BOT_TOKEN is required');
    process.exit(1);
  }
  const tg = createTelegramClient({ token: cfg.telegramBotToken });
  await tg.deleteWebhook(true);
  console.log('✅ Webhook deleted.');
}

main().catch((err) => {
  console.error('❌ Failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
