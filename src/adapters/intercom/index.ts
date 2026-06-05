/**
 * Intercom adapter — WORKING
 *
 * Docs:  https://developers.intercom.com/docs/references/rest-api/
 * Auth:  Bearer access token
 * Base:  https://api.intercom.io
 *
 * Status mapping (Intercom -> canonical):
 *   open    -> open
 *   snoozed -> on_hold
 *   closed  -> closed
 *   (no native "pending" or "solved" — closed covers both)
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
  TicketStatus,
} from '../../core/types.js';
import { throwForStatus, ValidationError } from '../../core/errors.js';
import { clampLimit, listResult } from '../../core/result.js';

export const credSchema = z.object({
  accessToken: z.string().min(1),
  /** Optional admin id used when sending replies. */
  adminId: z.string().optional(),
});

export type IntercomCreds = z.infer<typeof credSchema>;

interface IntercomConversation {
  id: string;
  title?: string;
  state: string; // open | snoozed | closed
  priority?: string; // priority | not_priority
  created_at: number; // unix seconds
  updated_at: number;
  source?: {
    author?: { id?: string; type?: string; name?: string; email?: string };
    body?: string;
  };
  contacts?: { contacts?: Array<{ id?: string; name?: string; email?: string }> };
  conversation_parts?: { conversation_parts?: IntercomPart[] };
  tags?: { tags?: Array<{ name?: string }> };
  assignee?: { id?: string; name?: string } | null;
  team_assignee_id?: string | null;
}

interface IntercomPart {
  id: string;
  part_type: string;
  body?: string;
  created_at: number;
  author?: { id?: string; type?: string; name?: string };
  notification_message?: string;
}

function isoFromUnix(s: number | undefined): string {
  if (!s) return new Date(0).toISOString();
  return new Date(s * 1000).toISOString();
}

function toCanonicalStatus(s: string | undefined): TicketStatus {
  switch (s) {
    case 'open': return 'open';
    case 'snoozed': return 'on_hold';
    case 'closed': return 'closed';
    default: return 'open';
  }
}

export class IntercomAdapter implements TicketingAdapter {
  readonly provider = 'intercom';
  private creds: IntercomCreds;
  private fetchImpl: typeof fetch;

  constructor(creds: unknown, fetchImpl: typeof fetch = fetch) {
    const parsed = credSchema.safeParse(creds);
    if (!parsed.success) throw new ValidationError(this.provider, parsed.error.message);
    this.creds = parsed.data;
    this.fetchImpl = fetchImpl;
  }

  private get baseUrl(): string {
    return 'https://api.intercom.io';
  }

  private headers(): Record<string, string> {
    return {
      Authorization: `Bearer ${this.creds.accessToken}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'Intercom-Version': '2.11',
    };
  }

  async connect(_creds?: unknown): Promise<ConnectionInfo> {
    const res = await this.fetchImpl(`${this.baseUrl}/me`, { headers: this.headers() });
    await throwForStatus(this.provider, res, 'connect');
    const json = (await res.json()) as { app?: { name?: string; id_code?: string }; email?: string };
    return {
      provider: this.provider,
      accountLabel: json.app?.name ?? json.app?.id_code ?? 'Intercom workspace',
      scopes: json.email ? [json.email] : undefined,
    };
  }

  async listTickets(opts: ListOpts = {}): Promise<ListResult<Ticket>> {
    const limit = clampLimit(opts.limit, 25, 150);
    // Use the search endpoint so we can filter by state if needed.
    const query: Record<string, unknown> = opts.status
      ? { field: 'state', operator: '=', value: Array.isArray(opts.status) ? opts.status[0] : opts.status }
      : { field: 'open', operator: '=', value: true };
    const body: Record<string, unknown> = {
      query,
      pagination: { per_page: limit, ...(opts.cursor ? { starting_after: opts.cursor } : {}) },
    };
    const res = await this.fetchImpl(`${this.baseUrl}/conversations/search`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(body),
    });
    await throwForStatus(this.provider, res, 'listTickets');
    const json = (await res.json()) as {
      conversations: IntercomConversation[];
      pages?: { next?: { starting_after?: string } };
    };
    const items = json.conversations.map((c) => this.mapConversation(c));
    return listResult(items, json.pages?.next?.starting_after);
  }

  async getTicket(id: string): Promise<TicketDetail> {
    const res = await this.fetchImpl(
      `${this.baseUrl}/conversations/${encodeURIComponent(id)}?display_as=plaintext`,
      { headers: this.headers() },
    );
    await throwForStatus(this.provider, res, `getTicket(${id})`);
    const c = (await res.json()) as IntercomConversation;
    const base = this.mapConversation(c);
    const description = c.source?.body ?? '';
    const parts = c.conversation_parts?.conversation_parts ?? [];
    const comments: Comment[] = parts
      .filter((p) => p.body && p.body.length > 0)
      .map((p) => ({
        id: p.id,
        author: {
          id: p.author?.id ?? 'unknown',
          name: p.author?.name,
          isAgent: p.author?.type === 'admin' || p.author?.type === 'bot',
        },
        body: p.body ?? '',
        createdAt: isoFromUnix(p.created_at),
        public: p.part_type !== 'note',
      }));
    return { ...base, description, comments };
  }

  async replyToTicket(id: string, body: string, opts: ReplyOpts = {}): Promise<void> {
    const pub = opts.public ?? true;
    const payload: Record<string, unknown> = {
      message_type: pub ? 'comment' : 'note',
      type: 'admin',
      admin_id: this.creds.adminId ?? '',
      body,
    };
    const res = await this.fetchImpl(`${this.baseUrl}/conversations/${encodeURIComponent(id)}/reply`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(payload),
    });
    await throwForStatus(this.provider, res, `replyToTicket(${id})`);
    if (opts.asStatus) {
      await this.updateStatus(id, opts.asStatus);
    }
  }

  async updateStatus(id: string, status: TicketStatus): Promise<void> {
    // Intercom: close/open/snooze via parts. Easiest: POST /conversations/{id}/parts
    let messageType: string;
    switch (status) {
      case 'closed':
      case 'solved':
        messageType = 'close';
        break;
      case 'on_hold':
        messageType = 'snoozed';
        break;
      case 'pending':
      case 'open':
      default:
        messageType = 'open';
    }
    const payload: Record<string, unknown> = {
      message_type: messageType,
      type: 'admin',
      admin_id: this.creds.adminId ?? '',
    };
    if (messageType === 'snoozed') {
      payload.snoozed_until = Math.floor(Date.now() / 1000) + 24 * 3600;
    }
    const res = await this.fetchImpl(`${this.baseUrl}/conversations/${encodeURIComponent(id)}/parts`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(payload),
    });
    await throwForStatus(this.provider, res, `updateStatus(${id})`);
  }

  async searchTickets(query: string, opts: ListOpts = {}): Promise<ListResult<Ticket>> {
    const limit = clampLimit(opts.limit, 25, 150);
    const body: Record<string, unknown> = {
      query: { field: 'source.body', operator: '~', value: query },
      pagination: { per_page: limit, ...(opts.cursor ? { starting_after: opts.cursor } : {}) },
    };
    const res = await this.fetchImpl(`${this.baseUrl}/conversations/search`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(body),
    });
    await throwForStatus(this.provider, res, 'searchTickets');
    const json = (await res.json()) as {
      conversations: IntercomConversation[];
      pages?: { next?: { starting_after?: string } };
    };
    const items = json.conversations.map((c) => this.mapConversation(c));
    return listResult(items, json.pages?.next?.starting_after);
  }

  private mapConversation(c: IntercomConversation): Ticket {
    const contact = c.contacts?.contacts?.[0];
    const tags = c.tags?.tags?.map((t) => t.name).filter((n): n is string => !!n);
    return {
      id: c.id,
      subject: c.title ?? (c.source?.body ? c.source.body.slice(0, 80) : '(no subject)'),
      status: toCanonicalStatus(c.state),
      priority: c.priority === 'priority' ? 'high' : undefined,
      requester: { id: contact?.id ?? 'unknown', name: contact?.name, email: contact?.email },
      assignee: c.assignee?.id ? { id: c.assignee.id, name: c.assignee.name } : undefined,
      createdAt: isoFromUnix(c.created_at),
      updatedAt: isoFromUnix(c.updated_at),
      tags,
      url: `https://app.intercom.com/a/inbox/conversation/${c.id}`,
    };
  }
}

const factory: AdapterFactory = {
  provider: 'intercom',
  displayName: 'Intercom',
  credSchema,
  ready: true,
  authModel: 'Bearer access token',
  docsUrl: 'https://developers.intercom.com/docs/references/rest-api/',
  create(creds: unknown): TicketingAdapter {
    return new IntercomAdapter(creds);
  },
};

export default factory;
