/**
 * Help Scout adapter — STUB
 *
 * Docs:    https://developer.helpscout.com/mailbox-api/
 * Auth:    OAuth2 client credentials (app id + secret) -> Bearer access token
 *
 * Endpoints to flesh out:
 *   GET  /v2/conversations                    (list)
 *   GET  /v2/conversations/{id}               (get)
 *   GET  /v2/conversations/{id}/threads       (comments)
 *   POST /v2/conversations/{id}/reply         (reply)
 *   PATCH /v2/conversations/{id}              (update status)
 *   GET  /v2/conversations?query=...          (search)
 *
 * Status mapping (Help Scout -> canonical):
 *   active  -> open
 *   pending -> pending
 *   closed  -> closed
 *   spam    -> closed
 */
import { z } from 'zod';

import type { AdapterFactory, TicketingAdapter } from '../../core/adapter.js';
import { StubAdapter } from '../_stub.js';

export const credSchema = z.object({
  appId: z.string().min(1),
  appSecret: z.string().min(1),
  mailboxId: z.string().optional(),
});

class HelpScoutAdapter extends StubAdapter {
  readonly provider = 'helpscout';
}

const factory: AdapterFactory = {
  provider: 'helpscout',
  displayName: 'Help Scout',
  credSchema,
  ready: false,
  authModel: 'OAuth2 client credentials',
  docsUrl: 'https://developer.helpscout.com/mailbox-api/',
  create(creds: unknown): TicketingAdapter {
    return new HelpScoutAdapter(creds);
  },
};

export default factory;
