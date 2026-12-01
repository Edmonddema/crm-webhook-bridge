import { z } from "zod";

// E.164 phone format, e.g. +14155550123
const phone = z.string().regex(/^\+[1-9]\d{6,14}$/, "must be an E.164 phone number, e.g. +14155550123");

export const CallCompletedEventSchema = z.object({
  id: z.string().min(1).max(128),
  type: z.literal("call.completed"),
  occurred_at: z.iso.datetime({ offset: true }),
  call: z.object({
    id: z.string().min(1),
    direction: z.enum(["inbound", "outbound"]),
    from: phone,
    to: phone,
    duration_seconds: z.number().int().min(0),
    status: z.enum(["answered", "missed", "voicemail"]),
    recording_url: z.url().optional(),
    source: z.string().max(200).optional(),
    campaign: z.string().max(200).optional(),
  }),
  caller: z
    .object({
      name: z.string().max(200).optional(),
      email: z.email().optional(),
    })
    .optional(),
});

export type CallCompletedEvent = z.infer<typeof CallCompletedEventSchema>;
