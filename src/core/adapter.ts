import type { ZodTypeAny } from 'zod';
import type {
  ConnectionInfo,
  ListOpts,
  ListResult,
  ReplyOpts,
  Ticket,
  TicketDetail,
  TicketStatus,
} from './types.js';

/**
 * The contract every ticketing adapter must implement.
 *
 * Implementations should:
 *  - normalize provider-specific status names to TicketStatus
 *  - throw AuthError on 401, NotFoundError on 404, RateLimitError on 429
 *  - let unexpected errors propagate (do not swallow)
 */
export interface TicketingAdapter {
  readonly provider: string;
  connect(creds: unknown): Promise<ConnectionInfo>;
  listTickets(opts?: ListOpts): Promise<ListResult<Ticket>>;
  getTicket(id: string): Promise<TicketDetail>;
  replyToTicket(id: string, body: string, opts?: ReplyOpts): Promise<void>;
  updateStatus(id: string, status: TicketStatus): Promise<void>;
  searchTickets(query: string, opts?: ListOpts): Promise<ListResult<Ticket>>;
}

export interface AdapterFactory {
  provider: string;
  displayName: string;
  /** zod schema describing the credentials this adapter needs (for onboarding UI hints). */
  credSchema: ZodTypeAny;
  /** "working" adapters return true; stubs return false. */
  ready: boolean;
  /** Brief auth model description, e.g. "API token (Basic)" or "Bearer token". */
  authModel: string;
  /** Link to official docs. */
  docsUrl: string;
  create(creds: unknown): TicketingAdapter;
}
