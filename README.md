# crm-webhook-bridge

A small, production-minded service that receives **call-tracking webhooks**, verifies and validates them, and syncs the caller and the call into **HubSpot**, without duplicates and with retries when the CRM is having a bad day.

It's the kind of glue code most marketing and sales teams depend on: a call comes in from an ad campaign, and the sales team expects to see it on the right contact in their CRM a few seconds later. Getting that right means handling signatures, retries, rate limits, duplicate deliveries and personal data properly.

> Built as a portfolio project, based on integration patterns I've used in production work for US healthcare and marketing clients. No client code or data is included.

![CI](https://github.com/edmonddema/crm-webhook-bridge/actions/workflows/ci.yml/badge.svg)

## How it works

```mermaid
sequenceDiagram
    participant P as Call-tracking provider
    participant B as crm-webhook-bridge
    participant Q as Job queue
    participant H as HubSpot

    P->>B: POST /webhooks/calls (signed)
    B->>B: Verify HMAC signature + timestamp
    B->>B: Validate payload (zod)
    B->>B: Check event ID (idempotency)
    B-->>P: 202 Accepted
    B->>Q: Enqueue sync
    Q->>H: Find contact by phone
    alt contact exists
        Q->>H: Update missing details
    else new caller
        Q->>H: Create contact
    end
    Q->>H: Log call on contact
    Note over Q,H: 429 / 5xx → retry with backoff<br/>4xx → mark as failed for review
```

## Features

- **Signature verification.** HMAC-SHA256 over the timestamp and raw body, compared in constant time, with a 5-minute replay window.
- **Strict validation.** Payloads are checked with [zod](https://zod.dev). Bad events get a `422` with the exact field that's wrong.
- **Idempotency.** Providers redeliver webhooks. A repeated event ID is acknowledged but never processed twice.
- **Fast acknowledgement.** The provider gets `202` immediately and the CRM sync runs in the background, so slow CRM calls never cause provider timeouts.
- **Smart retries.** Exponential backoff with jitter for rate limits (`429`), server errors and network failures, and the server's `Retry-After` is respected. Client errors (`4xx`) fail fast, since retrying won't fix them.
- **Failed-event tracking.** Events that can't be synced are kept with their last error and exposed on an authenticated admin endpoint.
- **Privacy by default.** Phone numbers and emails are redacted or masked in logs, and admin endpoints never return the raw payload.
- **Dry-run mode.** No HubSpot token? It logs what it *would* do, so anyone can run it in a minute.
- **Graceful shutdown.** In-flight syncs finish before the process exits.

## Quick start

Requires Node.js 22+.

```bash
git clone https://github.com/edmonddema/crm-webhook-bridge.git
cd crm-webhook-bridge
npm install
cp .env.example .env    # set WEBHOOK_SECRET; leave HUBSPOT_TOKEN empty for dry-run

# Terminal 1: start the service
export $(grep -v '^#' .env | xargs) && npm run dev

# Terminal 2: send a signed sample webhook
export $(grep -v '^#' .env | xargs) && npm run send-sample
# → 202 {"status":"accepted","id":"evt_..."}
```

To sync into a real HubSpot account, create a [private app](https://developers.hubspot.com/docs/api/private-apps) with the `crm.objects.contacts.read` and `crm.objects.contacts.write` scopes and put its token in `HUBSPOT_TOKEN`. A free HubSpot developer test account works well for this.

Or run it with Docker:

```bash
docker build -t crm-webhook-bridge .
docker run -p 3000:3000 -e WEBHOOK_SECRET=change-me-to-a-long-random-string crm-webhook-bridge
```

## API

| Method | Path | Description |
|---|---|---|
| `POST` | `/webhooks/calls` | Receives a signed `call.completed` event |
| `GET` | `/health` | Liveness check and current queue size |
| `GET` | `/admin/events/failed` | Events that couldn't be synced (requires `ADMIN_TOKEN`) |
| `GET` | `/admin/events/:id` | Status, attempts and IDs for one event (requires `ADMIN_TOKEN`) |

### Webhook format

Headers:

```
X-Webhook-Timestamp: 1796134749
X-Webhook-Signature: sha256=<hex HMAC-SHA256 of "<timestamp>.<raw body>">
```

Body:

```json
{
  "id": "evt_8f2c...",
  "type": "call.completed",
  "occurred_at": "2026-12-01T15:30:00Z",
  "call": {
    "id": "call_abc",
    "direction": "inbound",
    "from": "+14155550123",
    "to": "+14155550199",
    "duration_seconds": 184,
    "status": "answered",
    "recording_url": "https://example.com/rec/abc.mp3",
    "source": "Google Ads",
    "campaign": "Winter campaign"
  },
  "caller": { "name": "Jamie Rivera", "email": "jamie.rivera@example.com" }
}
```

## Project structure

```
src/
  app.ts                 HTTP routes: webhook intake, health, admin
  index.ts               Wiring, startup and graceful shutdown
  config.ts              Environment validation (fails fast on bad config)
  webhooks/
    signature.ts         HMAC signing and verification
    schema.ts            Event schema (zod)
  sync/
    mapper.ts            Event → HubSpot contact and call properties
    processor.ts         Find-or-create contact, log call, retry, record outcome
  crm/
    types.ts             The small CRM interface the sync depends on
    hubspotClient.ts     HubSpot CRM v3 client (plain fetch, no SDK)
    dryRunClient.ts      Logs instead of calling HubSpot
  store/eventStore.ts    Idempotency and event status (in-memory)
  lib/                   Retry/backoff, job queue, logger
test/                    Unit and HTTP tests (Vitest + Supertest)
```

## Testing

```bash
npm test          # 32 tests: signatures, mapping, retries, HTTP flow, admin auth
npm run typecheck
```

CI runs type-checking, tests and the build on Node 22 and 24 for every push.

## Design decisions and trade-offs

- **The CRM sits behind a four-method interface.** The sync logic doesn't know it's talking to HubSpot, which keeps it easy to test with a fake and easy to point at another CRM.
- **No HubSpot SDK.** Four endpoints don't justify a large dependency, and plain `fetch` makes error handling (status codes, `Retry-After`) explicit.
- **Existing contacts are only filled in, never overwritten with blanks.** The phone number is how a contact is matched, so it's never sent on update.
- **In-memory store and queue.** These are fine for a demo but don't survive a restart. In production I'd move both to Postgres (a unique constraint on the event ID for idempotency, a jobs table or SQS for the queue), and the interfaces are already shaped for that.
- **Phone matching is exact.** HubSpot stores phone numbers in whatever format they were entered, so a real deployment would normalise existing contacts or match on a dedicated E.164 property.
- **Known gap:** if the process crashes *after* HubSpot creates the call but *before* the event is marked processed, a retry could log the call twice. Storing the provider call ID in a custom HubSpot property and checking it first would close that gap.

## License

MIT
