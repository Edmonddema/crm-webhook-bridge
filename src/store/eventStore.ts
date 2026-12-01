import type { CallCompletedEvent } from "../webhooks/schema.js";

export type EventStatus = "received" | "processing" | "processed" | "failed";

export interface EventRecord {
  id: string;
  status: EventStatus;
  attempts: number;
  receivedAt: string;
  updatedAt: string;
  lastError?: string;
  contactId?: string;
  callId?: string;
  event: CallCompletedEvent;
}

/**
 * Remembers which events we've seen, so a provider retrying the same webhook
 * (which they all do) doesn't create duplicate records in the CRM.
 *
 * The interface keeps storage swappable: the in-memory version below is fine
 * for a demo, and a Postgres version would use a unique constraint on `id`.
 */
export interface EventStore {
  /** Returns false if the event was already recorded (i.e. it's a duplicate). */
  insertIfNew(event: CallCompletedEvent): Promise<boolean>;
  update(id: string, patch: Partial<Omit<EventRecord, "id" | "event" | "receivedAt">>): Promise<void>;
  get(id: string): Promise<EventRecord | undefined>;
  listByStatus(status: EventStatus): Promise<EventRecord[]>;
}

export class InMemoryEventStore implements EventStore {
  private readonly records = new Map<string, EventRecord>();

  async insertIfNew(event: CallCompletedEvent): Promise<boolean> {
    if (this.records.has(event.id)) return false;
    const now = new Date().toISOString();
    this.records.set(event.id, { id: event.id, status: "received", attempts: 0, receivedAt: now, updatedAt: now, event });
    return true;
  }

  async update(id: string, patch: Partial<Omit<EventRecord, "id" | "event" | "receivedAt">>): Promise<void> {
    const record = this.records.get(id);
    if (!record) throw new Error(`Unknown event ${id}`);
    this.records.set(id, { ...record, ...patch, updatedAt: new Date().toISOString() });
  }

  async get(id: string): Promise<EventRecord | undefined> {
    return this.records.get(id);
  }

  async listByStatus(status: EventStatus): Promise<EventRecord[]> {
    return [...this.records.values()].filter((r) => r.status === status);
  }
}
