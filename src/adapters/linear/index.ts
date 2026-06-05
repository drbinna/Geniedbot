/**
 * Linear adapter — WORKING (GraphQL)
 *
 * Docs:  https://developers.linear.app/docs/graphql/working-with-the-graphql-api
 * Auth:  header `Authorization: <apiKey>` (no "Bearer" prefix)
 * Base:  https://api.linear.app/graphql
 *
 * Treats Issues as tickets.
 *
 * Status mapping (Linear state.type -> canonical):
 *   backlog, unstarted, triage -> open
 *   started                    -> pending
 *   completed                  -> solved
 *   canceled                   -> closed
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
import { AdapterError, throwForStatus, ValidationError } from '../../core/errors.js';
import { clampLimit, listResult } from '../../core/result.js';

export const credSchema = z.object({
  apiKey: z.string().min(1),
  /** Optional team key (e.g. "ENG") to scope issue queries. */
  team: z.string().optional(),
});

export type LinearCreds = z.infer<typeof credSchema>;

interface LinearUser {
  id: string;
  name?: string | null;
  email?: string | null;
}

interface LinearIssue {
  id: string;
  identifier: string;
  title: string;
  description?: string | null;
  state?: { id: string; name: string; type: string } | null;
  priority?: number | null;
  priorityLabel?: string | null;
  createdAt: string;
  updatedAt: string;
  url?: string | null;
  creator?: LinearUser | null;
  assignee?: LinearUser | null;
  labels?: { nodes: Array<{ name: string }> };
  comments?: { nodes: LinearComment[] };
}

interface LinearComment {
  id: string;
  body: string;
  createdAt: string;
  user?: LinearUser | null;
}

const ISSUE_FIELDS = `
  id
  identifier
  title
  description
  priority
  priorityLabel
  createdAt
  updatedAt
  url
  state { id name type }
  creator { id name email }
  assignee { id name email }
  labels { nodes { name } }
`;

function toCanonicalStatus(type: string | undefined): TicketStatus {
  switch (type) {
    case 'backlog':
    case 'unstarted':
    case 'triage':
      return 'open';
    case 'started':
      return 'pending';
    case 'completed':
      return 'solved';
    case 'canceled':
      return 'closed';
    default:
      return 'open';
  }
}

function toPriority(p: number | null | undefined): TicketPriority | undefined {
  // Linear: 0 = no priority, 1 = urgent, 2 = high, 3 = normal, 4 = low
  switch (p) {
    case 1: return 'urgent';
    case 2: return 'high';
    case 3: return 'normal';
    case 4: return 'low';
    default: return undefined;
  }
}

export class LinearAdapter implements TicketingAdapter {
  readonly provider = 'linear';
  private creds: LinearCreds;
  private fetchImpl: typeof fetch;

  constructor(creds: unknown, fetchImpl: typeof fetch = fetch) {
    const parsed = credSchema.safeParse(creds);
    if (!parsed.success) throw new ValidationError(this.provider, parsed.error.message);
    this.creds = parsed.data;
    this.fetchImpl = fetchImpl;
  }

  private headers(): Record<string, string> {
    return {
      Authorization: this.creds.apiKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
  }

  private async gql<T>(query: string, variables: Record<string, unknown> = {}, ctx?: string): Promise<T> {
    const res = await this.fetchImpl('https://api.linear.app/graphql', {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ query, variables }),
    });
    await throwForStatus(this.provider, res, ctx);
    const json = (await res.json()) as { data?: T; errors?: Array<{ message: string }> };
    if (json.errors && json.errors.length > 0) {
      throw new AdapterError(this.provider, json.errors.map((e) => e.message).join('; '));
    }
    if (!json.data) throw new AdapterError(this.provider, 'empty GraphQL response');
    return json.data;
  }

  async connect(_creds?: unknown): Promise<ConnectionInfo> {
    const data = await this.gql<{ viewer: { id: string; name: string; email: string; organization: { name: string } } }>(
      `query { viewer { id name email organization { name } } }`,
      {},
      'connect',
    );
    return {
      provider: this.provider,
      accountLabel: data.viewer.organization?.name ?? data.viewer.email ?? 'Linear workspace',
      scopes: [data.viewer.email],
    };
  }

  async listTickets(opts: ListOpts = {}): Promise<ListResult<Ticket>> {
    const limit = clampLimit(opts.limit, 25, 100);
    const filter: Record<string, unknown> = {};
    if (this.creds.team) filter.team = { key: { eq: this.creds.team } };
    if (opts.assignee) filter.assignee = { id: { eq: opts.assignee } };
    if (opts.status) {
      // Map canonical status filter back to Linear state.type
      const arr = Array.isArray(opts.status) ? opts.status : [opts.status];
      const types = arr.flatMap<string>((s) => {
        switch (s) {
          case 'open': return ['backlog', 'unstarted', 'triage'];
          case 'pending': return ['started'];
          case 'solved': return ['completed'];
          case 'closed': return ['canceled'];
          case 'on_hold': return [];
        }
      });
      if (types.length > 0) filter.state = { type: { in: types } };
    }

    const query = `
      query Issues($first: Int, $after: String, $filter: IssueFilter) {
        issues(first: $first, after: $after, filter: $filter, orderBy: updatedAt) {
          pageInfo { hasNextPage endCursor }
          nodes { ${ISSUE_FIELDS} }
        }
      }
    `;
    const data = await this.gql<{
      issues: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: LinearIssue[] };
    }>(
      query,
      { first: limit, after: opts.cursor ?? null, filter },
      'listTickets',
    );
    const items = data.issues.nodes.map((i) => this.mapIssue(i));
    const cursor =
      data.issues.pageInfo.hasNextPage && data.issues.pageInfo.endCursor
        ? data.issues.pageInfo.endCursor
        : undefined;
    return listResult(items, cursor);
  }

  async getTicket(id: string): Promise<TicketDetail> {
    const query = `
      query Issue($id: String!) {
        issue(id: $id) {
          ${ISSUE_FIELDS}
          comments(first: 100) {
            nodes { id body createdAt user { id name email } }
          }
        }
      }
    `;
    const data = await this.gql<{ issue: LinearIssue | null }>(query, { id }, `getTicket(${id})`);
    if (!data.issue) {
      const { NotFoundError } = await import('../../core/errors.js');
      throw new NotFoundError(this.provider, id);
    }
    const issue = data.issue;
    const base = this.mapIssue(issue);
    const description = issue.description ?? '';
    const comments: Comment[] = (issue.comments?.nodes ?? []).map((c) => ({
      id: c.id,
      author: { id: c.user?.id ?? 'unknown', name: c.user?.name ?? undefined, isAgent: true },
      body: c.body,
      createdAt: c.createdAt,
      public: true,
    }));
    return { ...base, description, comments };
  }

  async replyToTicket(id: string, body: string, opts: ReplyOpts = {}): Promise<void> {
    const mutation = `
      mutation CommentCreate($input: CommentCreateInput!) {
        commentCreate(input: $input) { success }
      }
    `;
    await this.gql<{ commentCreate: { success: boolean } }>(
      mutation,
      { input: { issueId: id, body } },
      `replyToTicket(${id})`,
    );
    if (opts.asStatus) {
      await this.updateStatus(id, opts.asStatus);
    }
  }

  async updateStatus(id: string, status: TicketStatus): Promise<void> {
    // Need a state ID for the target team. Find first workflow state matching the type.
    const wantTypes: string[] = (() => {
      switch (status) {
        case 'open': return ['unstarted', 'backlog', 'triage'];
        case 'pending': return ['started'];
        case 'solved': return ['completed'];
        case 'closed': return ['canceled'];
        case 'on_hold': return ['started'];
      }
    })();

    // Look up the issue to find its team, then a matching state.
    const lookup = await this.gql<{
      issue: { team: { states: { nodes: Array<{ id: string; type: string }> } } } | null;
    }>(
      `query($id: String!) { issue(id: $id) { team { states { nodes { id type } } } } }`,
      { id },
      `updateStatus.lookup(${id})`,
    );
    if (!lookup.issue) {
      const { NotFoundError } = await import('../../core/errors.js');
      throw new NotFoundError(this.provider, id);
    }
    const states = lookup.issue.team.states.nodes;
    const target = states.find((s) => wantTypes.includes(s.type));
    if (!target) throw new AdapterError(this.provider, `no workflow state matching ${status}`);

    const mutation = `
      mutation IssueUpdate($id: String!, $input: IssueUpdateInput!) {
        issueUpdate(id: $id, input: $input) { success }
      }
    `;
    await this.gql<{ issueUpdate: { success: boolean } }>(
      mutation,
      { id, input: { stateId: target.id } },
      `updateStatus(${id})`,
    );
  }

  async searchTickets(query: string, opts: ListOpts = {}): Promise<ListResult<Ticket>> {
    const limit = clampLimit(opts.limit, 25, 100);
    const gql = `
      query Search($q: String!, $first: Int, $after: String) {
        issues(filter: { title: { containsIgnoreCase: $q } }, first: $first, after: $after) {
          pageInfo { hasNextPage endCursor }
          nodes { ${ISSUE_FIELDS} }
        }
      }
    `;
    const data = await this.gql<{
      issues: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: LinearIssue[] };
    }>(
      gql,
      { q: query, first: limit, after: opts.cursor ?? null },
      'searchTickets',
    );
    const items = data.issues.nodes.map((i) => this.mapIssue(i));
    const cursor =
      data.issues.pageInfo.hasNextPage && data.issues.pageInfo.endCursor
        ? data.issues.pageInfo.endCursor
        : undefined;
    return listResult(items, cursor);
  }

  private mapIssue(i: LinearIssue): Ticket {
    return {
      id: i.id,
      subject: i.title,
      status: toCanonicalStatus(i.state?.type),
      priority: toPriority(i.priority),
      requester: {
        id: i.creator?.id ?? 'unknown',
        name: i.creator?.name ?? undefined,
        email: i.creator?.email ?? undefined,
      },
      assignee: i.assignee?.id
        ? { id: i.assignee.id, name: i.assignee.name ?? undefined }
        : undefined,
      createdAt: i.createdAt,
      updatedAt: i.updatedAt,
      tags: i.labels?.nodes.map((l) => l.name),
      url: i.url ?? undefined,
    };
  }
}

const factory: AdapterFactory = {
  provider: 'linear',
  displayName: 'Linear',
  credSchema,
  ready: true,
  authModel: 'Personal API key (header, no Bearer prefix)',
  docsUrl: 'https://developers.linear.app/docs/graphql/working-with-the-graphql-api',
  create(creds: unknown): TicketingAdapter {
    return new LinearAdapter(creds);
  },
};

export default factory;
