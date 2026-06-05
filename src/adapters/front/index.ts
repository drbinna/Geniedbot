/**
 * Front adapter — STUB
 *
 * Docs:    https://dev.frontapp.com/reference/introduction
 * Auth:    API token (Bearer)
 *
 * Endpoints to flesh out:
 *   GET  /conversations                 (list)
 *   GET  /conversations/{id}            (get)
 *   GET  /conversations/{id}/messages   (comments / messages)
 *   POST /conversations/{id}/messages   (reply)
 *   PATCH /conversations/{id}           (update status)
 *   GET  /conversations/search/{query}  (search)
 *
 * Status mapping (Front -> canonical):
 *   unassigned, assigned   -> open
 *   archived               -> closed
 *   trashed                -> closed
 */
import { z } from 'zod';

import type { AdapterFactory, TicketingAdapter } from '../../core/adapter.js';
import { StubAdapter } from '../_stub.js';

export const credSchema = z.object({
  apiToken: z.string().min(1),
  inboxId: z.string().optional(),
});

class FrontAdapter extends StubAdapter {
  readonly provider = 'front';
}

const factory: AdapterFactory = {
  provider: 'front',
  displayName: 'Front',
  credSchema,
  ready: false,
  authModel: 'API token (Bearer)',
  docsUrl: 'https://dev.frontapp.com/reference/introduction',
  create(creds: unknown): TicketingAdapter {
    return new FrontAdapter(creds);
  },
};

export default factory;
