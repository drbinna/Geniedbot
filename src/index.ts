import { loadConfig } from './config.js';
import { loadKey } from './tenants/crypto.js';
import { openTenantStore } from './tenants/store.js';
import { createBot } from './telegram/bot.js';
import { createTelegramClient } from './telegram/client.js';
import { createServer } from './server.js';

async function main(): Promise<void> {
  const cfg = loadConfig();
  loadKey(cfg.encryptionKey);
  const store = openTenantStore(cfg.dbPath);

  const telegram = cfg.telegramBotToken
    ? createTelegramClient({ token: cfg.telegramBotToken })
    : undefined;
  if (telegram) {
    try {
      const me = await telegram.getMe();
      console.log(`[genie] telegram: connected as @${me.username ?? me.id}`);
    } catch (e) {
      console.warn(`[genie] telegram: getMe failed — token may be bad: ${(e as Error).message}`);
    }
  } else {
    console.log('[genie] telegram: no token set — webhook will compute replies but not deliver them');
  }

  const bot = createBot({ store, telegram });
  const app = createServer({ bot, store, telegramWebhookSecret: cfg.telegramWebhookSecret });

  const server = app.listen(cfg.port, () => {
    console.log(`[genie] listening on http://localhost:${cfg.port}`);
    console.log(`[genie] db: ${cfg.dbPath}`);
    console.log(`[genie] providers ready: see GET /api/providers`);
    if (cfg.publicUrl) {
      console.log(`[genie] public url: ${cfg.publicUrl}`);
      console.log(`[genie] run 'npm run telegram:set-webhook' to register with Telegram`);
    }
  });

  const shutdown = async (sig: string) => {
    console.log(`[genie] ${sig} received — shutting down`);
    server.close();
    await bot.stop();
    store.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[genie] fatal:', err);
  process.exit(1);
});
