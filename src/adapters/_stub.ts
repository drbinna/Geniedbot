/**
 * Shared helpers for stub adapters: a class that implements the full
 * TicketingAdapter interface by throwing NotImplementedError everywhere.
 *
 * Stub adapters extend this class and supply a `provider` name.
 */

import type { TicketingAdapter } from '../core/adapter.js';
import type {
  ConnectionInfo,
  ListOpts,
  ListResult,
  ReplyOpts,
  Ticket,
  TicketDetail,
  TicketStatus,
} from '../core/types.js';
import { NotImplementedError } from '../core/errors.js';

export abstract class StubAdapter implements TicketingAdapter {
  abstract readonly provider: string;

  // We accept `creds` so subclasses can still validate with zod if they want.
  constructor(_creds: unknown) {}

  async connect(_creds: unknown): Promise<ConnectionInfo> {
    throw new NotImplementedError(this.provider, 'connect');
  }
  async listTickets(_opts?: ListOpts): Promise<ListResult<Ticket>> {
    throw new NotImplementedError(this.provider, 'listTickets');
  }
  async getTicket(_id: string): Promise<TicketDetail> {
    throw new NotImplementedError(this.provider, 'getTicket');
  }
  async replyToTicket(_id: string, _body: string, _opts?: ReplyOpts): Promise<void> {
    throw new NotImplementedError(this.provider, 'replyToTicket');
  }
  async updateStatus(_id: string, _status: TicketStatus): Promise<void> {
    throw new NotImplementedError(this.provider, 'updateStatus');
  }
  async searchTickets(_query: string, _opts?: ListOpts): Promise<ListResult<Ticket>> {
    throw new NotImplementedError(this.provider, 'searchTickets');
  }
}
