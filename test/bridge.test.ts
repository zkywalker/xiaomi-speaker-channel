import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ChannelBridge } from "../src/runtime/bridge.ts";
import { defaultConfig, type AppConfig } from "../src/config/schema.ts";
import { FakeSpeakerAdapter } from "../src/adapters/speaker/fake-speaker.ts";
import { EchoBackendAdapter } from "../src/adapters/backend/echo-backend.ts";
import { FileStateStore } from "../src/state/file-store.ts";
import { Logger } from "../src/runtime/logger.ts";
import type { InputCursor, PollInputResult, SpeakerDevice } from "../src/adapters/speaker/types.ts";
import { validateManualInputBody } from "../src/runtime/server.ts";

test("fake speaker + echo backend handles triggered input", async () => {
  const dir = await mkdtemp(join(tmpdir(), "xsc-bridge-"));
  try {
    const config: AppConfig = {
      ...defaultConfig,
      state: { path: join(dir, "state.json") },
      channel: { ...defaultConfig.channel, maxTtsSegmentChars: 100 },
    };
    const speaker = new FakeSpeakerAdapter({ deviceId: "fake-1" });
    const bridge = new ChannelBridge({
      config,
      speaker,
      backend: new EchoBackendAdapter(),
      stateStore: new FileStateStore(config.state.path),
      logger: new Logger("error"),
    });

    const result = await bridge.handleManualText("问 OpenClaw hello", "event-1");
    assert.equal(result.handled, true);
    assert.equal(result.spokenSegments, 1);
    assert.equal(speaker.spoken[0]?.text, "Echo: hello");

    const duplicate = await bridge.handleManualText("问 OpenClaw hello", "event-1");
    assert.equal(duplicate.ignored, true);
    assert.equal(speaker.spoken.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("unmatched fake input is ignored when ignoreUnmatched is true", async () => {
  const dir = await mkdtemp(join(tmpdir(), "xsc-bridge-"));
  try {
    const config: AppConfig = { ...defaultConfig, state: { path: join(dir, "state.json") } };
    const speaker = new FakeSpeakerAdapter({ deviceId: "fake-1" });
    const bridge = new ChannelBridge({
      config,
      speaker,
      backend: new EchoBackendAdapter(),
      stateStore: new FileStateStore(config.state.path),
      logger: new Logger("error"),
    });

    const result = await bridge.handleManualText("打开客厅灯", "event-2");
    assert.equal(result.ignored, true);
    assert.equal(speaker.spoken.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("manual input resolves configured deviceId against Xiaomi aliases", async () => {
  const dir = await mkdtemp(join(tmpdir(), "xsc-bridge-"));
  try {
    const config: AppConfig = {
      ...defaultConfig,
      speaker: { ...defaultConfig.speaker, deviceId: "alias-1" },
      state: { path: join(dir, "state.json") },
    };
    const speaker = new MultiDeviceFakeSpeaker();
    const bridge = new ChannelBridge({
      config,
      speaker,
      backend: new EchoBackendAdapter(),
      stateStore: new FileStateStore(config.state.path),
      logger: new Logger("error"),
    });

    const result = await bridge.handleManualText("问 OpenClaw hello", "alias-event-1");
    assert.equal(result.handled, true);
    assert.equal(speaker.spoken[0]?.device.did, "did-1");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("poll cursor initialization suppresses historical fake events", async () => {
  const dir = await mkdtemp(join(tmpdir(), "xsc-bridge-"));
  try {
    const config: AppConfig = { ...defaultConfig, state: { path: join(dir, "state.json") } };
    const speaker = new FakeSpeakerAdapter({
      deviceId: "fake-1",
      inputs: [{
        type: "speaker.input.text",
        eventId: "old-1",
        device: { did: "fake-1" },
        source: { kind: "fake", timestampMs: 1000 },
        text: "问 OpenClaw old",
        normalizedText: "old",
        trigger: { matched: true, prefix: "问 OpenClaw", mode: "explicit_prefix" },
        session: { key: "speaker:fake-1:default", ttlSeconds: 600 },
        capabilities: {},
      }],
    });
    const bridge = new ChannelBridge({
      config,
      speaker,
      backend: new EchoBackendAdapter(),
      stateStore: new FileStateStore(config.state.path),
      logger: new Logger("error"),
    });

    const initialized = await bridge.initializePollCursor();
    assert.equal(initialized.lastEventId, "old-1");
    const result = await bridge.pollOnce(initialized);
    assert.deepEqual(result.results, []);
    assert.equal(speaker.spoken.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("manual HTTP input validation rejects empty text and event ids", () => {
  assert.deepEqual(validateManualInputBody({ text: "   " }), {
    ok: false,
    error: "body.text must be a non-empty string",
  });
  assert.deepEqual(validateManualInputBody({ text: "问 OpenClaw hello", eventId: "" }), {
    ok: false,
    error: "body.eventId must be a non-empty string when provided",
  });
  assert.deepEqual(validateManualInputBody({ text: "问 OpenClaw hello", eventId: "manual-1" }), {
    ok: true,
    text: "问 OpenClaw hello",
    eventId: "manual-1",
  });
});

test("fake speaker exposes disabled operation results and probe actions", async () => {
  const speaker = new FakeSpeakerAdapter({ deviceId: "fake-1" });
  const playResult = await speaker.playAudioUrl({
    type: "speaker.output.play_audio_url",
    actionId: "play-1",
    device: { did: "fake-1" },
    url: "http://127.0.0.1/audio.mp3",
  });
  assert.equal(playResult.unsupported, true);

  const devices = await speaker.listDevicesAction?.({
    type: "speaker.output.device_list",
    actionId: "devices-1",
    filter: { speakerOnly: true },
  });
  assert.equal(devices?.ok, true);

  const probe = await speaker.probeCapabilities?.({
    type: "speaker.output.capability_probe",
    actionId: "probe-1",
    device: { did: "fake-1" },
    capabilities: ["tts", "play_audio_url"],
  });
  assert.equal(probe?.ok, true);
});

class MultiDeviceFakeSpeaker extends FakeSpeakerAdapter {
  private readonly devices: SpeakerDevice[] = [
    { did: "did-0", name: "Other Speaker", online: true },
    { did: "did-1", name: "Target Speaker", alias: "alias-1", deviceID: "device-id-1", online: true },
  ];

  override async listDevices(): Promise<SpeakerDevice[]> {
    return this.devices;
  }

  override async pollInputs(_cursor: InputCursor): Promise<PollInputResult> {
    return { events: [], cursor: { initialized: true } };
  }
}
