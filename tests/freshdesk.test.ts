import { describe, it, expect } from 'vitest';

import { FreshdeskAdapter } from '../src/adapters/freshdesk/index.js';
import { AuthError, NotFoundError } from '../src/core/errors.js';

interface MockCall { url: string; init: RequestInit | undefined }

function mockFetch(handler: (call: MockCall) => Response): { fetch: typeof fetch; calls: MockCall[] } {
  const calls: MockCall[] = [];
  const fn = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = typeof url === 'string' ? url : url instanceof URL ? url.toString() : url.url;
    calls.push({ url: u, init });
    return handler({ url: u, init });
  }) as unknown as typeof fetch;
  return { fetch: fn, calls };
}

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { 'content-type': 'application/json' },
  });
}

const CREDS = { domain: 'acme', apiKey: 'fdesk_key' };

describe('FreshdeskAdapter', () => {
  it('connect() uses Basic apiKey:X auth', async () => {
    const { fetch, calls } = mockFetch(() => jsonRes({ contact: { email: 'agent@acme.com' } }));
    const a = new FreshdeskAdapter(CREDS, fetch);
    const info = await a.connect();
    expect(info.accountLabel).toBe('acme.freshdesk.com');
    const headers = calls[0].init?.headers as Record<string, string>;
    const decoded = Buffer.from(headers.Authorization.replace('Basic ', ''), 'base64').toString('utf8');
    expect(decoded).toBe('fdesk_key:X');
    expect(calls[0].url).toBe('https://acme.freshdesk.com/api/v2/agents/me');
  });

  it('listTickets() maps status codes to canonical', async () => {
    const { fetch } = mockFetch(() =>
      jsonRes([
        { id: 1, subject: 'a', status: 2, priority: 3, requester_id: 9, created_at: 't', updated_at: 't' },
        { id: 2, subject: 'b', status: 4, requester_id: 9, created_at: 't', updated_at: 't' },
        { id: 3, subject: 'c', status: 6, requester_id: 9, created_at: 't', updated_at: 't' },
      ]),
    );
    const a = new FreshdeskAdapter(CREDS, fetch);
    const r = await a.listTickets({ limit: 50 });
    expect(r.items.map((t) => t.status)).toEqual(['open', 'solved', 'on_hold']);
    expect(r.items[0].priority).toBe('high');
  });

  it('getTicket() merges ticket + conversations', async () => {
    const { fetch, calls } = mockFetch(({ url }) => {
      if (url.includes('/conversations')) {
        return jsonRes([
          { id: 11, user_id: 9, body: '<p>hi</p>', body_text: 'hi', incoming: true, private: false, created_at: 't' },
        ]);
      }
      return jsonRes({
        id: 7, subject: 's', description_text: 'desc', status: 2,
        requester_id: 9, created_at: 't', updated_at: 't',
      });
    });
    const a = new FreshdeskAdapter(CREDS, fetch);
    const detail = await a.getTicket('7');
    expect(detail.description).toBe('desc');
    expect(detail.comments).toHaveLength(1);
    expect(detail.comments[0].author.isAgent).toBe(false); // incoming = true
    expect(calls).toHaveLength(2);
  });

  it('replyToTicket(public) hits /reply', async () => {
    const { fetch, calls } = mockFetch(() => jsonRes({ id: 1 }));
    const a = new FreshdeskAdapter(CREDS, fetch);
    await a.replyToTicket('7', 'thanks');
    expect(calls[0].url).toBe('https://acme.freshdesk.com/api/v2/tickets/7/reply');
    expect(calls[0].init?.method).toBe('POST');
  });

  it('replyToTicket(private) hits /notes', async () => {
    const { fetch, calls } = mockFetch(() => jsonRes({ id: 1 }));
    const a = new FreshdeskAdapter(CREDS, fetch);
    await a.replyToTicket('7', 'internal', { public: false });
    expect(calls[0].url).toBe('https://acme.freshdesk.com/api/v2/tickets/7/notes');
    const body = JSON.parse(String(calls[0].init?.body));
    expect(body.private).toBe(true);
  });

  it('updateStatus() maps canonical -> numeric status', async () => {
    const { fetch, calls } = mockFetch(() => jsonRes({ id: 7 }));
    const a = new FreshdeskAdapter(CREDS, fetch);
    await a.updateStatus('7', 'solved');
    const body = JSON.parse(String(calls[0].init?.body));
    expect(body.status).toBe(4);
  });

  it('404 -> NotFoundError', async () => {
    const { fetch } = mockFetch(() => new Response('nope', { status: 404 }));
    const a = new FreshdeskAdapter(CREDS, fetch);
    await expect(a.getTicket('99')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('401 -> AuthError', async () => {
    const { fetch } = mockFetch(() => new Response('nope', { status: 401 }));
    const a = new FreshdeskAdapter(CREDS, fetch);
    await expect(a.connect()).rejects.toBeInstanceOf(AuthError);
  });
});
