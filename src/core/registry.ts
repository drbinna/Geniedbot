import type { AdapterFactory } from './adapter.js';

import zendeskFactory from '../adapters/zendesk/index.js';
import intercomFactory from '../adapters/intercom/index.js';
import linearFactory from '../adapters/linear/index.js';
import freshdeskFactory from '../adapters/freshdesk/index.js';
import helpscoutFactory from '../adapters/helpscout/index.js';
import hubspotFactory from '../adapters/hubspot/index.js';
import salesforceFactory from '../adapters/salesforce/index.js';
import frontFactory from '../adapters/front/index.js';
import plainFactory from '../adapters/plain/index.js';
import pylonFactory from '../adapters/pylon/index.js';
import chatwootFactory from '../adapters/chatwoot/index.js';
import jiraSmFactory from '../adapters/jira-sm/index.js';
import servicenowFactory from '../adapters/servicenow/index.js';
import gorgiasFactory from '../adapters/gorgias/index.js';
import kayakoFactory from '../adapters/kayako/index.js';

const factories: AdapterFactory[] = [
  zendeskFactory,
  intercomFactory,
  linearFactory,
  freshdeskFactory,
  helpscoutFactory,
  hubspotFactory,
  salesforceFactory,
  frontFactory,
  plainFactory,
  pylonFactory,
  chatwootFactory,
  jiraSmFactory,
  servicenowFactory,
  gorgiasFactory,
  kayakoFactory,
];

const byProvider = new Map<string, AdapterFactory>(
  factories.map((f) => [f.provider, f]),
);

export function getAdapterFactory(provider: string): AdapterFactory {
  const f = byProvider.get(provider);
  if (!f) throw new Error(`unknown provider: ${provider}`);
  return f;
}

export function listAdapterFactories(): AdapterFactory[] {
  return [...factories];
}

export function listProviders(): string[] {
  return factories.map((f) => f.provider);
}
