import type { LoggerService } from "@nestjs/common";

type Level = "debug" | "info" | "warn" | "error";

const SECRET_KEY =
  /(password|passwd|secret|token|authorization|api[-_]?key|cookie|database[-_]?url)/i;

function redactConnectionUrls(value: string): string {
  return value.replace(/\bpostgres(?:ql)?:\/\/[^\s"'<>]+/gi, "[redacted database URL]");
}

function redact(value: unknown, depth = 0): unknown {
  if (typeof value === "string") {
    return redactConnectionUrls(value);
  }

  if (value instanceof Error) {
    return { name: value.name, message: redactConnectionUrls(value.message) };
  }

  if (depth > 4 || value === null || typeof value !== "object") {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redact(item, depth + 1));
  }

  if (value instanceof Date || ArrayBuffer.isView(value)) {
    return value;
  }

  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SECRET_KEY.test(key) ? "[redacted]" : redact(entry, depth + 1);
  }
  return out;
}

/**
 * One JSON object per line, so `pm2 logs` / a log shipper can parse it.
 * Phase 1 keeps this dependency-free; Sentry is wired in when a DSN exists.
 */
export class JsonLogger implements LoggerService {
  constructor(private readonly context?: string) {}

  log(message: unknown, ...optional: unknown[]) {
    this.write("info", message, optional);
  }

  error(message: unknown, ...optional: unknown[]) {
    this.write("error", message, optional);
  }

  warn(message: unknown, ...optional: unknown[]) {
    this.write("warn", message, optional);
  }

  debug(message: unknown, ...optional: unknown[]) {
    this.write("debug", message, optional);
  }

  verbose(message: unknown, ...optional: unknown[]) {
    this.write("debug", message, optional);
  }

  private write(level: Level, message: unknown, optional: unknown[]) {
    const [first] = optional;
    const entry: Record<string, unknown> = {
      ts: new Date().toISOString(),
      level,
      context: this.context ?? (typeof first === "string" ? first : undefined),
      message: redact(message),
    };

    const extra = optional.filter((item) => typeof item !== "string");
    if (extra.length > 0) {
      entry.detail = redact(extra.length === 1 ? extra[0] : extra);
    }

    const line = JSON.stringify(entry);
    if (level === "error") {
      process.stderr.write(`${line}\n`);
    } else {
      process.stdout.write(`${line}\n`);
    }
  }
}
