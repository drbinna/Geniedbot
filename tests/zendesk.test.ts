import { describe, it, expect, vi } from 'vitest';

import { ZendeskAdapter } from '../src/adapters/zendesk/index.js';
import { AuthError, NotFoundError, RateLimitError } from '../src/core/errors.js';

interface MockCall {
  url: string;
  init: RequestInit | undefined;
}

function mockFetch(handler: (call: MockCall) => Response | Promise<Response>): {
  fetch: typeof fetch;
  calls: MockCall[];
} {
  const calls: MockCall[] = [];
  const fn = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = typeof url === 'string' ? url : url instanceof URL ? url.toString() : url.url;
    calls.push({ url: u, init });
    return handler({ url: u, init });
  }) as unknown as typeof fetch;
  return { fetch: fn, calls };
}

function jsonRes(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

const CREDS = { subdomain: 'acme', email: 'a@b.co', apiToken: 'tok123' };

describe('ZendeskAdapter', () => {
  it('connect() hits /users/me.json with Basic auth header', async () => {
    const { fetch, calls } = mockFetch(() => jsonRes({ user: { email: 'agent@acme.com' } }));
    const a = new ZendeskAdapter(CREDS, fetch);
    const info = await a.connect();
    expect(info.provider).toBe('zendesk');
    expect(info.accountLabel).toBe('acme.zendesk.com');
    expect(calls[0].url).toBe('https://acme.zendesk.com/api/v2/users/me.json');
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers.Authorization).toMatch(/^Basic /);
    // Decode and verify the auth string is `email/token:token`
    const decoded = Buffer.from(headers.Authorization.replace('Basic ', ''), 'base64').toString('utf8');
    expect(decoded).toBe('a@b.co/token:tok123');
  });

  it('listTickets() maps status and pagination', async () => {
    const { fetch } = mockFetch(() =>
      jsonRes({
        tickets: [
          {
            id: 7, subject: 'help', status: 'pending', priority: 'high',
            requester_id: 11, assignee_id: 22, tags: ['x'],
            created_at: '2025-01-01T00:00:00Z', updated_at: '2025-01-02T00:00:00Z',
          },
        ],
        meta: { has_more: true, after_cursor: 'CURSOR' },
      }),
    );
    const a = new ZendeskAdapter(CREDS, fetch);
    const res = await a.listTickets({ limit: 10 });
    expect(res.items).toHaveLength(1);
    const t = res.items[0];
    expect(t.id).toBe('7');
    expect(t.status).toBe('pending');
    expect(t.priority).toBe('high');
    expect(t.requester.id).toBe('11');
    expect(t.assignee?.id).toBe('22');
    expect(t.url).toContain('/agent/tickets/7');
    expect(res.nextCursor).toBe('CURSOR');
  });

  it('getTicket() fetches ticket then comments and combines them', async () => {
    const { fetch, calls } = mockFetch(({ url }) => {
      if (url.includes('/comments.json')) {
        return jsonRes({
          comments: [
            { id: 1, type: 'Comment', author_id: 99, body: 'hi', public: true, created_at: '2025-01-01T00:00:00Z' },
          ],
        });
      }
      return jsonRes({
        ticket: {
          id: 7, subject: 'help', description: 'a problem', status: 'open',
          requester_id: 11, created_at: '2025-01-01T00:00:00Z', updated_at: '2025-01-02T00:00:00Z',
        },
      });
    });
    const a = new ZendeskAdapter(CREDS, fetch);
    const detail = await a.getTicket('7');
    expect(detail.description).toBe('a problem');
    expect(detail.comments).toHaveLength(1);
    expect(detail.comments[0].body).toBe('hi');
    expect(calls).toHaveLength(2);
  });

  it('replyToTicket() PUTs comment payload and sets status when asStatus given', async () => {
    const { fetch, calls } = mockFetch(() => jsonRes({ ticket: { id: 7 } }));
    const a = new ZendeskAdapter(CREDS, fetch);
    await a.replyToTicket('7', 'thanks', { public: true, asStatus: 'solved' });
    expect(calls[0].init?.method).toBe('PUT');
    const body = JSON.parse(String(calls[0].init?.body));
    expect(body.ticket.comment.body).toBe('thanks');
    expect(body.ticket.comment.public).toBe(true);
    expect(body.ticket.status).toBe('solved');
  });

  it('updateStatus() maps on_hold -> hold', async () => {
    const { fetch, calls } = mockFetch(() => jsonRes({ ticket: { id: 7 } }));
    const a = new ZendeskAdapter(CREDS, fetch);
    await a.updateStatus('7', 'on_hold');
    const body = JSON.parse(String(calls[0].init?.body));
    expect(body.ticket.status).toBe('hold');
  });

  it('searchTickets() includes type:ticket and maps results', async () => {
    const { fetch, calls } = mockFetch(() =>
      jsonRes({ results: [{ id: 1, subject: 's', status: 'open', requester_id: 1, created_at: 't', updated_at: 't' }] }),
    );
    const a = new ZendeskAdapter(CREDS, fetch);
    const r = await a.searchTickets('login broken');
    expect(r.items).toHaveLength(1);
    // URLSearchParams encodes spaces as '+', so check both forms.
    const decoded = decodeURIComponent(calls[0].url).replace(/\+/g, ' ');
    expect(decoded).toContain('type:ticket login broken');
  });

  it('translates 401 -> AuthError', async () => {
    const { fetch } = mockFetch(() => new Response('nope', { status: 401 }));
    const a = new ZendeskAdapter(CREDS, fetch);
    await expect(a.connect()).rejects.toBeInstanceOf(AuthError);
  });

  it('translates 404 -> NotFoundError', async () => {
    const { fetch } = mockFetch(() => new Response('nope', { status: 404 }));
    const a = new ZendeskAdapter(CREDS, fetch);
    await expect(a.getTicket('missing')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('translates 429 -> RateLimitError with retryAfter', async () => {
    const { fetch } = mockFetch(() => new Response('slow', { status: 429, headers: { 'retry-after': '12' } }));
    const a = new ZendeskAdapter(CREDS, fetch);
    try {
      await a.listTickets();
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(RateLimitError);
      expect((e as RateLimitError).retryAfter).toBe(12);
    }
  });
});
