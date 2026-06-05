/**
 * ServiceNow adapter — STUB
 *
 * Docs:    https://developer.servicenow.com/dev.do#!/reference/api/utah/rest/c_TableAPI
 * Auth:    Basic (user:pass) or OAuth2
 * Base:    https://${instance}.service-now.com
 *
 * Endpoints to flesh out (Incident table by default; can also use sn_customerservice_case):
 *   GET  /api/now/table/incident                       (list)
 *   GET  /api/now/table/incident/{sys_id}              (get)
 *   GET  /api/now/table/sys_journal_field?...          (comments / work notes)
 *   PATCH /api/now/table/incident/{sys_id}             (reply via comments field)
 *   PATCH /api/now/table/incident/{sys_id}             (update state)
 *   GET  /api/now/table/incident?sysparm_query=...     (search)
 *
 * Status mapping (incident.state -> canonical):
 *   1 New           -> open
 *   2 In Progress   -> open
 *   3 On Hold       -> on_hold
 *   6 Resolved      -> solved
 *   7 Closed        -> closed
 *   8 Canceled      -> closed
 */
import { z } from 'zod';

import type { AdapterFactory, TicketingAdapter } from '../../core/adapter.js';
import { StubAdapter } from '../_stub.js';

export const credSchema = z.object({
  instance: z.string().min(1), // e.g. "dev12345" for dev12345.service-now.com
  username: z.string().min(1),
  password: z.string().min(1),
  table: z.string().optional().default('incident'),
});

class ServiceNowAdapter extends StubAdapter {
  readonly provider = 'servicenow';
}

const factory: AdapterFactory = {
  provider: 'servicenow',
  displayName: 'ServiceNow',
  credSchema,
  ready: false,
  authModel: 'Basic (user:password) — OAuth2 also supported',
  docsUrl: 'https://developer.servicenow.com/dev.do#!/reference/api/utah/rest/c_TableAPI',
  create(creds: unknown): TicketingAdapter {
    return new ServiceNowAdapter(creds);
  },
};

export default factory;
