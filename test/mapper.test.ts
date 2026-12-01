import { describe, expect, it } from "vitest";
import { callerPhone, splitName, toCallProperties, toContactProperties, toContactUpdate } from "../src/sync/mapper.js";
import { sampleEvent } from "./helpers.js";

describe("mapper", () => {
  it("uses the 'from' number for inbound calls and 'to' for outbound", () => {
    const inbound = sampleEvent();
    const outbound = sampleEvent({ call: { ...inbound.call, direction: "outbound" } });
    expect(callerPhone(inbound)).toBe("+14155550123");
    expect(callerPhone(outbound)).toBe("+14155550199");
  });

  it("splits names, keeping multi-part first names together", () => {
    expect(splitName("Jamie Rivera")).toEqual({ firstname: "Jamie", lastname: "Rivera" });
    expect(splitName("Mary Ann Smith")).toEqual({ firstname: "Mary Ann", lastname: "Smith" });
    expect(splitName("Cher")).toEqual({ firstname: "Cher" });
    expect(splitName("   ")).toEqual({});
    expect(splitName(undefined)).toEqual({});
  });

  it("builds contact properties from only the fields we know", () => {
    expect(toContactProperties(sampleEvent())).toEqual({
      phone: "+14155550123",
      email: "jamie.rivera@example.com",
      firstname: "Jamie",
      lastname: "Rivera",
    });
    expect(toContactProperties(sampleEvent({ caller: undefined }))).toEqual({ phone: "+14155550123" });
  });

  it("never sends the phone number when updating an existing contact", () => {
    expect(toContactUpdate(sampleEvent())).not.toHaveProperty("phone");
    expect(toContactUpdate(sampleEvent({ caller: undefined }))).toEqual({});
  });

  it("maps call details to HubSpot call properties", () => {
    const properties = toCallProperties(sampleEvent());
    expect(properties).toMatchObject({
      hs_timestamp: "2026-12-01T15:30:00.000Z",
      hs_call_title: "Inbound call (answered)",
      hs_call_direction: "INBOUND",
      hs_call_status: "COMPLETED",
      hs_call_duration: "184000",
      hs_call_from_number: "+14155550123",
      hs_call_to_number: "+14155550199",
    });
    expect(properties.hs_call_body).toContain("Source: Google Ads");
    expect(properties).not.toHaveProperty("hs_call_recording_url");
  });

  it("treats missed calls and voicemails as not answered", () => {
    const base = sampleEvent();
    for (const status of ["missed", "voicemail"] as const) {
      const event = sampleEvent({ call: { ...base.call, status } });
      expect(toCallProperties(event).hs_call_status).toBe("NO_ANSWER");
    }
  });
});
