import { describe, expect, it, vi } from "vitest";
import { backoffDelay, HttpError, isRetryable, withRetry } from "../src/lib/retry.js";

const noSleep = async () => {};

describe("isRetryable", () => {
  it("retries rate limits, server errors and network failures", () => {
    expect(isRetryable(new HttpError("rate limited", 429))).toBe(true);
    expect(isRetryable(new HttpError("bad gateway", 502))).toBe(true);
    expect(isRetryable(new TypeError("fetch failed"))).toBe(true);
  });

  it("does not retry client errors", () => {
    expect(isRetryable(new HttpError("bad request", 400))).toBe(false);
    expect(isRetryable(new HttpError("unauthorized", 401))).toBe(false);
    expect(isRetryable(new Error("bug"))).toBe(false);
  });
});

describe("backoffDelay", () => {
  it("grows exponentially and respects the cap", () => {
    const max = () => 1; // always pick the top of the jitter range
    expect(backoffDelay(1, 500, 30_000, max)).toBe(500);
    expect(backoffDelay(2, 500, 30_000, max)).toBe(1000);
    expect(backoffDelay(3, 500, 30_000, max)).toBe(2000);
    expect(backoffDelay(10, 500, 30_000, max)).toBe(30_000);
  });
});

describe("withRetry", () => {
  it("returns as soon as an attempt succeeds", async () => {
    const fn = vi.fn().mockRejectedValueOnce(new HttpError("busy", 503)).mockResolvedValueOnce("done");
    await expect(withRetry(fn, { maxAttempts: 3, sleep: noSleep })).resolves.toBe("done");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("gives up after maxAttempts", async () => {
    const fn = vi.fn().mockRejectedValue(new HttpError("busy", 503));
    await expect(withRetry(fn, { maxAttempts: 3, sleep: noSleep })).rejects.toThrow("busy");
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("does not retry errors that will never succeed", async () => {
    const fn = vi.fn().mockRejectedValue(new HttpError("bad request", 400));
    await expect(withRetry(fn, { maxAttempts: 5, sleep: noSleep })).rejects.toThrow("bad request");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("waits as long as the server asks when it sends Retry-After", async () => {
    const sleep = vi.fn(noSleep);
    const fn = vi.fn().mockRejectedValueOnce(new HttpError("slow down", 429, 7000)).mockResolvedValueOnce("ok");
    await withRetry(fn, { maxAttempts: 3, sleep });
    expect(sleep).toHaveBeenCalledWith(7000);
  });
});
