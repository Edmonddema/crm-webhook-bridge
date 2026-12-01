import { describe, expect, it } from "vitest";
import { sign, verifySignature } from "../src/webhooks/signature.js";

const secret = "test-secret-0123456789";
const body = Buffer.from('{"hello":"world"}');
const now = 1_800_000_000;
const ts = String(now);

function verify(overrides: Partial<Parameters<typeof verifySignature>[0]> = {}) {
  return verifySignature({
    secret,
    rawBody: body,
    timestampHeader: ts,
    signatureHeader: sign(secret, ts, body),
    toleranceSeconds: 300,
    nowSeconds: now,
    ...overrides,
  });
}

describe("verifySignature", () => {
  it("accepts a correctly signed request", () => {
    expect(verify()).toEqual({ valid: true });
  });

  it("rejects missing headers", () => {
    expect(verify({ signatureHeader: undefined })).toMatchObject({ valid: false, reason: "missing signature headers" });
  });

  it("rejects a tampered body", () => {
    expect(verify({ rawBody: Buffer.from('{"hello":"mars"}') })).toMatchObject({ reason: "signature mismatch" });
  });

  it("rejects a signature made with a different secret", () => {
    expect(verify({ signatureHeader: sign("another-secret-0123456", ts, body) })).toMatchObject({
      reason: "signature mismatch",
    });
  });

  it("rejects old requests to prevent replays", () => {
    expect(verify({ nowSeconds: now + 301 })).toMatchObject({ reason: "timestamp outside tolerance" });
  });

  it("rejects a signature of the wrong length without throwing", () => {
    expect(verify({ signatureHeader: "sha256=abc" })).toMatchObject({ reason: "signature mismatch" });
  });

  it("rejects a malformed timestamp", () => {
    expect(verify({ timestampHeader: "yesterday" })).toMatchObject({ reason: "malformed timestamp" });
  });
});
