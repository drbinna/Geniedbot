# Genie

> Bring-your-own-helpdesk support copilot.

Genie is a TypeScript backend that abstracts ticketing systems behind one clean
interface, so a chat/AI front-end can drive **any** supported helpdesk without
caring whether the underlying provider is Zendesk, Intercom, Linear, Freshdesk,
or anything else.

This repo ships:

- A strict `TicketingAdapter` contract (TypeScript + zod).
- **4 working adapters**: Zendesk, Intercom, Linear, Freshdesk.
- **11 stub adapters** wired through the same registry, ready to flesh out.
- Per-tenant credential storage (SQLite + AES-256-GCM at rest).
- A Telegram onboarding state machine (pure functions) wired to a real Telegram webhook + sendMessage client.
- A small Express server for health, provider listing, and a dev "simulate
  message" endpoint.

---

## Quickstart

```bash
cd genie
npm install
cp .env.example .env
# generate a real encryption key:
node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))'
# paste that into .env as GENIE_ENCRYPTION_KEY

npm run build           # tsc strict mode
npm test                # vitest
npm run dev             # tsx watch — starts on PORT (default 8770)
```

Smoke-test the server:

```bash
curl http://localhost:8770/api/health
curl http://localhost:8770/api/providers
curl -X POST http://localhost:8770/api/dev/simulate-message \
  -H 'content-type: application/json' \
  -d '{"userId":"u1","text":"/connect"}'
```

---

## Adapter matrix

| Provider                | Status   | Auth model                          | Docs |
|-------------------------|----------|-------------------------------------|------|
| Zendesk                 | ✅ ready | API token (Basic email/token)       | <https://developer.zendesk.com/api-reference/ticketing/introduction/> |
| Intercom                | ✅ ready | Bearer access token                 | <https://developers.intercom.com/docs/references/rest-api/> |
| Linear                  | ✅ ready | Personal API key (no Bearer prefix) | <https://developers.linear.app/docs/graphql/working-with-the-graphql-api> |
| Freshdesk               | ✅ ready | API key (Basic apiKey:X)            | <https://developers.freshdesk.com/api/> |
| Help Scout              | 🚧 stub  | OAuth2 client credentials           | <https://developer.helpscout.com/mailbox-api/> |
| HubSpot Service Hub     | 🚧 stub  | Private app token (Bearer)          | <https://developers.hubspot.com/docs/api/conversations/tickets> |
| Salesforce Service Cloud| 🚧 stub  | OAuth2 (username/password or JWT)   | <https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/> |
| Front                   | 🚧 stub  | API token (Bearer)                  | <https://dev.frontapp.com/reference/introduction> |
| Plain                   | 🚧 stub  | API key (Bearer, GraphQL)           | <https://www.plain.com/docs/api-reference> |
| Pylon                   | 🚧 stub  | API key (Bearer)                    | <https://docs.usepylon.com/pylon-docs/developer/api> |
| Chatwoot                | 🚧 stub  | API access token (custom header)    | <https://www.chatwoot.com/developers/api/> |
| Jira Service Management | 🚧 stub  | API token (Basic email:token)       | <https://developer.atlassian.com/cloud/jira/service-desk/rest/> |
| ServiceNow              | 🚧 stub  | Basic (or OAuth2)                   | <https://developer.servicenow.com/dev.do#!/reference/api/utah/rest/c_TableAPI> |
| Gorgias                 | 🚧 stub  | API key (Basic email:apiKey)        | <https://developers.gorgias.com/reference/introduction> |
| Kayako                  | 🚧 stub  | Basic (email:password)              | <https://developer.kayako.com/api/v1/> |

> Total: **15 adapters** (4 working, 11 stubs). Every stub still registers a
> real `AdapterFactory` with a zod cred schema, so onboarding UI can show
> "coming soon" entries with the right field names.

---

## How to add an adapter

1. Create `src/adapters/<provider>/index.ts`.
2. Define a `credSchema` with zod for whatever auth fields you need.
3. Implement the `TicketingAdapter` interface (see `src/core/adapter.ts`).
   You must implement all 6 methods:
   - `connect`, `listTickets`, `getTicket`, `replyToTicket`, `updateStatus`, `searchTickets`
4. Map provider-native statuses to the canonical
   `'open' | 'pending' | 'on_hold' | 'solved' | 'closed'` enum.
5. Translate `401 → AuthError`, `404 → NotFoundError`, `429 → RateLimitError`
   (the `throwForStatus` helper in `src/core/errors.ts` does this for `fetch`
   responses).
6. Export a `default` `AdapterFactory` with `provider`, `displayName`,
   `credSchema`, `ready: true`, `authModel`, `docsUrl`, and a `create()`.
7. Register it in `src/core/registry.ts` (add the import + push it into the
   `factories` array).
8. Add a vitest file under `tests/<provider>.test.ts` that mocks `fetch` and
   asserts URL/header/body shape and response mapping.

The shared `adapter.contract.test.ts` will automatically pick up new adapters
from the registry and assert the interface shape.

---

## Architecture

```
                   ┌────────────────────────────┐
   Telegram ─────► │  src/telegram/bot.ts       │
   webhook         │  (skeleton — no live conn) │
                   └─────────────┬──────────────┘
                                 │
                                 ▼
                   ┌────────────────────────────┐
                   │  onboarding.ts             │   pure state machine:
                   │   idle → picking_provider  │   idle → picking → collecting
                   │   → collecting_creds       │   → testing → connected/failed
                   │   → testing → connected    │
                   └─────────────┬──────────────┘
                                 │
                                 ▼
   ┌────────────────────────────────────────────────────────────────┐
   │  src/core/registry.ts                                          │
   │   getAdapterFactory('zendesk' | 'intercom' | ... | 'kayako')   │
   └─────────────┬──────────────────────────────────────────────────┘
                 │
                 ▼                            ▲
   ┌──────────────────────────┐    ┌──────────┴──────────┐
   │  TicketingAdapter        │    │  src/tenants/store  │
   │   connect()              │    │  SQLite +           │
   │   listTickets()          │    │  AES-256-GCM        │
   │   getTicket()            │    │  credentials        │
   │   replyToTicket()        │    └─────────────────────┘
   │   updateStatus()         │
   │   searchTickets()        │
   └──────────────────────────┘
       │           │           │              │
       ▼           ▼           ▼              ▼
    Zendesk    Intercom    Linear         Freshdesk     (+11 stubs)
    REST       REST        GraphQL        REST
```

---

## Project layout

```
src/
├── core/         # interface, types, errors, registry, result helpers
├── adapters/     # 4 working + 11 stub adapters (one folder each)
├── tenants/      # SQLite-backed tenant store with at-rest encryption
└── telegram/     # onboarding state machine + bot skeleton
tests/            # vitest: contract + per-working-adapter
```

---

## Design decisions / defaults

- **No axios** — adapters use the global `fetch` (Node ≥18). The `fetch` impl
  is injectable into each adapter class for testing.
- **No globals** — every adapter is a class, instantiated per tenant.
- **Errors propagate** — adapters only translate the 4 well-known statuses
  (401/403/404/429); everything else bubbles as `AdapterError`.
- **Credentials encrypted at rest** with AES-256-GCM. Key comes from
  `GENIE_ENCRYPTION_KEY`. The placeholder in `.env.example` is *just enough*
  to boot for development — **regenerate** for any real use.
- **Telegram is live** via webhook + lightweight Bot API client
  (`src/telegram/client.ts`). No grammY — just `fetch`. Verifies the
  `X-Telegram-Bot-Api-Secret-Token` header. ACKs Telegram immediately and
  processes the message asynchronously so updates don't time out.
- **better-sqlite3** for persistence (matches the sibling `nimbus-support`
  project's pattern). DB file is created lazily under `./data/`.
- **vitest** runs entirely in-process with mocked `fetch`. No network is
  required for any test in this repo.

---

## Going live with Telegram

1. Create a bot with [@BotFather](https://t.me/BotFather), copy the token.
2. Generate secrets:
   ```bash
   openssl rand -hex 32  # GENIE_ENCRYPTION_KEY
   openssl rand -hex 32  # TELEGRAM_WEBHOOK_SECRET
   ```
3. Expose Genie publicly. For dev:
   ```bash
   cloudflared tunnel --url http://localhost:8770
   ```
   Copy the printed `https://*.trycloudflare.com` URL.
4. Fill `.env`:
   ```
   TELEGRAM_BOT_TOKEN=...
   TELEGRAM_WEBHOOK_SECRET=...
   GENIE_PUBLIC_URL=https://your-tunnel.trycloudflare.com
   ```
5. Start Genie and register the webhook:
   ```bash
   npm run dev
   # in another shell:
   npm run telegram:set-webhook
   ```
6. DM your bot `/start`.

To unregister: `npm run telegram:delete-webhook`.

## TODOs

- Flesh out the 11 stubs. Each stub file lists the exact endpoints and
  status mapping plan in its top-of-file comment.
- Add an OAuth2 helper for adapters that need it (Help Scout, Salesforce,
  HubSpot, ServiceNow).
- Add a richer search DSL — today `searchTickets` takes a free-text string.
