/**
 * Gorgias adapter — STUB
 *
 * Docs:    https://developers.gorgias.com/reference/introduction
 * Auth:    Basic — base64("<email>:<apiKey>")
 * Base:    https://${account}.gorgias.com/api
 *
 * Endpoints to flesh out:
 *   GET  /tickets                  (list)
 *   GET  /tickets/{id}             (get)
 *   GET  /tickets/{id}/messages    (comments)
 *   POST /tickets/{id}/messages    (reply)
 *   PUT  /tickets/{id}             (update status)
 *   POST /tickets/search           (search)
 *
 * Status mapping (Gorgias -> canonical):
 *   open    -> open
 *   closed  -> closed
 *   (Gorgias also has snoozed_until for on_hold semantics)
 */
import { z } from 'zod';

import type { AdapterFactory, TicketingAdapter } from '../../core/adapter.js';
import { StubAdapter } from '../_stub.js';

export const credSchema = z.object({
  account: z.string().min(1), // subdomain
  email: z.string().email(),
  apiKey: z.string().min(1),
});

class GorgiasAdapter extends StubAdapter {
  readonly provider = 'gorgias';
}

const factory: AdapterFactory = {
  provider: 'gorgias',
  displayName: 'Gorgias',
  credSchema,
  ready: false,
  authModel: 'API key (Basic email:apiKey)',
  docsUrl: 'https://developers.gorgias.com/reference/introduction',
  create(creds: unknown): TicketingAdapter {
    return new GorgiasAdapter(creds);
  },
};

export default factory;
