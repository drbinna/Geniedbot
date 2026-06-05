/**
 * Pure onboarding state machine.
 *
 * No I/O. Easy to test. The Telegram (or any) front-end is responsible for
 * calling `step()` with the current state + user input, then sending the
 * returned `replyText` to the user and persisting `nextState`.
 *
 *   idle -> picking_provider -> collecting_creds -> testing -> connected
 *                                                    \-> failed (-> picking_provider)
 */
import { listAdapterFactories, getAdapterFactory } from '../core/registry.js';

export type OnboardingPhase =
  | 'idle'
  | 'picking_provider'
  | 'collecting_creds'
  | 'testing'
  | 'connected'
  | 'failed';

export interface OnboardingState {
  phase: OnboardingPhase;
  provider?: string;
  /** Partially-collected credentials so far. */
  creds?: Record<string, unknown>;
  /** Index of the next cred field to ask about. */
  fieldIndex?: number;
  /** Last error message when phase === 'failed'. */
  lastError?: string;
}

export interface StepResult {
  nextState: OnboardingState;
  replyText: string;
  /** When true, the front-end should attempt the actual provider connect. */
  shouldTestConnection?: boolean;
}

export function initialState(): OnboardingState {
  return { phase: 'idle' };
}

/**
 * Returns the list of zod-described cred fields for a provider, in stable order.
 * We introspect the zod schema's `shape` for ZodObject schemas.
 */
export function credFields(provider: string): string[] {
  const f = getAdapterFactory(provider);
  // ZodObject has a `shape` getter. For non-object schemas, return [].
  const shape = (f.credSchema as unknown as { shape?: Record<string, unknown> }).shape;
  if (!shape) return [];
  return Object.keys(shape);
}

export function providersList(): { provider: string; displayName: string; ready: boolean }[] {
  return listAdapterFactories().map((f) => ({
    provider: f.provider,
    displayName: f.displayName,
    ready: f.ready,
  }));
}

/**
 * Drive the state machine forward by one user input.
 *
 * Recognised inputs:
 *   - "/start" or "/connect": begin onboarding
 *   - "/reset" or "/cancel": back to idle
 *   - A provider name when phase === 'picking_provider'
 *   - A field value when phase === 'collecting_creds'
 *   - Anything when phase === 'connected' produces the connected-help reply
 */
export function step(state: OnboardingState, input: string): StepResult {
  const trimmed = input.trim();

  // Global commands
  if (trimmed === '/reset' || trimmed === '/cancel') {
    return {
      nextState: initialState(),
      replyText: 'Cancelled. Send /connect when you want to wire up a helpdesk.',
    };
  }

  if (trimmed === '/start') {
    return {
      nextState: { phase: 'idle' },
      replyText:
        '👋 Hi, I\'m Genie. Send /connect to wire up your support stack ' +
        '(Zendesk, Intercom, Linear, Freshdesk, and more).',
    };
  }

  if (trimmed === '/connect' || state.phase === 'idle') {
    return enterPickingProvider();
  }

  switch (state.phase) {
    case 'picking_provider':
      return handleProviderPick(trimmed);
    case 'collecting_creds':
      return handleCredField(state, trimmed);
    case 'testing':
      // Front-end normally drives this; treat input as "retry".
      return {
        nextState: state,
        replyText: 'Still testing your connection — one moment.',
      };
    case 'connected':
      return {
        nextState: state,
        replyText:
          `You're already connected to ${state.provider}. ` +
          `Send /reset to disconnect, or ask me about your tickets.`,
      };
    case 'failed':
      return enterPickingProvider(`Last attempt failed: ${state.lastError ?? 'unknown error'}.`);
    default:
      return enterPickingProvider();
  }
}

function enterPickingProvider(prefix?: string): StepResult {
  const providers = providersList();
  const readyLines = providers.filter((p) => p.ready).map((p) => `  • ${p.displayName} (\`${p.provider}\`)`);
  const soonLines = providers.filter((p) => !p.ready).map((p) => `  • ${p.displayName} (coming soon)`);
  const text = [
    prefix ?? 'Which helpdesk do you use?',
    '',
    '*Available now:*',
    ...readyLines,
    '',
    '*Coming soon:*',
    ...soonLines,
    '',
    'Reply with the provider key (e.g. `zendesk`).',
  ].join('\n');
  return {
    nextState: { phase: 'picking_provider' },
    replyText: text,
  };
}

function handleProviderPick(input: string): StepResult {
  let factory;
  try {
    factory = getAdapterFactory(input.toLowerCase());
  } catch {
    return {
      nextState: { phase: 'picking_provider' },
      replyText: `I don't know "${input}". Try one of the provider keys from the list.`,
    };
  }
  if (!factory.ready) {
    return {
      nextState: { phase: 'picking_provider' },
      replyText:
        `${factory.displayName} support is on the roadmap but not wired up yet. ` +
        `Pick a ready provider for now.`,
    };
  }
  const fields = credFields(factory.provider);
  if (fields.length === 0) {
    // No creds needed — jump straight to testing.
    return {
      nextState: { phase: 'testing', provider: factory.provider, creds: {} },
      replyText: `Testing connection to ${factory.displayName}…`,
      shouldTestConnection: true,
    };
  }
  return {
    nextState: {
      phase: 'collecting_creds',
      provider: factory.provider,
      creds: {},
      fieldIndex: 0,
    },
    replyText: `Great — ${factory.displayName}. Please send your *${fields[0]}*.`,
  };
}

function handleCredField(state: OnboardingState, input: string): StepResult {
  if (!state.provider) {
    return enterPickingProvider();
  }
  const fields = credFields(state.provider);
  const idx = state.fieldIndex ?? 0;
  const current = fields[idx];
  if (!current) {
    // Shouldn't happen, but guard.
    return {
      nextState: { ...state, phase: 'testing' },
      replyText: 'All credentials collected, testing connection…',
      shouldTestConnection: true,
    };
  }
  const nextCreds = { ...(state.creds ?? {}), [current]: input };
  const nextIdx = idx + 1;
  if (nextIdx >= fields.length) {
    return {
      nextState: { ...state, creds: nextCreds, fieldIndex: nextIdx, phase: 'testing' },
      replyText: 'Got it — testing the connection now…',
      shouldTestConnection: true,
    };
  }
  return {
    nextState: { ...state, creds: nextCreds, fieldIndex: nextIdx },
    replyText: `Now please send your *${fields[nextIdx]}*.`,
  };
}

/** Called by the front-end after a successful connect(). */
export function onTestSuccess(state: OnboardingState, accountLabel: string): StepResult {
  return {
    nextState: { ...state, phase: 'connected' },
    replyText:
      `✅ Connected to ${state.provider} (${accountLabel}). ` +
      `Ask me anything — "show open tickets", "reply to #123", etc.`,
  };
}

/** Called by the front-end after a failed connect(). */
export function onTestFailure(state: OnboardingState, errorMessage: string): StepResult {
  return {
    nextState: { ...state, phase: 'failed', lastError: errorMessage },
    replyText:
      `❌ Couldn't connect: ${errorMessage}\n\n` +
      `Send /connect to try again, or /reset to start over.`,
  };
}
