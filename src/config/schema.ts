import type { SpeakerCapabilities } from "../channel/capabilities.ts";

export type SpeakerAdapterKind = "fake" | "migpt-next" | "miservice";
export type BackendAdapterKind = "echo" | "openclaw-cli";
export type MediaAdapterKind = "disabled" | "xiaomusic";
export type LogLevel = "debug" | "info" | "warn" | "error";

export interface AppConfig {
  server: {
    host: string;
    port: number;
  };
  speaker: {
    adapter: SpeakerAdapterKind;
    deviceId: string;
    pollIntervalMs: number;
    userIdEnv: string;
    accountEnv: string;
    passwordEnv: string;
    passTokenEnv: string;
    secretFile: string;
    region: string;
    timeoutMs: number;
    debug: boolean;
    fakeInputs: string[];
  };
  backend: {
    adapter: BackendAdapterKind;
    command: string;
    agent: string;
    timeoutMs: number;
  };
  channel: {
    triggerPrefixes: string[];
    sessionTtlSeconds: number;
    maxReplyChars: number;
    maxTtsSegmentChars: number;
    ignoreUnmatched: boolean;
  };
  capabilities: Partial<SpeakerCapabilities>;
  media: {
    adapter: MediaAdapterKind;
    xiaomusicBaseUrl: string;
  };
  state: {
    path: string;
  };
  logging: {
    level: LogLevel;
  };
}

export const defaultConfig: AppConfig = {
  server: { host: "127.0.0.1", port: 39281 },
  speaker: {
    adapter: "fake",
    deviceId: "fake-speaker-1",
    pollIntervalMs: 2000,
    userIdEnv: "XIAOMI_USER_ID",
    accountEnv: "XIAOMI_ACCOUNT",
    passwordEnv: "XIAOMI_PASSWORD",
    passTokenEnv: "XIAOMI_PASS_TOKEN",
    secretFile: "",
    region: "cn",
    timeoutMs: 10000,
    debug: false,
    fakeInputs: [],
  },
  backend: { adapter: "echo", command: "openclaw", agent: "main", timeoutMs: 60000 },
  channel: {
    triggerPrefixes: ["问 OpenClaw", "问OpenClaw", "电脑助手"],
    sessionTtlSeconds: 600,
    maxReplyChars: 800,
    maxTtsSegmentChars: 120,
    ignoreUnmatched: true,
  },
  capabilities: {},
  media: { adapter: "disabled", xiaomusicBaseUrl: "http://127.0.0.1:58090" },
  state: { path: "./data/state.json" },
  logging: { level: "info" },
};

export function normalizeConfig(raw: unknown): AppConfig {
  const input = isObject(raw) ? raw : {};
  return {
    server: { ...defaultConfig.server, ...objectValue(input.server) },
    speaker: { ...defaultConfig.speaker, ...objectValue(input.speaker) },
    backend: { ...defaultConfig.backend, ...objectValue(input.backend) },
    channel: { ...defaultConfig.channel, ...objectValue(input.channel) },
    capabilities: { ...defaultConfig.capabilities, ...objectValue(input.capabilities) },
    media: { ...defaultConfig.media, ...objectValue(input.media) },
    state: { ...defaultConfig.state, ...objectValue(input.state) },
    logging: { ...defaultConfig.logging, ...objectValue(input.logging) },
  };
}

export function assertValidConfig(config: AppConfig, source = "configuration"): void {
  const errors = validateConfig(config);
  if (errors.length > 0) {
    throw new Error(`Invalid ${source}:\n${errors.map((item) => `- ${item}`).join("\n")}`);
  }
}

export function validateConfig(config: AppConfig): string[] {
  const errors: string[] = [];
  const value = config as unknown as Record<string, unknown>;
  const server = objectValue(value.server);
  const speaker = objectValue(value.speaker);
  const backend = objectValue(value.backend);
  const channel = objectValue(value.channel);
  const capabilities = objectValue(value.capabilities);
  const media = objectValue(value.media);
  const state = objectValue(value.state);
  const logging = objectValue(value.logging);

  requireString(errors, "server.host", server.host);
  requireInteger(errors, "server.port", server.port, 1, 65535);

  requireChoice(errors, "speaker.adapter", speaker.adapter, ["fake", "migpt-next", "miservice"]);
  requireString(errors, "speaker.deviceId", speaker.deviceId);
  requireInteger(errors, "speaker.pollIntervalMs", speaker.pollIntervalMs, 100);
  requireString(errors, "speaker.userIdEnv", speaker.userIdEnv);
  requireString(errors, "speaker.accountEnv", speaker.accountEnv);
  requireString(errors, "speaker.passwordEnv", speaker.passwordEnv);
  requireString(errors, "speaker.passTokenEnv", speaker.passTokenEnv);
  requireString(errors, "speaker.secretFile", speaker.secretFile, { allowEmpty: true });
  requireString(errors, "speaker.region", speaker.region);
  requireInteger(errors, "speaker.timeoutMs", speaker.timeoutMs, 100);
  requireBoolean(errors, "speaker.debug", speaker.debug);
  requireStringArray(errors, "speaker.fakeInputs", speaker.fakeInputs, { allowEmpty: true });

  requireChoice(errors, "backend.adapter", backend.adapter, ["echo", "openclaw-cli"]);
  requireString(errors, "backend.command", backend.command);
  requireString(errors, "backend.agent", backend.agent, { allowEmpty: true });
  requireInteger(errors, "backend.timeoutMs", backend.timeoutMs, 100);

  requireStringArray(errors, "channel.triggerPrefixes", channel.triggerPrefixes);
  requireInteger(errors, "channel.sessionTtlSeconds", channel.sessionTtlSeconds, 1);
  requireInteger(errors, "channel.maxReplyChars", channel.maxReplyChars, 1);
  requireInteger(errors, "channel.maxTtsSegmentChars", channel.maxTtsSegmentChars, 1);
  requireBoolean(errors, "channel.ignoreUnmatched", channel.ignoreUnmatched);

  validateCapabilities(errors, capabilities);

  requireChoice(errors, "media.adapter", media.adapter, ["disabled", "xiaomusic"]);
  requireString(errors, "media.xiaomusicBaseUrl", media.xiaomusicBaseUrl);
  if (typeof media.xiaomusicBaseUrl === "string") {
    try {
      new URL(media.xiaomusicBaseUrl);
    } catch {
      errors.push("media.xiaomusicBaseUrl must be a valid URL");
    }
  }

  requireString(errors, "state.path", state.path);
  requireChoice(errors, "logging.level", logging.level, ["debug", "info", "warn", "error"]);

  return errors;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function objectValue(value: unknown): Record<string, unknown> {
  return isObject(value) ? value : {};
}

function requireString(
  errors: string[],
  path: string,
  value: unknown,
  options: { allowEmpty?: boolean } = {},
): void {
  if (typeof value !== "string") {
    errors.push(`${path} must be a string`);
    return;
  }
  if (!options.allowEmpty && value.trim().length === 0) {
    errors.push(`${path} must not be empty`);
  }
}

function requireStringArray(
  errors: string[],
  path: string,
  value: unknown,
  options: { allowEmpty?: boolean } = {},
): void {
  if (!Array.isArray(value)) {
    errors.push(`${path} must be an array of strings`);
    return;
  }
  if (!options.allowEmpty && value.length === 0) {
    errors.push(`${path} must contain at least one string`);
  }
  for (const [index, item] of value.entries()) {
    if (typeof item !== "string" || item.trim().length === 0) {
      errors.push(`${path}[${index}] must be a non-empty string`);
    }
  }
}

function requireInteger(errors: string[], path: string, value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    errors.push(`${path} must be an integer between ${min} and ${max}`);
  }
}

function requireBoolean(errors: string[], path: string, value: unknown): void {
  if (typeof value !== "boolean") {
    errors.push(`${path} must be a boolean`);
  }
}

function requireChoice(errors: string[], path: string, value: unknown, choices: string[]): void {
  if (typeof value !== "string" || !choices.includes(value)) {
    errors.push(`${path} must be one of: ${choices.join(", ")}`);
  }
}

function validateCapabilities(errors: string[], capabilities: Record<string, unknown>): void {
  const allowedKeys = [
    "inputText",
    "inputAudioStream",
    "tts",
    "playAudioUrl",
    "controlPlayback",
    "volume",
    "statusQuery",
    "deviceList",
    "capabilityProbe",
    "abortXiaoai",
    "continuousDialogue",
    "streamingSpeak",
    "localMedia",
  ];
  const allowedValues = new Set<unknown>([
    true,
    false,
    "best_effort",
    "needs_test",
    "disabled",
    "polling",
    "optional",
    "via_xiaomusic",
  ]);
  for (const [key, item] of Object.entries(capabilities)) {
    if (!allowedKeys.includes(key)) {
      errors.push(`capabilities.${key} is not a known capability key`);
    }
    if (!allowedValues.has(item)) {
      errors.push(`capabilities.${key} has invalid value ${JSON.stringify(item)}`);
    }
  }
}
