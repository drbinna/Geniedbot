/**
 * HubSpot Service Hub adapter — STUB
 *
 * Docs:    https://developers.hubspot.com/docs/api/conversations/tickets
 * Auth:    Private app access token (Bearer)
 *
 * Endpoints to flesh out:
 *   GET  /crm/v3/objects/tickets             (list)
 *   GET  /crm/v3/objects/tickets/{id}        (get)
 *   GET  /crm/v3/objects/tickets/{id}/associations/notes  (comments)
 *   POST /crm/v3/objects/notes               (reply / note)
 *   PATCH /crm/v3/objects/tickets/{id}       (update status — hs_pipeline_stage)
 *   POST /crm/v3/objects/tickets/search      (search)
 *
 * Status mapping uses pipeline stage labels; default Support pipeline:
 *   "New" / "Waiting on contact" -> open
 *   "Waiting on us"              -> pending
 *   "Closed"                     -> closed/solved
 */
import { z } from 'zod';

import type { AdapterFactory, TicketingAdapter } from '../../core/adapter.js';
import { StubAdapter } from '../_stub.js';

export const credSchema = z.object({
  accessToken: z.string().min(1),
  pipelineId: z.string().optional(),
});

class HubSpotAdapter extends StubAdapter {
  readonly provider = 'hubspot';
}

const factory: AdapterFactory = {
  provider: 'hubspot',
  displayName: 'HubSpot Service Hub',
  credSchema,
  ready: false,
  authModel: 'Private app access token (Bearer)',
  docsUrl: 'https://developers.hubspot.com/docs/api/conversations/tickets',
  create(creds: unknown): TicketingAdapter {
    return new HubSpotAdapter(creds);
  },
};

export default factory;
