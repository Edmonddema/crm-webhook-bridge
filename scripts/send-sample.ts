/**
 * Sends a signed sample webhook to a running instance:
 *   WEBHOOK_SECRET=... npm run send-sample
 */
import { randomUUID } from "node:crypto";
import { sign } from "../src/webhooks/signature.js";

const secret = process.env.WEBHOOK_SECRET;
if (!secret) {
  console.error("Set WEBHOOK_SECRET to the same value the server uses.");
  process.exit(1);
}
const url = process.env.TARGET_URL ?? `http://localhost:${process.env.PORT ?? 3000}/webhooks/calls`;

const event = {
  id: `evt_${randomUUID()}`,
  type: "call.completed",
  occurred_at: new Date().toISOString(),
  call: {
    id: `call_${randomUUID()}`,
    direction: "inbound",
    from: "+14155550123",
    to: "+14155550199",
    duration_seconds: 184,
    status: "answered",
    source: "Google Ads",
    campaign: "Winter campaign",
  },
  caller: { name: "Jamie Rivera", email: "jamie.rivera@example.com" },
};

const body = JSON.stringify(event);
const timestamp = String(Math.floor(Date.now() / 1000));

const response = await fetch(url, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-Webhook-Timestamp": timestamp,
    "X-Webhook-Signature": sign(secret, timestamp, body),
  },
  body,
});

console.log(response.status, await response.text());
