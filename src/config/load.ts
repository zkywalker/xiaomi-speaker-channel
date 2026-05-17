import { readFile } from "node:fs/promises";
import { assertValidConfig, defaultConfig, normalizeConfig, type AppConfig } from "./schema.ts";

export async function loadConfig(path?: string): Promise<AppConfig> {
  const envConfig: {
    speaker: Partial<AppConfig["speaker"]>;
    backend: Partial<AppConfig["backend"]>;
    logging: Partial<AppConfig["logging"]>;
  } = {
    speaker: compactObject({
      adapter: envChoice("XSC_SPEAKER_ADAPTER") as AppConfig["speaker"]["adapter"] | undefined,
      deviceId: process.env.XSC_DEVICE_ID,
      userIdEnv: process.env.XSC_XIAOMI_USER_ID_ENV,
      accountEnv: process.env.XSC_XIAOMI_ACCOUNT_ENV,
      passwordEnv: process.env.XSC_XIAOMI_PASSWORD_ENV,
      passTokenEnv: process.env.XSC_XIAOMI_PASS_TOKEN_ENV,
      secretFile: process.env.XSC_XIAOMI_SECRET_FILE,
      pollIntervalMs: parseNumberEnv("XSC_POLL_INTERVAL_MS"),
      timeoutMs: parseNumberEnv("XSC_XIAOMI_TIMEOUT_MS"),
      debug: parseBooleanEnv("XSC_XIAOMI_DEBUG"),
      fakeInputs: process.env.XSC_FAKE_INPUTS ? parseFakeInputs(process.env.XSC_FAKE_INPUTS) : undefined,
    }),
    backend: compactObject({
      adapter: envChoice("XSC_BACKEND_ADAPTER") as AppConfig["backend"]["adapter"] | undefined,
      command: process.env.XSC_OPENCLAW_COMMAND,
      agent: process.env.XSC_OPENCLAW_AGENT,
      timeoutMs: parseNumberEnv("XSC_OPENCLAW_TIMEOUT_MS"),
    }),
    logging: compactObject({
      level: envChoice("XSC_LOG_LEVEL") as AppConfig["logging"]["level"] | undefined,
    }),
  };

  if (!path) {
    const config = normalizeConfig({
      ...defaultConfig,
      speaker: { ...defaultConfig.speaker, ...envConfig.speaker },
      backend: { ...defaultConfig.backend, ...envConfig.backend },
      logging: { ...defaultConfig.logging, ...envConfig.logging },
    });
    assertValidConfig(config, "environment configuration");
    return config;
  }

  const raw = await readFile(path, "utf8");
  const parsed = parseJsonConfig(raw, path);
  assertValidRawSections(parsed, path);
  const config = normalizeConfig({
    ...defaultConfig,
    ...parsed,
    speaker: { ...defaultConfig.speaker, ...parsed.speaker, ...envConfig.speaker },
    backend: { ...defaultConfig.backend, ...parsed.backend, ...envConfig.backend },
    logging: { ...defaultConfig.logging, ...parsed.logging, ...envConfig.logging },
  });
  assertValidConfig(config, path);
  return config;
}

function envChoice(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value || undefined;
}

function parseFakeInputs(value: string | undefined): string[] {
  if (!value) {
    return [];
  }
  return value.split("|").map((item) => item.trim()).filter(Boolean);
}

function parseNumberEnv(name: string): number | undefined {
  const value = process.env[name];
  if (value === undefined || value.trim() === "") {
    return undefined;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid environment variable ${name}: expected a number, got ${JSON.stringify(value)}`);
  }
  return parsed;
}

function parseBooleanEnv(name: string): boolean | undefined {
  const value = process.env[name];
  if (value === undefined || value.trim() === "") {
    return undefined;
  }
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) {
    return true;
  }
  if (["0", "false", "no", "off"].includes(normalized)) {
    return false;
  }
  throw new Error(`Invalid environment variable ${name}: expected boolean true/false, got ${JSON.stringify(value)}`);
}

function compactObject<T extends Record<string, unknown>>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as Partial<T>;
}

function parseJsonConfig(raw: string, path: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error("top-level value must be a JSON object");
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to parse config JSON at ${path}: ${message}`);
  }
}

function assertValidRawSections(parsed: Record<string, unknown>, path: string): void {
  const knownSections = ["server", "speaker", "backend", "channel", "capabilities", "media", "state", "logging"];
  const errors: string[] = [];
  for (const [key, value] of Object.entries(parsed)) {
    if (!knownSections.includes(key)) {
      errors.push(`${key} is not a known top-level config section`);
      continue;
    }
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      errors.push(`${key} must be a JSON object`);
    }
  }
  if (errors.length > 0) {
    throw new Error(`Invalid ${path}:\n${errors.map((item) => `- ${item}`).join("\n")}`);
  }
}
