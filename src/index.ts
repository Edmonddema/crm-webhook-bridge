import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { DryRunClient } from "./crm/dryRunClient.js";
import { HubSpotClient } from "./crm/hubspotClient.js";
import type { CrmClient } from "./crm/types.js";
import { createLogger } from "./lib/logger.js";
import { JobQueue } from "./lib/queue.js";
import { InMemoryEventStore } from "./store/eventStore.js";

const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL);

const crm: CrmClient = config.HUBSPOT_TOKEN
  ? new HubSpotClient(config.HUBSPOT_TOKEN, config.HUBSPOT_BASE_URL)
  : new DryRunClient(logger);

const queue = new JobQueue();

const app = createApp({
  crm,
  store: new InMemoryEventStore(),
  logger,
  queue,
  webhookSecret: config.WEBHOOK_SECRET,
  toleranceSeconds: config.WEBHOOK_TOLERANCE_SECONDS,
  adminToken: config.ADMIN_TOKEN,
  retry: { maxAttempts: config.MAX_ATTEMPTS },
});

const server = app.listen(config.PORT, () => {
  logger.info(
    { port: config.PORT, mode: config.HUBSPOT_TOKEN ? "hubspot" : "dry-run" },
    "crm-webhook-bridge listening",
  );
});

// Finish in-flight syncs before exiting, so a deploy doesn't drop work.
const shutdown = (signal: string) => {
  logger.info({ signal, queued: queue.size }, "shutting down");
  server.close(() => {
    queue.onIdle().then(() => process.exit(0));
  });
};
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
