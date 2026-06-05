import { describe, it, expect } from 'vitest';

import { listAdapterFactories } from '../src/core/registry.js';
import { NotImplementedError } from '../src/core/errors.js';

const METHODS = [
  'connect',
  'listTickets',
  'getTicket',
  'replyToTicket',
  'updateStatus',
  'searchTickets',
] as const;

// Synthetic creds that satisfy each adapter's zod schema (whether stub or working).
// We only need shape validity — adapters never make a network call here unless we call them.
const FAKE_CREDS: Record<string, Record<string, string>> = {
  zendesk:    { subdomain: 'acme', email: 'a@b.co', apiToken: 'tok' },
  intercom:   { accessToken: 'tok' },
  linear:     { apiKey: 'tok' },
  freshdesk:  { domain: 'acme', apiKey: 'tok' },
  helpscout:  { appId: 'id', appSecret: 'sec' },
  hubspot:    { accessToken: 'tok' },
  salesforce: {
    instanceUrl: 'https://acme.my.salesforce.com',
    clientId: 'c', clientSecret: 's',
    username: 'u', password: 'p',
  },
  front:      { apiToken: 'tok' },
  plain:      { apiKey: 'tok' },
  pylon:      { apiKey: 'tok' },
  chatwoot:   { baseUrl: 'https://chat.example.com', accountId: '1', apiAccessToken: 'tok' },
  'jira-sm':  { site: 'acme', email: 'a@b.co', apiToken: 'tok' },
  servicenow: { instance: 'dev1', username: 'u', password: 'p' },
  gorgias:    { account: 'acme', email: 'a@b.co', apiKey: 'tok' },
  kayako:     { subdomain: 'acme', email: 'a@b.co', password: 'p' },
};

describe('adapter contract', () => {
  const factories = listAdapterFactories();

  it('registers exactly 15 adapters', () => {
    expect(factories.length).toBe(15);
  });

  it('has exactly 4 ready (working) adapters', () => {
    const ready = factories.filter((f) => f.ready).map((f) => f.provider).sort();
    expect(ready).toEqual(['freshdesk', 'intercom', 'linear', 'zendesk']);
  });

  for (const factory of factories) {
    describe(`${factory.provider}`, () => {
      it('exposes provider, displayName, credSchema, docsUrl, authModel', () => {
        expect(factory.provider).toBeTruthy();
        expect(factory.displayName).toBeTruthy();
        expect(factory.credSchema).toBeDefined();
        expect(factory.docsUrl).toMatch(/^https?:\/\//);
        expect(factory.authModel).toBeTruthy();
      });

      it('creates an adapter implementing all 6 methods', () => {
        const creds = FAKE_CREDS[factory.provider];
        expect(creds, `missing FAKE_CREDS for ${factory.provider}`).toBeDefined();
        const adapter = factory.create(creds);
        expect(adapter.provider).toBe(factory.provider);
        for (const m of METHODS) {
          expect(typeof (adapter as unknown as Record<string, unknown>)[m]).toBe('function');
        }
      });

      if (!factory.ready) {
        it('stub methods throw NotImplementedError', async () => {
          const creds = FAKE_CREDS[factory.provider];
          const adapter = factory.create(creds);
          await expect(adapter.connect(creds)).rejects.toBeInstanceOf(NotImplementedError);
          await expect(adapter.listTickets()).rejects.toBeInstanceOf(NotImplementedError);
          await expect(adapter.getTicket('1')).rejects.toBeInstanceOf(NotImplementedError);
          await expect(adapter.replyToTicket('1', 'hi')).rejects.toBeInstanceOf(NotImplementedError);
          await expect(adapter.updateStatus('1', 'open')).rejects.toBeInstanceOf(NotImplementedError);
          await expect(adapter.searchTickets('x')).rejects.toBeInstanceOf(NotImplementedError);
        });
      }
    });
  }
});
