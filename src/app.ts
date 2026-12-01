import { timingSafeEqual } from "node:crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import type { CrmClient } from "./crm/types.js";
import type { Logger } from "./lib/logger.js";
import { JobQueue } from "./lib/queue.js";
import type { RetryOptions } from "./lib/retry.js";
import type { EventStore } from "./store/eventStore.js";
import { processEvent } from "./sync/processor.js";
import { CallCompletedEventSchema } from "./webhooks/schema.js";
import { verifySignature } from "./webhooks/signature.js";

export interface AppDeps {
  crm: CrmClient;
  store: EventStore;
  logger: Logger;
  queue: JobQueue;
  webhookSecret: string;
  toleranceSeconds: number;
  adminToken?: string;
  retry: Omit<RetryOptions, "onRetry">;
}

export function createApp(deps: AppDeps) {
  const { store, logger, queue } = deps;
  const app = express();
  app.disable("x-powered-by");

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", queued: queue.size });
  });

  // The raw body is needed to verify the signature, so JSON is parsed by hand afterwards.
  app.post("/webhooks/calls", express.raw({ type: "application/json", limit: "100kb" }), async (req, res) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);

    const signature = verifySignature({
      secret: deps.webhookSecret,
      rawBody,
      timestampHeader: req.get("x-webhook-timestamp"),
      signatureHeader: req.get("x-webhook-signature"),
      toleranceSeconds: deps.toleranceSeconds,
    });
    if (!signature.valid) {
      logger.warn({ reason: signature.reason }, "rejected webhook: bad signature");
      res.status(401).json({ error: "invalid signature" });
      return;
    }

    let json: unknown;
    try {
      json = JSON.parse(rawBody.toString("utf8"));
    } catch {
      res.status(400).json({ error: "body is not valid JSON" });
      return;
    }

    const parsed = CallCompletedEventSchema.safeParse(json);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
      res.status(422).json({ error: "invalid event", issues });
      return;
    }

    const event = parsed.data;
    const isNew = await store.insertIfNew(event);
    if (!isNew) {
      // Providers retry deliveries. Acknowledge so they stop, but don't process twice.
      logger.info({ eventId: event.id }, "duplicate webhook ignored");
      res.status(200).json({ status: "duplicate", id: event.id });
      return;
    }

    queue.push(() => processEvent(event, { crm: deps.crm, store, logger, retry: deps.retry }));
    res.status(202).json({ status: "accepted", id: event.id });
  });

  // Admin endpoints expose personal data, so they're off unless ADMIN_TOKEN is set.
  const requireAdmin = (req: Request, res: Response, next: NextFunction) => {
    const expected = deps.adminToken;
    const provided = req.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
    const ok =
      expected !== undefined &&
      provided.length === expected.length &&
      timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
    if (!ok) {
      res.status(expected ? 401 : 404).json({ error: expected ? "unauthorized" : "not found" });
      return;
    }
    next();
  };

  app.get("/admin/events/failed", requireAdmin, async (_req, res) => {
    const failed = await store.listByStatus("failed");
    res.json(failed.map(({ event: _event, ...summary }) => summary));
  });

  app.get("/admin/events/:id", requireAdmin, async (req, res) => {
    const record = await store.get(String(req.params.id));
    if (!record) {
      res.status(404).json({ error: "not found" });
      return;
    }
    const { event: _event, ...summary } = record;
    res.json(summary);
  });

  return app;
}
