import { pino, type Logger } from "pino";

export type { Logger };

export function createLogger(level: string): Logger {
  return pino({
    level,
    // Never write personal data to the logs, even by accident.
    redact: {
      paths: ["*.phone", "*.email", "*.from", "*.to", "*.name", "*.*.phone", "*.*.email"],
      censor: "[redacted]",
    },
  });
}

/** Shows only the last 4 digits of a phone number, e.g. "***4567". */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.length <= 4 ? "***" : `***${digits.slice(-4)}`;
}
