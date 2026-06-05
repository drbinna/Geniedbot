/**
 * Telegram bot skeleton.
 *
 * In this build we do NOT actually open a Telegram connection — wiring is
 * stubbed so that the rest of Genie can be developed and tested without a
 * bot token. To go live, swap the `// TODO: wire to OpenClaw telegram
 * channel` stubs for real Telegram API calls (e.g. via grammY or
 * node-telegram-bot-api).
 */
import { initialState, onTestFailure, onTestSuccess, step, type OnboardingState } from './onboarding.js';
import { getAdapterFactory } from '../core/registry.js';
import type { TenantStore } from '../tenants/store.js';
import type { TelegramClient } from './client.js';

export interface BotDeps {
  store: TenantStore;
  /** Optional Telegram client. If present, replies are delivered live. */
  telegram?: TelegramClient;
  /** Optional logger; defaults to console. */
  log?: (msg: string) => void;
}

export interface IncomingMessage {
  /** Telegram user id of the sender (used as state key). */
  telegramUserId: string;
  /** Chat id to reply into — for DMs this equals the user id. */
  chatId: number | string;
  text: string;
  messageId?: number;
}

export interface BotHandle {
  /**
   * Process a single incoming message. If a Telegram client is wired, the
   * reply is also delivered. Always returns the computed reply text for
   * tests and dev-simulate use.
   */
  handleMessage(input: IncomingMessage | string, maybeText?: string): Promise<{ reply: string; delivered: boolean }>;
  /** Get the current state for a user (for debugging / tests). */
  getState(telegramUserId: string): OnboardingState;
  /** Tear down any open resources (no-op in this skeleton). */
  stop(): Promise<void>;
}

/**
 * Build an in-memory bot. Onboarding state lives in a Map keyed by Telegram
 * user id — replace with persistent storage if you need restart-safety.
 */
export function createBot(deps: BotDeps): BotHandle {
  const log = deps.log ?? ((m) => console.log(`[bot] ${m}`));
  const states = new Map<string, OnboardingState>();

  async function handleMessage(
    input: IncomingMessage | string,
    maybeText?: string,
  ): Promise<{ reply: string; delivered: boolean }> {
    // Backwards-compat: createBot used to be called as (userId, text).
    const msg: IncomingMessage =
      typeof input === 'string'
        ? { telegramUserId: input, chatId: input, text: maybeText ?? '' }
        : input;
    const telegramUserId = msg.telegramUserId;
    const text = msg.text;
    const current = states.get(telegramUserId) ?? initialState();
    const result = step(current, text);
    let nextState = result.nextState;
    let reply = result.replyText;

    if (result.shouldTestConnection && nextState.provider && nextState.creds) {
      try {
        const factory = getAdapterFactory(nextState.provider);
        const adapter = factory.create(nextState.creds);
        const info = await adapter.connect(nextState.creds);
        // Persist tenant + creds
        const tenant = deps.store.createTenant({
          telegramUserId,
          provider: factory.provider,
          accountLabel: info.accountLabel,
        });
        deps.store.saveCredentials(tenant.id, factory.provider, nextState.creds);
        const ok = onTestSuccess(nextState, info.accountLabel);
        nextState = ok.nextState;
        reply = ok.replyText;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        log(`connect failed for ${telegramUserId}: ${msg}`);
        const fail = onTestFailure(nextState, msg);
        nextState = fail.nextState;
        reply = fail.replyText;
      }
    }

    states.set(telegramUserId, nextState);

    let delivered = false;
    if (deps.telegram) {
      try {
        await deps.telegram.sendMessage({ chatId: msg.chatId, text: reply });
        delivered = true;
      } catch (err) {
        const m = err instanceof Error ? err.message : String(err);
        log(`send failed to ${msg.chatId}: ${m}`);
      }
    }
    return { reply, delivered };
  }

  function getState(telegramUserId: string): OnboardingState {
    return states.get(telegramUserId) ?? initialState();
  }

  async function stop() {
    // Webhook mode has no persistent connection to close.
    log('bot stopped');
  }

  log(deps.telegram ? 'bot started (telegram client wired)' : 'bot started (no telegram client — dev mode)');

  return { handleMessage, getState, stop };
}
