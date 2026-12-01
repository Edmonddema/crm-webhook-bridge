import type { CrmClient } from "../crm/types.js";
import { maskPhone, type Logger } from "../lib/logger.js";
import { withRetry, type RetryOptions } from "../lib/retry.js";
import type { EventStore } from "../store/eventStore.js";
import type { CallCompletedEvent } from "../webhooks/schema.js";
import { callerPhone, toCallProperties, toContactProperties, toContactUpdate } from "./mapper.js";

export interface ProcessorDeps {
  crm: CrmClient;
  store: EventStore;
  logger: Logger;
  retry: Omit<RetryOptions, "onRetry">;
}

/** Finds or creates the contact, then logs the call against it, retrying transient failures. */
export async function processEvent(event: CallCompletedEvent, deps: ProcessorDeps): Promise<void> {
  const { crm, store, logger } = deps;
  const log = logger.child({ eventId: event.id });

  await store.update(event.id, { status: "processing" });

  try {
    const result = await withRetry(
      async (attempt) => {
        await store.update(event.id, { attempts: attempt });

        const phone = callerPhone(event);
        let contactId = await crm.findContactByPhone(phone);

        if (contactId) {
          const update = toContactUpdate(event);
          if (Object.keys(update).length > 0) await crm.updateContact(contactId, update);
          log.info({ contactId, caller: maskPhone(phone) }, "matched existing contact");
        } else {
          contactId = await crm.createContact(toContactProperties(event));
          log.info({ contactId, caller: maskPhone(phone) }, "created contact");
        }

        const callId = await crm.createCall(toCallProperties(event), contactId);
        return { contactId, callId };
      },
      {
        ...deps.retry,
        onRetry: ({ attempt, delayMs, error }) =>
          log.warn({ attempt, delayMs, err: errorMessage(error) }, "sync failed, retrying"),
      },
    );

    await store.update(event.id, { status: "processed", ...result, lastError: undefined });
    log.info(result, "event processed");
  } catch (error) {
    // Out of retries, or a non-retryable error: park it so someone can look at it.
    await store.update(event.id, { status: "failed", lastError: errorMessage(error) });
    log.error({ err: errorMessage(error) }, "event failed permanently");
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
