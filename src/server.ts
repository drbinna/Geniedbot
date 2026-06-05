import express, { type Express, type Request, type Response } from 'express';

import { listAdapterFactories } from './core/registry.js';
import type { BotHandle } from './telegram/bot.js';
import type { TenantStore } from './tenants/store.js';

export interface ServerDeps {
  bot: BotHandle;
  store: TenantStore;
  /** When set, the /webhooks/telegram handler requires this in the X-Telegram-Bot-Api-Secret-Token header. */
  telegramWebhookSecret?: string;
}

export function createServer(deps: ServerDeps): Express {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, ts: Date.now() });
  });

  app.get('/api/providers', (_req: Request, res: Response) => {
    const providers = listAdapterFactories().map((f) => ({
      provider: f.provider,
      displayName: f.displayName,
      ready: f.ready,
      authModel: f.authModel,
      docsUrl: f.docsUrl,
    }));
    res.json({ providers });
  });

  // Telegram webhook receiver. Telegram POSTs update objects here; we verify
  // the shared secret header, extract the message, hand it to the bot, and
  // the bot's TelegramClient (if wired) sends the reply back via sendMessage.
  app.post('/webhooks/telegram', async (req: Request, res: Response) => {
    try {
      if (deps.telegramWebhookSecret) {
        const provided = req.header('x-telegram-bot-api-secret-token');
        if (provided !== deps.telegramWebhookSecret) {
          res.status(401).json({ ok: false, error: 'bad secret token' });
          return;
        }
      }
      const update = req.body as {
        message?: {
          message_id?: number;
          from?: { id?: number };
          chat?: { id?: number };
          text?: string;
        };
      };
      const userId = update.message?.from?.id;
      const chatId = update.message?.chat?.id ?? userId;
      const text = update.message?.text;
      const messageId = update.message?.message_id;
      if (!userId || !chatId || !text) {
        res.json({ ok: true, ignored: true });
        return;
      }
      // Respond to Telegram immediately so it doesn't retry; bot work continues async.
      res.json({ ok: true });
      void deps.bot
        .handleMessage({ telegramUserId: String(userId), chatId, text, messageId })
        .catch((e) => {
          const m = e instanceof Error ? e.message : String(e);
          console.error('[genie] bot.handleMessage failed:', m);
        });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ ok: false, error: msg });
    }
  });

  // Dev helper: simulate an inbound Telegram message via curl.
  app.post('/api/dev/simulate-message', async (req: Request, res: Response) => {
    const { userId, text } = req.body as { userId?: string; text?: string };
    if (!userId || !text) {
      res.status(400).json({ ok: false, error: 'userId and text are required' });
      return;
    }
    const { reply, delivered } = await deps.bot.handleMessage(userId, text);
    res.json({ ok: true, reply, delivered });
  });

  return app;
}
