import 'dotenv/config';
import { z } from 'zod';

const ConfigSchema = z.object({
  port: z.number().int().positive().default(8770),
  dbPath: z.string().default('./data/genie.db'),
  encryptionKey: z.string().min(1, 'GENIE_ENCRYPTION_KEY must be set'),
  telegramBotToken: z.string().optional(),
  /** Shared secret Telegram echoes back as X-Telegram-Bot-Api-Secret-Token. */
  telegramWebhookSecret: z.string().optional(),
  /** Publicly reachable HTTPS URL (e.g. cloudflared tunnel) used for setWebhook. */
  publicUrl: z.string().url().optional(),
  logLevel: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
});

export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return ConfigSchema.parse({
    port: env.PORT ? Number(env.PORT) : undefined,
    dbPath: env.GENIE_DB_PATH,
    encryptionKey: env.GENIE_ENCRYPTION_KEY,
    telegramBotToken: env.TELEGRAM_BOT_TOKEN || undefined,
    telegramWebhookSecret: env.TELEGRAM_WEBHOOK_SECRET || undefined,
    publicUrl: env.GENIE_PUBLIC_URL || undefined,
    logLevel: env.LOG_LEVEL as Config['logLevel'] | undefined,
  });
}
