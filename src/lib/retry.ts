export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Delay the server asked for (e.g. from a Retry-After header), in ms. */
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/** Rate limits, server errors and network failures are worth retrying. Bad requests are not. */
export function isRetryable(error: unknown): boolean {
  if (error instanceof HttpError) {
    return error.status === 429 || error.status >= 500;
  }
  // fetch throws a TypeError for network-level failures (DNS, connection reset, ...).
  return error instanceof TypeError;
}

export interface RetryOptions {
  maxAttempts: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** Injected so tests don't have to wait for real time to pass. */
  sleep?: (ms: number) => Promise<void>;
  onRetry?: (info: { attempt: number; delayMs: number; error: unknown }) => void;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Exponential backoff with full jitter: 0..base*2^attempt, capped at maxDelayMs. */
export function backoffDelay(attempt: number, baseDelayMs: number, maxDelayMs: number, random = Math.random): number {
  const ceiling = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
  return Math.round(random() * ceiling);
}

export async function withRetry<T>(fn: (attempt: number) => Promise<T>, options: RetryOptions): Promise<T> {
  const { maxAttempts, baseDelayMs = 500, maxDelayMs = 30_000, sleep = defaultSleep, onRetry } = options;

  for (let attempt = 1; ; attempt++) {
    try {
      return await fn(attempt);
    } catch (error) {
      if (attempt >= maxAttempts || !isRetryable(error)) throw error;

      const requested = error instanceof HttpError ? error.retryAfterMs : undefined;
      const delayMs = requested ?? backoffDelay(attempt, baseDelayMs, maxDelayMs);
      onRetry?.({ attempt, delayMs, error });
      await sleep(delayMs);
    }
  }
}
