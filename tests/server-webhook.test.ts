import { describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from '../src/server.js';
import { createBot } from '../src/telegram/bot.js';
import { openTenantStore } from '../src/tenants/store.js';
import { loadKey } from '../src/tenants/crypto.js';
import type { TelegramClient } from '../src/telegram/client.js';

function tempDb(): { path: string; cleanup: () => void } {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'genie-test-'));
  return { path: path.join(dir, 'genie.db'), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function makeFakeTelegram() {
  const sent: { chatId: number | string; text: string }[] = [];
  const client: TelegramClient = {
    async sendMessage(o) {
      sent.push({ chatId: o.chatId, text: o.text });
      return { messageId: sent.length };
    },
    async setWebhook() {},
    async deleteWebhook() {},
    async getMe() {
      return { id: 1, username: 'fake' };
    },
  };
  return { client, sent };
}

async function postJson(url: string, body: unknown, headers: Record<string, string> = {}) {
  const u = new URL(url);
  const data = Buffer.from(JSON.stringify(body));
  return await new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = http.request(
      {
        method: 'POST',
        hostname: u.hostname,
        port: u.port,
        path: u.pathname,
        headers: { 'content-type': 'application/json', 'content-length': String(data.length), ...headers },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
      },
    );
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

describe('telegram webhook -> bot -> sendMessage', () => {
  it('verifies secret token, ignores bad secrets', async () => {
    loadKey('0'.repeat(64));
    const db = tempDb();
    try {
      const store = openTenantStore(db.path);
      const { client } = makeFakeTelegram();
      const bot = createBot({ store, telegram: client });
      const app = createServer({ bot, store, telegramWebhookSecret: 'shhh' });
      const server = app.listen(0);
      const port = (server.address() as { port: number }).port;

      const badRes = await postJson(`http://127.0.0.1:${port}/webhooks/telegram`, {
        message: { from: { id: 1 }, chat: { id: 1 }, text: '/start' },
      });
      expect(badRes.status).toBe(401);

      server.close();
      store.close();
    } finally {
      db.cleanup();
    }
  });

  it('on valid update, computes reply and delivers via telegram client', async () => {
    loadKey('0'.repeat(64));
    const db = tempDb();
    try {
      const store = openTenantStore(db.path);
      const { client, sent } = makeFakeTelegram();
      const bot = createBot({ store, telegram: client });
      const app = createServer({ bot, store, telegramWebhookSecret: 'shhh' });
      const server = app.listen(0);
      const port = (server.address() as { port: number }).port;

      const res = await postJson(
        `http://127.0.0.1:${port}/webhooks/telegram`,
        { message: { message_id: 5, from: { id: 99 }, chat: { id: 99 }, text: '/start' } },
        { 'x-telegram-bot-api-secret-token': 'shhh' },
      );
      expect(res.status).toBe(200);
      // Webhook ACKs immediately; bot work is async. Give it a tick.
      await new Promise((r) => setTimeout(r, 50));
      expect(sent).toHaveLength(1);
      expect(sent[0].chatId).toBe(99);
      expect(sent[0].text).toMatch(/Genie/);

      server.close();
      store.close();
    } finally {
      db.cleanup();
    }
  });
});
