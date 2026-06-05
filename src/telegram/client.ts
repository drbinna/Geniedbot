/**
 * Minimal Telegram Bot API client.
 *
 * We don't pull in grammY or node-telegram-bot-api — the bot only needs three
 * endpoints (sendMessage, setWebhook, deleteWebhook, getMe), so a thin fetch
 * wrapper is simpler and zero-dep.
 *
 * Docs: https://core.telegram.org/bots/api
 */

const BASE = 'https://api.telegram.org';

export interface TelegramClientOpts {
  token: string;
  /** Override for tests. */
  fetchImpl?: typeof fetch;
}

export interface SendMessageOpts {
  chatId: number | string;
  text: string;
  /** Telegram default is 'MarkdownV2'; we use 'Markdown' for laxer parsing. */
  parseMode?: 'Markdown' | 'MarkdownV2' | 'HTML';
  /** Disable web page previews for cleaner replies. */
  disableWebPagePreview?: boolean;
  replyToMessageId?: number;
}

export interface SetWebhookOpts {
  url: string;
  secretToken?: string;
  /** Limit incoming update types — we only need messages. */
  allowedUpdates?: string[];
  dropPendingUpdates?: boolean;
}

export interface TelegramClient {
  sendMessage(opts: SendMessageOpts): Promise<{ messageId: number }>;
  setWebhook(opts: SetWebhookOpts): Promise<void>;
  deleteWebhook(dropPending?: boolean): Promise<void>;
  getMe(): Promise<{ id: number; username?: string; firstName?: string }>;
}

export class TelegramApiError extends Error {
  constructor(public readonly method: string, public readonly status: number, public readonly body: unknown) {
    super(`Telegram ${method} failed (${status}): ${JSON.stringify(body)}`);
    this.name = 'TelegramApiError';
  }
}

export function createTelegramClient(opts: TelegramClientOpts): TelegramClient {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const base = `${BASE}/bot${opts.token}`;

  async function call<T>(method: string, body: Record<string, unknown>): Promise<T> {
    const res = await fetchImpl(`${base}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string };
    if (!res.ok || !json.ok) {
      throw new TelegramApiError(method, res.status, json);
    }
    return json.result as T;
  }

  return {
    async sendMessage(o) {
      const result = await call<{ message_id: number }>('sendMessage', {
        chat_id: o.chatId,
        text: o.text,
        parse_mode: o.parseMode ?? 'Markdown',
        disable_web_page_preview: o.disableWebPagePreview ?? true,
        ...(o.replyToMessageId ? { reply_to_message_id: o.replyToMessageId } : {}),
      });
      return { messageId: result.message_id };
    },

    async setWebhook(o) {
      await call('setWebhook', {
        url: o.url,
        ...(o.secretToken ? { secret_token: o.secretToken } : {}),
        allowed_updates: o.allowedUpdates ?? ['message'],
        drop_pending_updates: o.dropPendingUpdates ?? false,
      });
    },

    async deleteWebhook(dropPending = false) {
      await call('deleteWebhook', { drop_pending_updates: dropPending });
    },

    async getMe() {
      const me = await call<{ id: number; username?: string; first_name?: string }>('getMe', {});
      return { id: me.id, username: me.username, firstName: me.first_name };
    },
  };
}
