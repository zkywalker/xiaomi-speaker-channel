#!/usr/bin/env node
import { resolve } from "node:path";
import { loadConfig } from "../config/load.ts";
import { validateConfig } from "../config/schema.ts";
import { Logger } from "../runtime/logger.ts";
import { FileStateStore } from "../state/file-store.ts";
import { ChannelBridge } from "../runtime/bridge.ts";
import { startHttpServer } from "../runtime/server.ts";
import { PollScheduler } from "../runtime/scheduler.ts";
import { FakeSpeakerAdapter } from "../adapters/speaker/fake-speaker.ts";
import { MiGptNextSpeakerAdapter } from "../adapters/speaker/migpt-next.ts";
import { MiserviceSpeakerAdapter } from "../adapters/speaker/miservice-speaker.ts";
import type { SpeakerAdapter } from "../adapters/speaker/types.ts";
import { EchoBackendAdapter } from "../adapters/backend/echo-backend.ts";
import { OpenClawCliBackendAdapter } from "../adapters/backend/openclaw-cli.ts";
import type { AgentBackendAdapter } from "../adapters/backend/types.ts";
import { matchTrigger } from "../channel/trigger.ts";
import { defaultCapabilities, mergeCapabilities } from "../channel/capabilities.ts";
import { buildManualTextEvent } from "../channel/events.ts";

const args = process.argv.slice(2);
const command = args[0] ?? "help";

process.on("uncaughtException", (error) => {
  printCliError(error);
  process.exit(1);
});
process.on("unhandledRejection", (error) => {
  printCliError(error);
  process.exit(1);
});

if (command === "help" || command === "--help" || command === "-h") {
  printHelp();
  process.exit(0);
}

const configPath = valueAfter("--config");
const config = await loadConfig(configPath ? resolve(configPath) : undefined);
const logger = new Logger(config.logging.level);
const speaker = buildSpeaker(config);
const backend = buildBackend(config);
const stateStore = new FileStateStore(config.state.path);
const bridge = new ChannelBridge({ config, speaker, backend, stateStore, logger });

if (command === "demo") {
  const message = valueAfter("--message") ?? "问 OpenClaw hello";
  const result = await bridge.handleManualText(message, `demo:${Date.now()}`);
  console.log(JSON.stringify(result, null, 2));
} else if (command === "serve") {
  startHttpServer({ config, bridge, logger });
  const scheduler = new PollScheduler(bridge, config.speaker.pollIntervalMs, logger);
  scheduler.start();
  process.on("SIGINT", () => {
    scheduler.stop();
    process.exit(0);
  });
} else if (command === "make-event") {
  const text = valueAfter("--message") ?? "问 OpenClaw hello";
  const trigger = matchTrigger(text, config.channel.triggerPrefixes);
  const capabilities = mergeCapabilities(defaultCapabilities, config.capabilities);
  const event = buildManualTextEvent({
    eventId: `manual:${Date.now()}`,
    text,
    device: { did: config.speaker.deviceId, name: "Manual Device" },
    trigger: trigger.match,
    normalizedText: trigger.normalizedText,
    session: { key: `speaker:${config.speaker.deviceId}:default`, ttlSeconds: config.channel.sessionTtlSeconds },
    capabilities,
  });
  console.log(JSON.stringify(event, null, 2));
} else if (command === "validate-config") {
  console.log(JSON.stringify({ ok: true, configPath: configPath ?? "(defaults)", warnings: validateConfig(config) }, null, 2));
} else if (command === "devices") {
  const devices = await speaker.listDevices();
  console.log(JSON.stringify({ ok: true, adapter: speaker.id, devices }, null, 2));
} else if (command === "tts") {
  const text = valueAfter("--text") ?? valueAfter("--message") ?? "OpenClaw 测试播报";
  const device = await resolveTargetDevice(speaker, config.speaker.deviceId);
  const result = await speaker.speakText({
    type: "speaker.output.speak",
    actionId: `cli-tts:${Date.now()}`,
    device,
    text,
    interrupt: { tryAbortXiaoai: true, stopPreviousChannelAudio: true },
  });
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
} else if (command === "status") {
  const deviceId = valueAfter("--device") ?? config.speaker.deviceId;
  const status = await speaker.getStatus(deviceId);
  console.log(JSON.stringify({ ok: true, adapter: speaker.id, status }, null, 2));
} else if (command === "poll-once") {
  const result = await bridge.pollOnce();
  console.log(JSON.stringify(result, null, 2));
} else if (command === "poll-debug") {
  const result = await speaker.pollInputs({ initialized: true });
  console.log(JSON.stringify({
    cursor: result.cursor,
    events: result.events.map((event) => {
      if (event.type !== "speaker.input.text") {
        return { type: event.type, eventId: event.eventId };
      }
      return {
        eventId: event.eventId,
        text: event.text,
        normalizedText: event.normalizedText,
        trigger: event.trigger,
        source: event.source,
        device: event.device,
      };
    }),
  }, null, 2));
} else if (command === "poll-watch") {
  const seconds = Number(valueAfter("--seconds") ?? "60");
  const intervalMs = Number(valueAfter("--interval-ms") ?? "2000");
  let cursor = await bridge.initializePollCursor();
  console.log(JSON.stringify({ ok: true, ready: true, seconds, cursor }, null, 2));
  const stopAt = Date.now() + seconds * 1000;
  while (Date.now() < stopAt) {
    await sleep(intervalMs);
    const result = await speaker.pollInputs(cursor);
    cursor = result.cursor;
    for (const event of result.events) {
      if (event.type !== "speaker.input.text") {
        console.log(JSON.stringify({ type: event.type, eventId: event.eventId }, null, 2));
        continue;
      }
      console.log(JSON.stringify({
        eventId: event.eventId,
        text: event.text,
        normalizedText: event.normalizedText,
        trigger: event.trigger,
        source: event.source,
        device: event.device,
      }, null, 2));
    }
  }
  console.log(JSON.stringify({ ok: true, done: true, cursor }, null, 2));
} else if (command === "verify-openclaw") {
  const message = valueAfter("--message") ?? "ping";
  const output = await backend.send({
    sessionKey: valueAfter("--session-id") ?? `cli:${Date.now()}`,
    text: message,
    source: "xiaomi-speaker",
    deviceId: config.speaker.deviceId,
    metadata: { command: "verify-openclaw" },
  });
  console.log(JSON.stringify({ ok: Boolean(output.text), adapter: backend.id, output }, null, 2));
} else if (command === "openclaw-tts") {
  const message = valueAfter("--message") ?? "ping";
  const device = await resolveTargetDevice(speaker, config.speaker.deviceId);
  const output = await backend.send({
    sessionKey: valueAfter("--session-id") ?? `cli:${Date.now()}`,
    text: message,
    source: "xiaomi-speaker",
    deviceId: device.did,
    metadata: { command: "openclaw-tts" },
  });
  const text = output.text?.trim() ?? "";
  if (!text) {
    console.log(JSON.stringify({ ok: false, reason: "OpenClaw returned no text", output }, null, 2));
    process.exit(1);
  }
  const result = await speaker.speakText({
    type: "speaker.output.speak",
    actionId: `cli-openclaw-tts:${Date.now()}`,
    device,
    text,
    interrupt: { tryAbortXiaoai: true, stopPreviousChannelAudio: true },
  });
  console.log(JSON.stringify({ ok: result.ok, output, tts: result }, null, 2));
  process.exit(result.ok ? 0 : 1);
} else {
  printHelp();
  process.exit(1);
}

function valueAfter(name: string): string | undefined {
  const index = args.indexOf(name);
  if (index === -1) {
    return undefined;
  }
  return args[index + 1];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildSpeaker(appConfig: typeof config): SpeakerAdapter {
  if (appConfig.speaker.adapter === "migpt-next") {
    return new MiGptNextSpeakerAdapter(appConfig);
  }
  if (appConfig.speaker.adapter === "miservice") {
    return new MiserviceSpeakerAdapter();
  }
  return new FakeSpeakerAdapter({ deviceId: appConfig.speaker.deviceId });
}

async function resolveTargetDevice(adapter: SpeakerAdapter, deviceId: string) {
  const devices = await adapter.listDevices();
  const device = devices.find((item) => {
    return [item.did, item.deviceID, item.deviceId, item.miotDID, item.name, item.alias, item.mac].includes(deviceId);
  }) ?? devices[0];
  if (!device) {
    throw new Error("No speaker device available. Run `devices` with Xiaomi credentials first.");
  }
  return device;
}

function buildBackend(appConfig: typeof config): AgentBackendAdapter {
  if (appConfig.backend.adapter === "openclaw-cli") {
    return new OpenClawCliBackendAdapter({
      command: appConfig.backend.command,
      agent: appConfig.backend.agent,
      timeoutMs: appConfig.backend.timeoutMs,
    });
  }
  return new EchoBackendAdapter();
}

function printHelp(): void {
  console.log(`xiaomi-speaker-channel

Usage:
  node src/cli/main.ts demo --message "问 OpenClaw hello" [--config examples/config.json]
  node src/cli/main.ts serve [--config examples/config.json]
  node src/cli/main.ts validate-config --config examples/config.migpt-next.example.json
  node src/cli/main.ts make-event --message "问 OpenClaw hello"
  node src/cli/main.ts devices --config examples/config.migpt-next.example.json
  node src/cli/main.ts tts --config examples/config.migpt-next.example.json --text "OpenClaw 测试播报"
  node src/cli/main.ts status --config examples/config.migpt-next.example.json
  node src/cli/main.ts poll-once --config examples/config.migpt-next.example.json
  node src/cli/main.ts poll-debug --config examples/config.migpt-next.example.json
  node src/cli/main.ts poll-watch --config examples/config.migpt-next.example.json --seconds 60
  node src/cli/main.ts verify-openclaw --config examples/config.migpt-next.example.json --message "ping"
  node src/cli/main.ts openclaw-tts --config examples/config.migpt-next.example.json --message "介绍一下 OpenClaw"

Environment overrides:
  XSC_SPEAKER_ADAPTER=fake|migpt-next|miservice
  XSC_BACKEND_ADAPTER=echo|openclaw-cli
  XSC_OPENCLAW_COMMAND=openclaw
  XSC_OPENCLAW_AGENT=main
  XSC_DEVICE_ID="Xiaomi 智能音箱 Pro"
  XSC_XIAOMI_SECRET_FILE=./xiaomi-secret.json
  XSC_LOG_LEVEL=debug|info|warn|error
`);
}

function printCliError(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  console.error(JSON.stringify({ ok: false, error: message }, null, 2));
}
