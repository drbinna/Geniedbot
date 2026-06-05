// Canonical types every adapter normalizes to.

export type TicketStatus = 'open' | 'pending' | 'on_hold' | 'solved' | 'closed';
export type TicketPriority = 'low' | 'normal' | 'high' | 'urgent';

export interface Ticket {
  id: string;
  subject: string;
  status: TicketStatus;
  priority?: TicketPriority;
  requester: { id: string; name?: string; email?: string };
  assignee?: { id: string; name?: string };
  createdAt: string; // ISO
  updatedAt: string; // ISO
  tags?: string[];
  url?: string;
}

export interface Comment {
  id: string;
  author: { id: string; name?: string; isAgent: boolean };
  body: string;
  htmlBody?: string;
  createdAt: string;
  public: boolean;
}

export interface TicketDetail extends Ticket {
  description: string;
  comments: Comment[];
}

export interface ListOpts {
  status?: TicketStatus | TicketStatus[];
  assignee?: string;
  limit?: number;
  cursor?: string;
}

export interface ListResult<T> {
  items: T[];
  nextCursor?: string;
}

export interface ReplyOpts {
  public?: boolean;        // default true
  asStatus?: TicketStatus; // optionally change status with reply
}

export interface ConnectionInfo {
  provider: string;
  accountLabel: string;    // e.g. "acme.zendesk.com" or workspace name
  scopes?: string[];
}
