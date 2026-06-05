import { describe, expect, it, vi } from 'vitest';
import { createTelegramClient, TelegramApiError } from '../src/telegram/client.js';

function mockFetch(handler: (url: string, init: RequestInit) => { ok: boolean; status?: number; body: unknown }) {
  return vi.fn(async (url: string, init: RequestInit) => {
    const { ok, status, body } = handler(url, init);
    return {
      ok,
      status: status ?? (ok ? 200 : 400),
      json: async () => body,
    } as unknown as Response;
  });
}

describe('telegram client', () => {
  it('sendMessage POSTs to bot<token>/sendMessage with chat_id + text + parse_mode', async () => {
    const fetchImpl = mockFetch((url, init) => {
      expect(url).toBe('https://api.telegram.org/botFAKE/sendMessage');
      const body = JSON.parse(init.body as string);
      expect(body.chat_id).toBe(42);
      expect(body.text).toBe('hi');
      expect(body.parse_mode).toBe('Markdown');
      expect(body.disable_web_page_preview).toBe(true);
      return { ok: true, body: { ok: true, result: { message_id: 7 } } };
    });
    const tg = createTelegramClient({ token: 'FAKE', fetchImpl: fetchImpl as unknown as typeof fetch });
    const r = await tg.sendMessage({ chatId: 42, text: 'hi' });
    expect(r.messageId).toBe(7);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it('setWebhook passes secret_token + allowed_updates', async () => {
    const fetchImpl = mockFetch((url, init) => {
      expect(url).toBe('https://api.telegram.org/botFAKE/setWebhook');
      const body = JSON.parse(init.body as string);
      expect(body.url).toBe('https://x/webhooks/telegram');
      expect(body.secret_token).toBe('s3cret');
      expect(body.allowed_updates).toEqual(['message']);
      return { ok: true, body: { ok: true, result: true } };
    });
    const tg = createTelegramClient({ token: 'FAKE', fetchImpl: fetchImpl as unknown as typeof fetch });
    await tg.setWebhook({ url: 'https://x/webhooks/telegram', secretToken: 's3cret' });
  });

  it('throws TelegramApiError on non-ok response', async () => {
    const fetchImpl = mockFetch(() => ({
      ok: false,
      status: 401,
      body: { ok: false, description: 'Unauthorized' },
    }));
    const tg = createTelegramClient({ token: 'BAD', fetchImpl: fetchImpl as unknown as typeof fetch });
    await expect(tg.getMe()).rejects.toBeInstanceOf(TelegramApiError);
  });
});
