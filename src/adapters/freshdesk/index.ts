/**
 * Freshdesk adapter — WORKING
 *
 * Docs:  https://developers.freshdesk.com/api/
 * Auth:  Basic — base64("<apiKey>:X")
 * Base:  https://${domain}.freshdesk.com/api/v2
 *
 * Status mapping (Freshdesk -> canonical):
 *   2 (open)            -> open
 *   3 (pending)         -> pending
 *   6 (waiting on cust) -> on_hold
 *   4 (resolved)        -> solved
 *   5 (closed)          -> closed
 *
 * Canonical -> Freshdesk:
 *   open -> 2, pending -> 3, on_hold -> 6, solved -> 4, closed -> 5
 */
import { z } from 'zod';

import type { AdapterFactory, TicketingAdapter } from '../../core/adapter.js';
import type {
  Comment,
  ConnectionInfo,
  ListOpts,
  ListResult,
  ReplyOpts,
  Ticket,
  TicketDetail,
  TicketPriority,
  TicketStatus,
} from '../../core/types.js';
import { throwForStatus, ValidationError } from '../../core/errors.js';
import { clampLimit, listResult } from '../../core/result.js';

export const credSchema = z.object({
  domain: z.string().min(1), // subdomain only (no .freshdesk.com)
  apiKey: z.string().min(1),
});

export type FreshdeskCreds = z.infer<typeof credSchema>;

interface FreshdeskTicket {
  id: number;
  subject?: string;
  description_text?: string;
  description?: string;
  status: number;
  priority?: number;
  requester_id?: number;
  responder_id?: number;
  created_at: string;
  updated_at: string;
  tags?: string[];
  requester?: { id?: number; name?: string; email?: string };
}

interface FreshdeskConversation {
  id: number;
  user_id?: number;
  body: string;
  body_text?: string;
  incoming?: boolean;
  private?: boolean;
  created_at: string;
}

function toCanonicalStatus(s: number | undefined): TicketStatus {
  switch (s) {
    case 2: return 'open';
    case 3: return 'pending';
    case 4: return 'solved';
    case 5: return 'closed';
    case 6: return 'on_hold';
    default: return 'open';
  }
}

function toFreshdeskStatus(s: TicketStatus): number {
  switch (s) {
    case 'open': return 2;
    case 'pending': return 3;
    case 'on_hold': return 6;
    case 'solved': return 4;
    case 'closed': return 5;
  }
}

function toPriority(p: number | undefined): TicketPriority | undefined {
  switch (p) {
    case 1: return 'low';
    case 2: return 'normal';
    case 3: return 'high';
    case 4: return 'urgent';
    default: return undefined;
  }
}

export class FreshdeskAdapter implements TicketingAdapter {
  readonly provider = 'freshdesk';
  private creds: FreshdeskCreds;
  private fetchImpl: typeof fetch;

  constructor(creds: unknown, fetchImpl: typeof fetch = fetch) {
    const parsed = credSchema.safeParse(creds);
    if (!parsed.success) throw new ValidationError(this.provider, parsed.error.message);
    this.creds = parsed.data;
    this.fetchImpl = fetchImpl;
  }

  private get baseUrl(): string {
    return `https://${this.creds.domain}.freshdesk.com/api/v2`;
  }

  private headers(): Record<string, string> {
    const b64 = Buffer.from(`${this.creds.apiKey}:X`, 'utf8').toString('base64');
    return {
      Authorization: `Basic ${b64}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
  }

  async connect(_creds?: unknown): Promise<ConnectionInfo> {
    const res = await this.fetchImpl(`${this.baseUrl}/agents/me`, { headers: this.headers() });
    await throwForStatus(this.provider, res, 'connect');
    const json = (await res.json()) as { contact?: { email?: string; name?: string } };
    return {
      provider: this.provider,
      accountLabel: `${this.creds.domain}.freshdesk.com`,
      scopes: json.contact?.email ? [json.contact.email] : undefined,
    };
  }

  async listTickets(opts: ListOpts = {}): Promise<ListResult<Ticket>> {
    const limit = clampLimit(opts.limit, 25, 100);
    const params = new URLSearchParams();
    params.set('per_page', String(limit));
    if (opts.cursor) params.set('page', opts.cursor); // Freshdesk uses numeric page
    const url = `${this.baseUrl}/tickets?${params.toString()}`;
    const res = await this.fetchImpl(url, { headers: this.headers() });
    await throwForStatus(this.provider, res, 'listTickets');
    const json = (await res.json()) as FreshdeskTicket[];
    const items = json.map((t) => this.mapTicket(t));
    // If we got a full page, hint at the next page.
    const nextPage = items.length === limit ? String(Number(opts.cursor ?? 1) + 1) : undefined;
    return listResult(items, nextPage);
  }

  async getTicket(id: string): Promise<TicketDetail> {
    const tRes = await this.fetchImpl(`${this.baseUrl}/tickets/${encodeURIComponent(id)}?include=requester`, {
      headers: this.headers(),
    });
    await throwForStatus(this.provider, tRes, `getTicket(${id})`);
    const t = (await tRes.json()) as FreshdeskTicket;

    const cRes = await this.fetchImpl(`${this.baseUrl}/tickets/${encodeURIComponent(id)}/conversations`, {
      headers: this.headers(),
    });
    await throwForStatus(this.provider, cRes, `getTicket.conversations(${id})`);
    const conv = (await cRes.json()) as FreshdeskConversation[];

    const base = this.mapTicket(t);
    const description = t.description_text ?? t.description ?? '';
    const comments: Comment[] = conv.map((c) => ({
      id: String(c.id),
      author: {
        id: c.user_id ? String(c.user_id) : 'unknown',
        isAgent: !c.incoming,
      },
      body: c.body_text ?? c.body,
      htmlBody: c.body,
      createdAt: c.created_at,
      public: !c.private,
    }));
    return { ...base, description, comments };
  }

  async replyToTicket(id: string, body: string, opts: ReplyOpts = {}): Promise<void> {
    const pub = opts.public ?? true;
    // Freshdesk: public reply uses /reply; private uses /notes
    const endpoint = pub ? 'reply' : 'notes';
    const payload: Record<string, unknown> = pub ? { body } : { body, private: true };
    const res = await this.fetchImpl(`${this.baseUrl}/tickets/${encodeURIComponent(id)}/${endpoint}`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(payload),
    });
    await throwForStatus(this.provider, res, `replyToTicket(${id})`);
    if (opts.asStatus) await this.updateStatus(id, opts.asStatus);
  }

  async updateStatus(id: string, status: TicketStatus): Promise<void> {
    const res = await this.fetchImpl(`${this.baseUrl}/tickets/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: this.headers(),
      body: JSON.stringify({ status: toFreshdeskStatus(status) }),
    });
    await throwForStatus(this.provider, res, `updateStatus(${id})`);
  }

  async searchTickets(query: string, opts: ListOpts = {}): Promise<ListResult<Ticket>> {
    const limit = clampLimit(opts.limit, 25, 30); // Freshdesk search caps at 30
    // Search filter wants `query="..."`
    const q = `"${query.replace(/"/g, '\\"')}"`;
    const params = new URLSearchParams();
    params.set('query', q);
    if (opts.cursor) params.set('page', opts.cursor);
    const url = `${this.baseUrl}/search/tickets?${params.toString()}`;
    const res = await this.fetchImpl(url, { headers: this.headers() });
    await throwForStatus(this.provider, res, 'searchTickets');
    const json = (await res.json()) as { results: FreshdeskTicket[]; total?: number };
    const items = json.results.map((t) => this.mapTicket(t));
    const nextPage = items.length === limit ? String(Number(opts.cursor ?? 1) + 1) : undefined;
    return listResult(items, nextPage);
  }

  private mapTicket(t: FreshdeskTicket): Ticket {
    return {
      id: String(t.id),
      subject: t.subject ?? '(no subject)',
      status: toCanonicalStatus(t.status),
      priority: toPriority(t.priority),
      requester: {
        id: t.requester?.id ? String(t.requester.id) : t.requester_id ? String(t.requester_id) : 'unknown',
        name: t.requester?.name,
        email: t.requester?.email,
      },
      assignee: t.responder_id ? { id: String(t.responder_id) } : undefined,
      createdAt: t.created_at,
      updatedAt: t.updated_at,
      tags: t.tags,
      url: `https://${this.creds.domain}.freshdesk.com/a/tickets/${t.id}`,
    };
  }
}

const factory: AdapterFactory = {
  provider: 'freshdesk',
  displayName: 'Freshdesk',
  credSchema,
  ready: true,
  authModel: 'API key (Basic apiKey:X)',
  docsUrl: 'https://developers.freshdesk.com/api/',
  create(creds: unknown): TicketingAdapter {
    return new FreshdeskAdapter(creds);
  },
};

export default factory;
