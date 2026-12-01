/**
 * A tiny in-process job queue that runs jobs one at a time.
 *
 * It lets the webhook endpoint answer the provider immediately (202 Accepted)
 * while the slower CRM sync happens in the background. In a larger system this
 * would be a durable queue such as SQS, BullMQ or a Postgres-backed table.
 */
export class JobQueue {
  private tail: Promise<void> = Promise.resolve();
  private pending = 0;

  push(job: () => Promise<void>): void {
    this.pending++;
    this.tail = this.tail
      .then(job)
      .catch(() => {
        // Jobs handle and record their own failures; never let one break the chain.
      })
      .finally(() => {
        this.pending--;
      });
  }

  get size(): number {
    return this.pending;
  }

  /** Resolves once every job pushed so far has finished. Handy in tests and on shutdown. */
  onIdle(): Promise<void> {
    return this.tail;
  }
}
