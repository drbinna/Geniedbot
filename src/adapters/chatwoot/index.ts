/**
 * Chatwoot adapter — STUB
 *
 * Docs:    https://www.chatwoot.com/developers/api/
 * Auth:    API access token header `api_access_token: <token>`
 *
 * Endpoints to flesh out:
 *   GET  /api/v1/accounts/{accountId}/conversations               (list)
 *   GET  /api/v1/accounts/{accountId}/conversations/{id}          (get)
 *   GET  /api/v1/accounts/{accountId}/conversations/{id}/messages (comments)
 *   POST /api/v1/accounts/{accountId}/conversations/{id}/messages (reply)
 *   POST /api/v1/accounts/{accountId}/conversations/{id}/toggle_status (update status)
 *   GET  /api/v1/accounts/{accountId}/conversations/search        (search)
 *
 * Status mapping (Chatwoot -> canonical):
 *   open      -> open
 *   pending   -> pending
 *   snoozed   -> on_hold
 *   resolved  -> solved
 */
import { z } from 'zod';

import type { AdapterFactory, TicketingAdapter } from '../../core/adapter.js';
import { StubAdapter } from '../_stub.js';

export const credSchema = z.object({
  baseUrl: z.string().url(),
  accountId: z.string().min(1),
  apiAccessToken: z.string().min(1),
});

class ChatwootAdapter extends StubAdapter {
  readonly provider = 'chatwoot';
}

const factory: AdapterFactory = {
  provider: 'chatwoot',
  displayName: 'Chatwoot',
  credSchema,
  ready: false,
  authModel: 'API access token (custom header)',
  docsUrl: 'https://www.chatwoot.com/developers/api/',
  create(creds: unknown): TicketingAdapter {
    return new ChatwootAdapter(creds);
  },
};

export default factory;
