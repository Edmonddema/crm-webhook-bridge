import { HttpError } from "../lib/retry.js";
import type { CrmClient, Properties } from "./types.js";

// HubSpot-defined association type for "call → contact".
const CALL_TO_CONTACT_ASSOCIATION_TYPE_ID = 194;

/** Minimal HubSpot CRM v3 client built on fetch, with no SDK dependency. */
export class HubSpotClient implements CrmClient {
  constructor(
    private readonly token: string,
    private readonly baseUrl = "https://api.hubapi.com",
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async findContactByPhone(phone: string): Promise<string | null> {
    const body = {
      filterGroups: [{ filters: [{ propertyName: "phone", operator: "EQ", value: phone }] }],
      properties: ["phone"],
      limit: 1,
    };
    const result = await this.request<{ results: Array<{ id: string }> }>(
      "POST",
      "/crm/v3/objects/contacts/search",
      body,
    );
    return result.results[0]?.id ?? null;
  }

  async createContact(properties: Properties): Promise<string> {
    const result = await this.request<{ id: string }>("POST", "/crm/v3/objects/contacts", { properties });
    return result.id;
  }

  async updateContact(contactId: string, properties: Properties): Promise<void> {
    await this.request("PATCH", `/crm/v3/objects/contacts/${encodeURIComponent(contactId)}`, { properties });
  }

  async createCall(properties: Properties, contactId: string): Promise<string> {
    const result = await this.request<{ id: string }>("POST", "/crm/v3/objects/calls", {
      properties,
      associations: [
        {
          to: { id: contactId },
          types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: CALL_TO_CONTACT_ASSOCIATION_TYPE_ID }],
        },
      ],
    });
    return result.id;
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    if (!response.ok) {
      const retryAfter = Number(response.headers.get("retry-after"));
      const retryAfterMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined;
      // Only the status and a short excerpt go into the error, never the request body.
      const detail = (await response.text()).slice(0, 300);
      throw new HttpError(`HubSpot ${method} ${path} failed with ${response.status}: ${detail}`, response.status, retryAfterMs);
    }

    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }
}
