export type Properties = Record<string, string>;

/**
 * The few CRM operations the sync needs. Keeping this small makes it easy to
 * test the sync logic with a fake, and to add another CRM later.
 */
export interface CrmClient {
  findContactByPhone(phone: string): Promise<string | null>;
  createContact(properties: Properties): Promise<string>;
  updateContact(contactId: string, properties: Properties): Promise<void>;
  createCall(properties: Properties, contactId: string): Promise<string>;
}
