import { randomUUID } from "node:crypto";
import type { Logger } from "../lib/logger.js";
import type { CrmClient, Properties } from "./types.js";

/**
 * Used when no HUBSPOT_TOKEN is set. It keeps contacts in memory and logs what
 * it would have sent, so anyone can run the project without a HubSpot account.
 */
export class DryRunClient implements CrmClient {
  private readonly contactsByPhone = new Map<string, string>();

  constructor(private readonly logger: Logger) {}

  async findContactByPhone(phone: string): Promise<string | null> {
    return this.contactsByPhone.get(phone) ?? null;
  }

  async createContact(properties: Properties): Promise<string> {
    const id = `dry-contact-${randomUUID()}`;
    if (properties.phone) this.contactsByPhone.set(properties.phone, id);
    this.logger.info({ contactId: id, fields: Object.keys(properties) }, "[dry-run] would create contact");
    return id;
  }

  async updateContact(contactId: string, properties: Properties): Promise<void> {
    this.logger.info({ contactId, fields: Object.keys(properties) }, "[dry-run] would update contact");
  }

  async createCall(properties: Properties, contactId: string): Promise<string> {
    const id = `dry-call-${randomUUID()}`;
    this.logger.info({ callId: id, contactId, title: properties.hs_call_title }, "[dry-run] would create call");
    return id;
  }
}
