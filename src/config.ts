import { z } from "zod";

const ConfigSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  // Shared secret used to verify that webhooks really come from the provider.
  WEBHOOK_SECRET: z.string().min(16, "WEBHOOK_SECRET must be at least 16 characters"),
  // How old a signed request may be before it's rejected (replay protection).
  WEBHOOK_TOLERANCE_SECONDS: z.coerce.number().int().positive().default(300),
  // HubSpot private app token. If it's missing, the service runs in dry-run mode.
  HUBSPOT_TOKEN: z.string().min(1).optional(),
  HUBSPOT_BASE_URL: z.url().default("https://api.hubapi.com"),
  // Protects the admin endpoints, which can contain personal data.
  ADMIN_TOKEN: z.string().min(16).optional(),
  MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
});

export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = ConfigSchema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid configuration:\n${problems}`);
  }
  return result.data;
}
