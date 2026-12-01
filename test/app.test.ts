import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { HttpError } from "../src/lib/retry.js";
import { JobQueue } from "../src/lib/queue.js";
import { InMemoryEventStore } from "../src/store/eventStore.js";
import { sign } from "../src/webhooks/signature.js";
import { FakeCrm, sampleEvent, silentLogger } from "./helpers.js";

const SECRET = "test-secret-0123456789";
const ADMIN = "admin-token-0123456789";

let crm: FakeCrm;
let store: InMemoryEventStore;
let queue: JobQueue;
let app: ReturnType<typeof createApp>;

beforeEach(() => {
  crm = new FakeCrm();
  store = new InMemoryEventStore();
  queue = new JobQueue();
  app = createApp({
    crm,
    store,
    logger: silentLogger,
    queue,
    webhookSecret: SECRET,
    toleranceSeconds: 300,
    adminToken: ADMIN,
    retry: { maxAttempts: 3, sleep: async () => {} },
  });
});

function post(payload: unknown, { secret = SECRET, timestamp = Math.floor(Date.now() / 1000) } = {}) {
  const body = typeof payload === "string" ? payload : JSON.stringify(payload);
  const ts = String(timestamp);
  return request(app)
    .post("/webhooks/calls")
    .set("Content-Type", "application/json")
    .set("X-Webhook-Timestamp", ts)
    .set("X-Webhook-Signature", sign(secret, ts, body))
    .send(body);
}

describe("POST /webhooks/calls", () => {
  it("accepts a valid event and syncs a new contact and call", async () => {
    const res = await post(sampleEvent());
    expect(res.status).toBe(202);

    await queue.onIdle();
    expect(crm.contacts.size).toBe(1);
    expect(crm.calls).toHaveLength(1);
    expect(crm.calls[0]?.properties.hs_call_title).toBe("Inbound call (answered)");
    expect((await store.get("evt_123"))?.status).toBe("processed");
  });

  it("attaches the call to an existing contact instead of creating a duplicate", async () => {
    const existingId = await crm.createContact({ phone: "+14155550123" });

    await post(sampleEvent());
    await queue.onIdle();

    expect(crm.contacts.size).toBe(1);
    expect(crm.calls[0]?.contactId).toBe(existingId);
    expect(crm.updates[0]?.properties).toMatchObject({ email: "jamie.rivera@example.com" });
  });

  it("ignores duplicate deliveries of the same event", async () => {
    await post(sampleEvent());
    const second = await post(sampleEvent());
    await queue.onIdle();

    expect(second.status).toBe(200);
    expect(second.body.status).toBe("duplicate");
    expect(crm.calls).toHaveLength(1);
  });

  it("rejects requests signed with the wrong secret", async () => {
    const res = await post(sampleEvent(), { secret: "wrong-secret-0123456789" });
    expect(res.status).toBe(401);
    expect(await store.get("evt_123")).toBeUndefined();
  });

  it("rejects replayed requests with an old timestamp", async () => {
    const res = await post(sampleEvent(), { timestamp: Math.floor(Date.now() / 1000) - 3600 });
    expect(res.status).toBe(401);
  });

  it("returns 400 for a body that isn't JSON", async () => {
    const res = await post("not json");
    expect(res.status).toBe(400);
  });

  it("returns 422 with details for an invalid event", async () => {
    const bad = sampleEvent();
    const res = await post({ ...bad, call: { ...bad.call, from: "555-1234" } });
    expect(res.status).toBe(422);
    expect(res.body.issues[0].path).toBe("call.from");
  });

  it("retries transient CRM failures and still succeeds", async () => {
    crm.createCallFailures = [new HttpError("rate limited", 429), new HttpError("unavailable", 503)];

    await post(sampleEvent());
    await queue.onIdle();

    const record = await store.get("evt_123");
    expect(record?.status).toBe("processed");
    expect(record?.attempts).toBe(3);
    expect(crm.calls).toHaveLength(1);
  });

  it("marks the event as failed when the CRM rejects it for good", async () => {
    crm.createCallFailures = [new HttpError("invalid property", 400)];

    await post(sampleEvent());
    await queue.onIdle();

    const record = await store.get("evt_123");
    expect(record?.status).toBe("failed");
    expect(record?.attempts).toBe(1);
    expect(record?.lastError).toContain("invalid property");
  });
});

describe("admin endpoints", () => {
  it("require the admin token", async () => {
    const res = await request(app).get("/admin/events/failed");
    expect(res.status).toBe(401);
  });

  it("list failed events without exposing personal data", async () => {
    crm.createCallFailures = [new HttpError("invalid property", 400)];
    await post(sampleEvent());
    await queue.onIdle();

    const res = await request(app).get("/admin/events/failed").set("Authorization", `Bearer ${ADMIN}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].id).toBe("evt_123");
    expect(JSON.stringify(res.body)).not.toContain("+14155550123");
  });
});

describe("GET /health", () => {
  it("reports ok", async () => {
    const res = await request(app).get("/health");
    expect(res.body).toEqual({ status: "ok", queued: 0 });
  });
});
