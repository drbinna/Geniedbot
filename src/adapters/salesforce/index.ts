/**
 * Salesforce Service Cloud adapter — STUB
 *
 * Docs:    https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/
 * Auth:    OAuth2 (username/password flow or JWT bearer) -> access token
 *
 * Endpoints to flesh out (Case object):
 *   GET  /services/data/v60.0/query?q=SELECT...FROM Case   (list)
 *   GET  /services/data/v60.0/sobjects/Case/{id}           (get)
 *   GET  /services/data/v60.0/sobjects/Case/{id}/CaseComments  (comments)
 *   POST /services/data/v60.0/sobjects/CaseComment         (reply)
 *   PATCH /services/data/v60.0/sobjects/Case/{id}          (update Status)
 *   GET  /services/data/v60.0/search?q=FIND...             (search)
 *
 * Status mapping (Case.Status -> canonical):
 *   New / Working           -> open
 *   Waiting on Customer     -> pending
 *   Escalated               -> on_hold
 *   Closed / Resolved       -> closed/solved
 */
import { z } from 'zod';

import type { AdapterFactory, TicketingAdapter } from '../../core/adapter.js';
import { StubAdapter } from '../_stub.js';

export const credSchema = z.object({
  instanceUrl: z.string().url(),
  clientId: z.string().min(1),
  clientSecret: z.string().min(1),
  username: z.string().min(1),
  password: z.string().min(1),
  securityToken: z.string().optional(),
});

class SalesforceAdapter extends StubAdapter {
  readonly provider = 'salesforce';
}

const factory: AdapterFactory = {
  provider: 'salesforce',
  displayName: 'Salesforce Service Cloud',
  credSchema,
  ready: false,
  authModel: 'OAuth2 (username/password or JWT)',
  docsUrl: 'https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/',
  create(creds: unknown): TicketingAdapter {
    return new SalesforceAdapter(creds);
  },
};

export default factory;
