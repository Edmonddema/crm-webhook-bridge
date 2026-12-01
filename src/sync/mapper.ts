import type { Properties } from "../crm/types.js";
import type { CallCompletedEvent } from "../webhooks/schema.js";

const CALL_STATUS: Record<CallCompletedEvent["call"]["status"], string> = {
  answered: "COMPLETED",
  missed: "NO_ANSWER",
  voicemail: "NO_ANSWER",
};

/** The external caller's number: who called us, or who we called. */
export function callerPhone(event: CallCompletedEvent): string {
  return event.call.direction === "inbound" ? event.call.from : event.call.to;
}

export function splitName(fullName: string | undefined): { firstname?: string; lastname?: string } {
  const parts = fullName?.trim().split(/\s+/).filter(Boolean) ?? [];
  if (parts.length === 0) return {};
  if (parts.length === 1) return { firstname: parts[0] };
  return { firstname: parts.slice(0, -1).join(" "), lastname: parts[parts.length - 1] };
}

/** Properties for a new contact. Only fields we actually know are included. */
export function toContactProperties(event: CallCompletedEvent): Properties {
  const properties: Properties = { phone: callerPhone(event) };
  if (event.caller?.email) properties.email = event.caller.email;
  const { firstname, lastname } = splitName(event.caller?.name);
  if (firstname) properties.firstname = firstname;
  if (lastname) properties.lastname = lastname;
  return properties;
}

/**
 * Properties to add to an existing contact. Phone is left out (it's how we found
 * them), so we never overwrite data the CRM already has with nothing.
 */
export function toContactUpdate(event: CallCompletedEvent): Properties {
  const { phone: _phone, ...rest } = toContactProperties(event);
  return rest;
}

export function toCallProperties(event: CallCompletedEvent): Properties {
  const { call } = event;
  const direction = call.direction === "inbound" ? "Inbound" : "Outbound";
  const bodyLines = [
    call.source && `Source: ${call.source}`,
    call.campaign && `Campaign: ${call.campaign}`,
    `Provider call ID: ${call.id}`,
  ].filter(Boolean);

  const properties: Properties = {
    hs_timestamp: new Date(event.occurred_at).toISOString(),
    hs_call_title: `${direction} call (${call.status})`,
    hs_call_body: bodyLines.join("\n"),
    hs_call_direction: call.direction === "inbound" ? "INBOUND" : "OUTBOUND",
    hs_call_status: CALL_STATUS[call.status],
    hs_call_duration: String(call.duration_seconds * 1000), // HubSpot expects milliseconds
    hs_call_from_number: call.from,
    hs_call_to_number: call.to,
  };
  if (call.recording_url) properties.hs_call_recording_url = call.recording_url;
  return properties;
}
