import type { LogLevel } from "../config/schema.ts";

const priority: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

export class Logger {
  private readonly level: LogLevel;

  constructor(level: LogLevel = "info") {
    this.level = level;
  }

  debug(message: string, meta?: Record<string, unknown>): void {
    this.write("debug", message, meta);
  }

  info(message: string, meta?: Record<string, unknown>): void {
    this.write("info", message, meta);
  }

  warn(message: string, meta?: Record<string, unknown>): void {
    this.write("warn", message, meta);
  }

  error(message: string, meta?: Record<string, unknown>): void {
    this.write("error", message, meta);
  }

  private write(level: LogLevel, message: string, meta?: Record<string, unknown>): void {
    if (priority[level] < priority[this.level]) {
      return;
    }
    const payload = meta ? ` ${JSON.stringify(redactSecrets(meta))}` : "";
    const line = `[${new Date().toISOString()}] ${level.toUpperCase()} ${message}${payload}`;
    if (level === "error") {
      console.error(line);
    } else {
      console.log(line);
    }
  }
}

function redactSecrets(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redactSecrets);
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  const next: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (/password|token|cookie|secret|key/i.test(key)) {
      next[key] = "[redacted]";
    } else {
      next[key] = redactSecrets(item);
    }
  }
  return next;
}
