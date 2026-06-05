/**
 * Plain adapter — STUB
 *
 * Docs:    https://www.plain.com/docs/api-reference
 * Auth:    API key (Bearer)
 * Note:    Plain uses a GraphQL API at https://core-api.uk.plain.com/graphql/v1
 *
 * Operations to flesh out:
 *   query   threads(...)                       (list)
 *   query   thread(id:)                        (get)
 *   query   thread.timelineEntries             (comments)
 *   mutation replyToThread / createThreadEvent (reply)
 *   mutation changeThreadStatus                (update status)
 *   query   searchThreads(...)                 (search)
 *
 * Status mapping (Plain ThreadStatus -> canonical):
 *   TODO    -> open
 *   SNOOZED -> on_hold
 *   DONE    -> solved
 */
import { z } from 'zod';

import type { AdapterFactory, TicketingAdapter } from '../../core/adapter.js';
import { StubAdapter } from '../_stub.js';

export const credSchema = z.object({
  apiKey: z.string().min(1),
});

class PlainAdapter extends StubAdapter {
  readonly provider = 'plain';
}

const factory: AdapterFactory = {
  provider: 'plain',
  displayName: 'Plain',
  credSchema,
  ready: false,
  authModel: 'API key (Bearer, GraphQL)',
  docsUrl: 'https://www.plain.com/docs/api-reference',
  create(creds: unknown): TicketingAdapter {
    return new PlainAdapter(creds);
  },
};

export default factory;
