/**
 * Zendesk adapter — WORKING
 *
 * Docs:    https://developer.zendesk.com/api-reference/ticketing/introduction/
 * Auth:    Basic — base64("<email>/token:<apiToken>")
 * Base:    https://${subdomain}.zendesk.com/api/v2
 *
 * Status mapping (Zendesk -> canonical):
 *   new      -> open
 *   open     -> open
 *   pending  -> pending
 *   hold     -> on_hold
 *   solved   -> solved
 *   closed   -> closed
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
  subdomain: z.string().min(1),
  email: z.string().email(),
  apiToken: z.string().min(1),
});

export type ZendeskCreds = z.infer<typeof credSchema>;

const STATUS_MAP: Record<string, TicketStatus> = {
  new: 'open',
  open: 'open',
  pending: 'pending',
  hold: 'on_hold',
  solved: 'solved',
  closed: 'closed',
};

function toCanonicalStatus(s: string | undefined): TicketStatus {
  if (!s) return 'open';
  return STATUS_MAP[s] ?? 'open';
}

function toZendeskStatus(s: TicketStatus): string {
  switch (s) {
    case 'open': return 'open';
    case 'pending': return 'pending';
    case 'on_hold': return 'hold';
    case 'solved': return 'solved';
    case 'closed': return 'closed';
  }
}

const PRIORITY_MAP: Record<string, TicketPriority> = {
  low: 'low',
  normal: 'normal',
  high: 'high',
  urgent: 'urgent',
};

interface ZendeskUser {
  id: number;
  name?: string;
  email?: string;
}

interface ZendeskTicket {
  id: number;
  subject?: string;
  description?: string;
  status: string;
  priority?: string;
  requester_id?: number;
  assignee_id?: number;
  created_at: string;
  updated_at: string;
  tags?: string[];
  url?: string;
}

interface ZendeskComment {
  id: number;
  type: string;
  author_id: number;
  body: string;
  html_body?: string;
  public: boolean;
  created_at: string;
}

export class ZendeskAdapter implements TicketingAdapter {
  readonly provider = 'zendesk';
  private creds: ZendeskCreds;
  private fetchImpl: typeof fetch;

  constructor(creds: unknown, fetchImpl: typeof fetch = fetch) {
    const parsed = credSchema.safeParse(creds);
    if (!parsed.success) {
      throw new ValidationError(this.provider, parsed.error.message);
    }
    this.creds = parsed.data;
    this.fetchImpl = fetchImpl;
  }

  private get baseUrl(): string {
    return `https://${this.creds.subdomain}.zendesk.com/api/v2`;
  }

  private authHeader(): string {
    const raw = `${this.creds.email}/token:${this.creds.apiToken}`;
    // btoa is available globally in Node 18+ but Buffer is canonical here
    const b64 = Buffer.from(raw, 'utf8').toString('base64');
    return `Basic ${b64}`;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      Authorization: this.authHeader(),
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...extra,
    };
  }

  async connect(_creds?: unknown): Promise<ConnectionInfo> {
    const res = await this.fetchImpl(`${this.baseUrl}/users/me.json`, {
      headers: this.headers(),
    });
    await throwForStatus(this.provider, res, 'connect');
    const json = (await res.json()) as { user?: ZendeskUser };
    return {
      provider: this.provider,
      accountLabel: `${this.creds.subdomain}.zendesk.com`,
      scopes: json.user?.email ? [json.user.email] : undefined,
    };
  }

  async listTickets(opts: ListOpts = {}): Promise<ListResult<Ticket>> {
    const limit = clampLimit(opts.limit, 25, 100);
    // Zendesk cursor pagination: `page[size]=<n>` and `page[after]=<cursor>`.
    const params = new URLSearchParams();
    params.set('page[size]', String(limit));
    if (opts.cursor) params.set('page[after]', opts.cursor);

    const url = `${this.baseUrl}/tickets.json?${params.toString()}`;
    const res = await this.fetchImpl(url, { headers: this.headers() });
    await throwForStatus(this.provider, res, 'listTickets');
    const json = (await res.json()) as {
      tickets: ZendeskTicket[];
      meta?: { has_more?: boolean; after_cursor?: string | null };
    };
    const items = json.tickets.map((t) => this.mapTicket(t));
    const nextCursor = json.meta?.has_more && json.meta.after_cursor ? json.meta.after_cursor : undefined;
    return listResult(items, nextCursor);
  }

  async getTicket(id: string): Promise<TicketDetail> {
    const tRes = await this.fetchImpl(`${this.baseUrl}/tickets/${encodeURIComponent(id)}.json`, {
      headers: this.headers(),
    });
    await throwForStatus(this.provider, tRes, `getTicket(${id})`);
    const tJson = (await tRes.json()) as { ticket: ZendeskTicket };

    const cRes = await this.fetchImpl(`${this.baseUrl}/tickets/${encodeURIComponent(id)}/comments.json`, {
      headers: this.headers(),
    });
    await throwForStatus(this.provider, cRes, `getTicket.comments(${id})`);
    const cJson = (await cRes.json()) as { comments: ZendeskComment[] };

    const base = this.mapTicket(tJson.ticket);
    const description = tJson.ticket.description ?? '';
    const comments: Comment[] = cJson.comments.map((c) => ({
      id: String(c.id),
      author: { id: String(c.author_id), isAgent: c.type !== 'Comment' ? false : !c.public ? true : true },
      body: c.body,
      htmlBody: c.html_body,
      createdAt: c.created_at,
      public: c.public,
    }));
    return { ...base, description, comments };
  }

  async replyToTicket(id: string, body: string, opts: ReplyOpts = {}): Promise<void> {
    const pub = opts.public ?? true;
    const payload: Record<string, unknown> = {
      ticket: {
        comment: { body, public: pub },
      },
    };
    if (opts.asStatus) {
      (payload.ticket as Record<string, unknown>).status = toZendeskStatus(opts.asStatus);
    }
    const res = await this.fetchImpl(`${this.baseUrl}/tickets/${encodeURIComponent(id)}.json`, {
      method: 'PUT',
      headers: this.headers(),
      body: JSON.stringify(payload),
    });
    await throwForStatus(this.provider, res, `replyToTicket(${id})`);
  }

  async updateStatus(id: string, status: TicketStatus): Promise<void> {
    const res = await this.fetchImpl(`${this.baseUrl}/tickets/${encodeURIComponent(id)}.json`, {
      method: 'PUT',
      headers: this.headers(),
      body: JSON.stringify({ ticket: { status: toZendeskStatus(status) } }),
    });
    await throwForStatus(this.provider, res, `updateStatus(${id})`);
  }

  async searchTickets(query: string, opts: ListOpts = {}): Promise<ListResult<Ticket>> {
    const limit = clampLimit(opts.limit, 25, 100);
    const params = new URLSearchParams();
    params.set('query', `type:ticket ${query}`);
    params.set('per_page', String(limit));
    const url = `${this.baseUrl}/search.json?${params.toString()}`;
    const res = await this.fetchImpl(url, { headers: this.headers() });
    await throwForStatus(this.provider, res, 'searchTickets');
    const json = (await res.json()) as { results: ZendeskTicket[]; next_page?: string | null };
    const items = json.results.map((t) => this.mapTicket(t));
    return listResult(items, json.next_page ?? undefined);
  }

  private mapTicket(t: ZendeskTicket): Ticket {
    return {
      id: String(t.id),
      subject: t.subject ?? '(no subject)',
      status: toCanonicalStatus(t.status),
      priority: t.priority ? PRIORITY_MAP[t.priority] : undefined,
      requester: { id: t.requester_id ? String(t.requester_id) : 'unknown' },
      assignee: t.assignee_id ? { id: String(t.assignee_id) } : undefined,
      createdAt: t.created_at,
      updatedAt: t.updated_at,
      tags: t.tags,
      url: t.url ?? `https://${this.creds.subdomain}.zendesk.com/agent/tickets/${t.id}`,
    };
  }
}

const factory: AdapterFactory = {
  provider: 'zendesk',
  displayName: 'Zendesk',
  credSchema,
  ready: true,
  authModel: 'API token (Basic email/token)',
  docsUrl: 'https://developer.zendesk.com/api-reference/ticketing/introduction/',
  create(creds: unknown): TicketingAdapter {
    return new ZendeskAdapter(creds);
  },
};

export default factory;
