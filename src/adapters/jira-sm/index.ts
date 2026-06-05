/**
 * Jira Service Management adapter — STUB
 *
 * Docs:    https://developer.atlassian.com/cloud/jira/service-desk/rest/
 * Auth:    Basic — base64("<email>:<apiToken>")
 * Base:    https://${site}.atlassian.net
 *
 * Endpoints to flesh out:
 *   GET  /rest/servicedeskapi/request                   (list)
 *   GET  /rest/servicedeskapi/request/{key}             (get)
 *   GET  /rest/servicedeskapi/request/{key}/comment     (comments)
 *   POST /rest/servicedeskapi/request/{key}/comment     (reply)
 *   POST /rest/api/3/issue/{key}/transitions            (update status — transitions)
 *   GET  /rest/api/3/search?jql=...                     (search via JQL)
 *
 * Status mapping (JSM workflow -> canonical):
 *   "Open" / "To Do"            -> open
 *   "Waiting for customer"      -> pending
 *   "In Progress" / "Escalated" -> on_hold
 *   "Resolved"                  -> solved
 *   "Closed" / "Done"           -> closed
 */
import { z } from 'zod';

import type { AdapterFactory, TicketingAdapter } from '../../core/adapter.js';
import { StubAdapter } from '../_stub.js';

export const credSchema = z.object({
  site: z.string().min(1), // e.g. "acme" for acme.atlassian.net
  email: z.string().email(),
  apiToken: z.string().min(1),
  serviceDeskId: z.string().optional(),
});

class JiraSMAdapter extends StubAdapter {
  readonly provider = 'jira-sm';
}

const factory: AdapterFactory = {
  provider: 'jira-sm',
  displayName: 'Jira Service Management',
  credSchema,
  ready: false,
  authModel: 'API token (Basic email:token)',
  docsUrl: 'https://developer.atlassian.com/cloud/jira/service-desk/rest/',
  create(creds: unknown): TicketingAdapter {
    return new JiraSMAdapter(creds);
  },
};

export default factory;
