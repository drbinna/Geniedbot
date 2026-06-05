/**
 * Kayako adapter — STUB
 *
 * Docs:    https://developer.kayako.com/api/v1/
 * Auth:    Basic (email:password) or session-based via /auth.json
 * Base:    https://${subdomain}.kayako.com/api/v1
 *
 * Endpoints to flesh out:
 *   GET  /cases                      (list)
 *   GET  /cases/{id}                 (get)
 *   GET  /cases/{id}/posts           (comments)
 *   POST /cases/{id}/posts           (reply)
 *   PUT  /cases/{id}                 (update status)
 *   GET  /search?query=...&resources=cases  (search)
 *
 * Status mapping (Kayako case status -> canonical):
 *   NEW / OPEN          -> open
 *   PENDING             -> pending
 *   ON_HOLD             -> on_hold
 *   COMPLETED           -> solved
 *   CLOSED              -> closed
 */
import { z } from 'zod';

import type { AdapterFactory, TicketingAdapter } from '../../core/adapter.js';
import { StubAdapter } from '../_stub.js';

export const credSchema = z.object({
  subdomain: z.string().min(1),
  email: z.string().email(),
  password: z.string().min(1),
});

class KayakoAdapter extends StubAdapter {
  readonly provider = 'kayako';
}

const factory: AdapterFactory = {
  provider: 'kayako',
  displayName: 'Kayako',
  credSchema,
  ready: false,
  authModel: 'Basic (email:password)',
  docsUrl: 'https://developer.kayako.com/api/v1/',
  create(creds: unknown): TicketingAdapter {
    return new KayakoAdapter(creds);
  },
};

export default factory;
