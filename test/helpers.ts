import type { CrmClient, Properties } from "../src/crm/types.js";
import { createLogger } from "../src/lib/logger.js";
import type { CallCompletedEvent } from "../src/webhooks/schema.js";

export const silentLogger = createLogger("silent");

export function sampleEvent(overrides: Partial<CallCompletedEvent> = {}): CallCompletedEvent {
  return {
    id: "evt_123",
    type: "call.completed",
    occurred_at: "2026-12-01T15:30:00Z",
    call: {
      id: "call_abc",
      direction: "inbound",
      from: "+14155550123",
      to: "+14155550199",
      duration_seconds: 184,
      status: "answered",
      source: "Google Ads",
      campaign: "Winter campaign",
    },
    caller: { name: "Jamie Rivera", email: "jamie.rivera@example.com" },
    ...overrides,
  };
}

/** An in-memory CRM that records every call, with optional scripted failures. */
export class FakeCrm implements CrmClient {
  contacts = new Map<string, Properties>();
  calls: Array<{ id: string; properties: Properties; contactId: string }> = [];
  updates: Array<{ contactId: string; properties: Properties }> = [];
  /** Errors to throw from createCall, one per call, before succeeding. */
  createCallFailures: unknown[] = [];
  private nextId = 1;

  async findContactByPhone(phone: string): Promise<string | null> {
    for (const [id, props] of this.contacts) if (props.phone === phone) return id;
    return null;
  }

  async createContact(properties: Properties): Promise<string> {
    const id = `contact_${this.nextId++}`;
    this.contacts.set(id, properties);
    return id;
  }

  async updateContact(contactId: string, properties: Properties): Promise<void> {
    this.updates.push({ contactId, properties });
    this.contacts.set(contactId, { ...this.contacts.get(contactId), ...properties });
  }

  async createCall(properties: Properties, contactId: string): Promise<string> {
    const failure = this.createCallFailures.shift();
    if (failure) throw failure;
    const id = `call_${this.nextId++}`;
    this.calls.push({ id, properties, contactId });
    return id;
  }
}
