import { createHmac, timingSafeEqual } from "node:crypto";

export type SignatureResult = { valid: true } | { valid: false; reason: string };

/**
 * The provider signs `${timestamp}.${rawBody}` with HMAC-SHA256 and sends:
 *   X-Webhook-Timestamp: <unix seconds>
 *   X-Webhook-Signature: sha256=<hex digest>
 *
 * Signing the timestamp together with the body means an attacker can't replay
 * an old request with a fresh timestamp.
 */
export function sign(secret: string, timestamp: string, rawBody: string | Buffer): string {
  const digest = createHmac("sha256", secret).update(`${timestamp}.`).update(rawBody).digest("hex");
  return `sha256=${digest}`;
}

export function verifySignature(params: {
  secret: string;
  rawBody: Buffer;
  timestampHeader: string | undefined;
  signatureHeader: string | undefined;
  toleranceSeconds: number;
  nowSeconds?: number;
}): SignatureResult {
  const { secret, rawBody, timestampHeader, signatureHeader, toleranceSeconds } = params;
  const now = params.nowSeconds ?? Math.floor(Date.now() / 1000);

  if (!timestampHeader || !signatureHeader) {
    return { valid: false, reason: "missing signature headers" };
  }

  const timestamp = Number(timestampHeader);
  if (!Number.isInteger(timestamp)) {
    return { valid: false, reason: "malformed timestamp" };
  }
  if (Math.abs(now - timestamp) > toleranceSeconds) {
    return { valid: false, reason: "timestamp outside tolerance" };
  }

  const expected = Buffer.from(sign(secret, timestampHeader, rawBody));
  const received = Buffer.from(signatureHeader);

  // timingSafeEqual throws on length mismatch, and comparing in constant time
  // avoids leaking how many characters of a forged signature were correct.
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
    return { valid: false, reason: "signature mismatch" };
  }

  return { valid: true };
}
