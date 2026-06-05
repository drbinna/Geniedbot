/**
 * Pylon adapter — STUB
 *
 * Docs:    https://docs.usepylon.com/pylon-docs/developer/api
 * Auth:    API key (Bearer)
 * Base:    https://api.usepylon.com
 *
 * Endpoints to flesh out:
 *   GET  /issues                  (list)
 *   GET  /issues/{id}             (get)
 *   GET  /issues/{id}/messages    (comments)
 *   POST /issues/{id}/messages    (reply)
 *   PATCH /issues/{id}            (update state)
 *   GET  /issues?query=...        (search)
 *
 * Status mapping (Pylon -> canonical):
 *   new, in_progress     -> open
 *   waiting_on_customer  -> pending
 *   on_hold              -> on_hold
 *   resolved             -> solved
 *   closed               -> closed
 */
import { z } from 'zod';

import type { AdapterFactory, TicketingAdapter } from '../../core/adapter.js';
import { StubAdapter } from '../_stub.js';

export const credSchema = z.object({
  apiKey: z.string().min(1),
});

class PylonAdapter extends StubAdapter {
  readonly provider = 'pylon';
}

const factory: AdapterFactory = {
  provider: 'pylon',
  displayName: 'Pylon',
  credSchema,
  ready: false,
  authModel: 'API key (Bearer)',
  docsUrl: 'https://docs.usepylon.com/pylon-docs/developer/api',
  create(creds: unknown): TicketingAdapter {
    return new PylonAdapter(creds);
  },
};

export default factory;
