import { describe, it, expect } from 'vitest';

import { IntercomAdapter } from '../src/adapters/intercom/index.js';
import { AuthError } from '../src/core/errors.js';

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

const CREDS = { accessToken: 'tok', adminId: 'admin-1' };

describe('IntercomAdapter', () => {
  it('connect() uses Bearer auth and reports workspace name', async () => {
    const { fetch, calls } = mockFetch(() => jsonRes({ app: { name: 'Acme Workspace' }, email: 'ag@acme.com' }));
    const a = new IntercomAdapter(CREDS, fetch);
    const info = await a.connect();
    expect(info.accountLabel).toBe('Acme Workspace');
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer tok');
    expect(calls[0].url).toBe('https://api.intercom.io/me');
  });

  it('listTickets() POSTs to /conversations/search and maps state', async () => {
    const { fetch, calls } = mockFetch(() =>
      jsonRes({
        conversations: [
          {
            id: 'c1', title: 'help', state: 'snoozed', priority: 'priority',
            created_at: 1700000000, updated_at: 1700000100,
            contacts: { contacts: [{ id: 'u1', name: 'Pat', email: 'pat@acme.com' }] },
            assignee: { id: 'admin-1', name: 'Agent' },
          },
        ],
        pages: { next: { starting_after: 'NEXT' } },
      }),
    );
    const a = new IntercomAdapter(CREDS, fetch);
    const r = await a.listTickets({ limit: 5 });
    expect(calls[0].url).toBe('https://api.intercom.io/conversations/search');
    expect(calls[0].init?.method).toBe('POST');
    expect(r.items[0].status).toBe('on_hold');
    expect(r.items[0].requester.email).toBe('pat@acme.com');
    expect(r.nextCursor).toBe('NEXT');
  });

  it('getTicket() returns description + comment parts', async () => {
    const { fetch } = mockFetch(() =>
      jsonRes({
        id: 'c1', state: 'open',
        created_at: 1, updated_at: 2,
        source: { body: 'I need help', author: { id: 'u1', type: 'user' } },
        contacts: { contacts: [{ id: 'u1' }] },
        conversation_parts: {
          conversation_parts: [
            { id: 'p1', part_type: 'comment', body: 'reply 1', created_at: 3, author: { id: 'admin-1', type: 'admin' } },
            { id: 'p2', part_type: 'note', body: 'private', created_at: 4, author: { id: 'admin-1', type: 'admin' } },
          ],
        },
      }),
    );
    const a = new IntercomAdapter(CREDS, fetch);
    const detail = await a.getTicket('c1');
    expect(detail.description).toBe('I need help');
    expect(detail.comments).toHaveLength(2);
    expect(detail.comments[0].public).toBe(true);
    expect(detail.comments[1].public).toBe(false);
  });

  it('replyToTicket() posts a comment payload with admin id', async () => {
    const { fetch, calls } = mockFetch(() => jsonRes({ id: 'c1' }));
    const a = new IntercomAdapter(CREDS, fetch);
    await a.replyToTicket('c1', 'hello');
    expect(calls[0].url).toBe('https://api.intercom.io/conversations/c1/reply');
    const body = JSON.parse(String(calls[0].init?.body));
    expect(body.message_type).toBe('comment');
    expect(body.admin_id).toBe('admin-1');
    expect(body.body).toBe('hello');
  });

  it('updateStatus(solved) sends close part', async () => {
    const { fetch, calls } = mockFetch(() => jsonRes({}));
    const a = new IntercomAdapter(CREDS, fetch);
    await a.updateStatus('c1', 'solved');
    const body = JSON.parse(String(calls[0].init?.body));
    expect(body.message_type).toBe('close');
    expect(calls[0].url).toBe('https://api.intercom.io/conversations/c1/parts');
  });

  it('401 -> AuthError', async () => {
    const { fetch } = mockFetch(() => new Response('nope', { status: 401 }));
    const a = new IntercomAdapter(CREDS, fetch);
    await expect(a.connect()).rejects.toBeInstanceOf(AuthError);
  });
});
