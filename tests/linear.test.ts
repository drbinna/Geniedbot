import { describe, it, expect } from 'vitest';

import { LinearAdapter } from '../src/adapters/linear/index.js';
import { AuthError } from '../src/core/errors.js';

interface MockCall { url: string; init: RequestInit | undefined; body?: unknown }

function mockFetch(handler: (call: MockCall) => Response): { fetch: typeof fetch; calls: MockCall[] } {
  const calls: MockCall[] = [];
  const fn = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = typeof url === 'string' ? url : url instanceof URL ? url.toString() : url.url;
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url: u, init, body });
    return handler({ url: u, init, body });
  }) as unknown as typeof fetch;
  return { fetch: fn, calls };
}

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { 'content-type': 'application/json' },
  });
}

const CREDS = { apiKey: 'lin_api_xxx', team: 'ENG' };

describe('LinearAdapter', () => {
  it('connect() sends apiKey without Bearer prefix', async () => {
    const { fetch, calls } = mockFetch(() =>
      jsonRes({ data: { viewer: { id: 'u', name: 'Pat', email: 'pat@acme.com', organization: { name: 'Acme' } } } }),
    );
    const a = new LinearAdapter(CREDS, fetch);
    const info = await a.connect();
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('lin_api_xxx');
    expect(headers.Authorization.startsWith('Bearer')).toBe(false);
    expect(info.accountLabel).toBe('Acme');
    expect(calls[0].url).toBe('https://api.linear.app/graphql');
  });

  it('listTickets() filters by team key and maps state.type', async () => {
    const { fetch, calls } = mockFetch(() =>
      jsonRes({
        data: {
          issues: {
            pageInfo: { hasNextPage: true, endCursor: 'C2' },
            nodes: [
              {
                id: 'iss-1', identifier: 'ENG-1', title: 'login bug',
                priority: 2, priorityLabel: 'High',
                createdAt: '2025-01-01T00:00:00Z', updatedAt: '2025-01-02T00:00:00Z',
                url: 'https://linear.app/acme/issue/ENG-1',
                state: { id: 's1', name: 'In Progress', type: 'started' },
                creator: { id: 'u1', name: 'Pat', email: 'pat@acme.com' },
                assignee: { id: 'u2', name: 'Kim' },
                labels: { nodes: [{ name: 'bug' }] },
              },
            ],
          },
        },
      }),
    );
    const a = new LinearAdapter(CREDS, fetch);
    const r = await a.listTickets({ limit: 5 });
    expect(r.items).toHaveLength(1);
    expect(r.items[0].status).toBe('pending');
    expect(r.items[0].priority).toBe('high');
    expect(r.items[0].tags).toEqual(['bug']);
    expect(r.nextCursor).toBe('C2');
    // Verify filter was sent
    const bodyVars = (calls[0].body as { variables: { filter: { team: { key: { eq: string } } } } }).variables;
    expect(bodyVars.filter.team.key.eq).toBe('ENG');
  });

  it('replyToTicket() sends commentCreate mutation', async () => {
    const { fetch, calls } = mockFetch(() => jsonRes({ data: { commentCreate: { success: true } } }));
    const a = new LinearAdapter(CREDS, fetch);
    await a.replyToTicket('iss-1', 'hi there');
    const body = calls[0].body as { query: string; variables: { input: { issueId: string; body: string } } };
    expect(body.query).toContain('commentCreate');
    expect(body.variables.input.issueId).toBe('iss-1');
    expect(body.variables.input.body).toBe('hi there');
  });

  it('updateStatus() looks up state and runs issueUpdate', async () => {
    const responses = [
      jsonRes({ data: { issue: { team: { states: { nodes: [
        { id: 'st-completed', type: 'completed' },
        { id: 'st-started', type: 'started' },
      ] } } } } }),
      jsonRes({ data: { issueUpdate: { success: true } } }),
    ];
    let i = 0;
    const { fetch, calls } = mockFetch(() => responses[i++]);
    const a = new LinearAdapter(CREDS, fetch);
    await a.updateStatus('iss-1', 'solved');
    expect(calls).toHaveLength(2);
    const body = calls[1].body as { variables: { input: { stateId: string } } };
    expect(body.variables.input.stateId).toBe('st-completed');
  });

  it('GraphQL errors propagate as AdapterError', async () => {
    const { fetch } = mockFetch(() => jsonRes({ errors: [{ message: 'Bad request' }] }));
    const a = new LinearAdapter(CREDS, fetch);
    await expect(a.listTickets()).rejects.toThrow(/Bad request/);
  });

  it('401 -> AuthError', async () => {
    const { fetch } = mockFetch(() => new Response('nope', { status: 401 }));
    const a = new LinearAdapter(CREDS, fetch);
    await expect(a.connect()).rejects.toBeInstanceOf(AuthError);
  });
});
