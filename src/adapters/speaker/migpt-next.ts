import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { getMiNA, type MiNA, type MiServiceConfig } from "@mi-gpt/miot";
import {
  unsupportedAction,
  type ActionResult,
  type CapabilityProbeAction,
  type DeviceListAction,
  type PlaybackControlAction,
  type PlayAudioUrlAction,
  type SpeakAction,
  type StatusQueryAction,
  type VolumeAction,
} from "../../channel/actions.ts";
import { defaultCapabilities, mergeCapabilities, type SpeakerCapabilities } from "../../channel/capabilities.ts";
import { type SpeakerInputTextEvent } from "../../channel/events.ts";
import { matchTrigger } from "../../channel/trigger.ts";
import type { AppConfig } from "../../config/schema.ts";
import type { InputCursor, PollInputResult, SpeakerAdapter, SpeakerDevice, SpeakerStatus } from "./types.ts";

type MiNADevice = {
  deviceID?: string;
  deviceId?: string;
  deviceID2?: string;
  miotDID?: string;
  name?: string;
  alias?: string;
  presence?: "offline" | "online" | string;
  hardware?: string;
  mac?: string;
};

type MiNAConversationRecord = {
  answers?: Array<{ type?: string }>;
  time?: number;
  query?: string;
  requestId?: string;
};

interface XiaomiCredentials {
  userId?: string;
  password?: string;
  passToken?: string;
}

const initialPollLimit = 1;
const followupPollLimit = 10;

export class MiGptNextSpeakerAdapter implements SpeakerAdapter {
  readonly id = "migpt-next";
  private readonly config: AppConfig;
  private mina: MiNA | undefined;

  constructor(config: AppConfig) {
    this.config = config;
  }

  async listDevices(): Promise<SpeakerDevice[]> {
    const mina = await this.getMiNAClient({ did: "", allowMissingDevice: true });
    const rawDevices = await mina.getDevices();
    const devices = Array.isArray(rawDevices) ? rawDevices : [];
    return devices.map(mapMiNADevice);
  }

  async getCapabilities(): Promise<SpeakerCapabilities> {
    return mergeCapabilities(defaultCapabilities, {
      inputText: "polling",
      tts: true,
      playAudioUrl: "best_effort",
      controlPlayback: "best_effort",
      volume: true,
      statusQuery: true,
      deviceList: true,
      capabilityProbe: true,
      abortXiaoai: "disabled",
      continuousDialogue: "best_effort",
      streamingSpeak: false,
      localMedia: "disabled",
    });
  }

  async pollInputs(cursor: InputCursor): Promise<PollInputResult> {
    const mina = await this.getMiNAClient({ allowMissingDevice: false });
    const lastTimestampMs = cursor.lastTimestampMs ?? parseTimestampCursor(cursor.lastEventId);
    // MiNA's timestamp parameter behaves like a history pagination cursor on some accounts.
    // For live polling, read the latest records and filter locally for records after our cursor.
    const conversation = await mina.getConversations({
      limit: cursor.initialized ? followupPollLimit : initialPollLimit,
    });
    const records = Array.isArray(conversation?.records) ? conversation.records : [];
    const device = mapMiNADevice(mina.account.device as MiNADevice);
    if (!cursor.initialized && !lastTimestampMs) {
      const newestTimestamp = newestRecordTimestamp(records);
      return {
        events: [],
        cursor: {
          lastEventId: newestTimestamp ? String(newestTimestamp) : cursor.lastEventId,
          lastTimestampMs: newestTimestamp,
          initialized: true,
        },
      };
    }
    const events = records
      .filter((record): record is MiNAConversationRecord & { time: number; query: string } => {
        return typeof record.time === "number" && typeof record.query === "string" && record.query.trim().length > 0;
      })
      .filter((record) => !lastTimestampMs || record.time > lastTimestampMs)
      .filter(isUserTextConversation)
      .sort((a, b) => a.time - b.time)
      .map((record) => this.buildTextEvent(record, device));

    const newestTimestamp = events.at(-1)?.source.timestampMs ?? lastTimestampMs;
    return {
      events,
      cursor: {
        lastEventId: newestTimestamp ? String(newestTimestamp) : cursor.lastEventId,
        lastTimestampMs: newestTimestamp,
        initialized: true,
      },
    };
  }

  async speakText(action: SpeakAction): Promise<ActionResult> {
    const mina = await this.getMiNAClient({ did: action.device.did, allowMissingDevice: false });
    const ok = await mina.play({ text: action.text });
    return {
      ok,
      actionId: action.actionId,
      message: ok ? "MiNA TTS accepted" : "MiNA TTS returned false",
      metadata: { did: action.device.did, segment: action.segment },
    };
  }

  async playAudioUrl(action: PlayAudioUrlAction): Promise<ActionResult> {
    const mina = await this.getMiNAClient({ did: action.device.did, allowMissingDevice: false });
    const ok = await mina.play({ url: action.url });
    return {
      ok,
      actionId: action.actionId,
      message: ok ? "MiNA play URL accepted" : "MiNA play URL returned false",
      metadata: { did: action.device.did, url: action.url, title: action.title },
    };
  }

  async controlPlayback(action: PlaybackControlAction): Promise<ActionResult> {
    const mina = await this.getMiNAClient({ did: action.device.did, allowMissingDevice: false });
    if (action.command === "abort_xiaoai" || action.command === "next" || action.command === "previous") {
      return unsupportedAction(action, `MiNA adapter does not expose ${action.command} in MVP`);
    }

    let ok = false;
    if (action.command === "stop") {
      ok = await mina.stop();
    } else if (action.command === "pause") {
      ok = await mina.pause();
    } else if (action.command === "resume") {
      ok = await mina.play();
    }

    return {
      ok,
      actionId: action.actionId,
      message: ok ? `MiNA ${action.command} accepted` : `MiNA ${action.command} returned false`,
      metadata: { did: action.device.did, command: action.command },
    };
  }

  async setVolume(action: VolumeAction): Promise<ActionResult> {
    const mina = await this.getMiNAClient({ did: action.device.did, allowMissingDevice: false });
    if (action.operation === "get") {
      const volume = await mina.getVolume();
      return { ok: typeof volume === "number", actionId: action.actionId, metadata: { volume, did: action.device.did } };
    }
    if (typeof action.value !== "number") {
      return { ok: false, actionId: action.actionId, message: "volume set requires numeric value" };
    }
    const ok = await mina.setVolume(action.value);
    return {
      ok,
      actionId: action.actionId,
      message: ok ? "MiNA volume accepted" : "MiNA volume returned false",
      metadata: { did: action.device.did, volume: action.value },
    };
  }

  async getStatus(deviceId: string): Promise<SpeakerStatus> {
    const mina = await this.getMiNAClient({ did: deviceId, allowMissingDevice: false });
    const status = await mina.getStatus();
    const device = mapMiNADevice(mina.account.device as MiNADevice);
    return {
      device,
      online: device.online ?? true,
      playback: status?.status ?? "unknown",
      volume: status?.volume,
      capabilities: await this.getCapabilities(device.did),
    };
  }

  async queryStatus(action: StatusQueryAction): Promise<ActionResult> {
    return { ok: true, actionId: action.actionId, metadata: await this.getStatus(action.device.did) };
  }

  async listDevicesAction(action: DeviceListAction): Promise<ActionResult> {
    return { ok: true, actionId: action.actionId, metadata: { devices: await this.listDevices() } };
  }

  async probeCapabilities(action: CapabilityProbeAction): Promise<ActionResult> {
    return { ok: true, actionId: action.actionId, metadata: { capabilities: await this.getCapabilities(action.device.did) } };
  }

  private async getMiNAClient(options: { did?: string; allowMissingDevice: boolean }): Promise<MiNA> {
    const targetDid = options.did ?? this.config.speaker.deviceId;
    if (this.mina && (!targetDid || this.mina.account.did === targetDid || deviceMatches(this.mina.account.device as MiNADevice | undefined, targetDid))) {
      return this.mina;
    }

    const credentials = await readXiaomiCredentials(this.config);
    const serviceConfig: MiServiceConfig = {
      did: targetDid,
      userId: credentials.userId,
      password: credentials.password,
      passToken: credentials.passToken,
      timeout: this.config.speaker.timeoutMs,
      debug: this.config.speaker.debug,
    };
    const mina = await getMiNA(serviceConfig);
    if (!mina) {
      throw new Error(buildLoginError(this.config, targetDid));
    }
    if (!options.allowMissingDevice && targetDid && !mina.account.device) {
      throw new Error(`MiNA login succeeded, but target device was not selected: ${targetDid}. Run devices with debug=true and set speaker.deviceId to a listed deviceID, miotDID, name, alias, or mac.`);
    }
    this.mina = mina;
    return mina;
  }

  private buildTextEvent(record: MiNAConversationRecord & { time: number; query: string }, device: SpeakerDevice): SpeakerInputTextEvent {
    const text = record.query.trim();
    const trigger = matchTrigger(text, this.config.channel.triggerPrefixes);
    return {
      type: "speaker.input.text",
      eventId: `mina:${record.requestId ?? record.time}`,
      device,
      source: {
        kind: "mina_conversation",
        rawId: record.requestId,
        timestampMs: record.time,
      },
      text,
      normalizedText: trigger.normalizedText,
      trigger: trigger.match,
      session: { key: `speaker:${device.did}:default`, ttlSeconds: this.config.channel.sessionTtlSeconds },
      capabilities: mergeCapabilities(defaultCapabilities, this.config.capabilities),
    };
  }
}

async function readXiaomiCredentials(config: AppConfig): Promise<XiaomiCredentials> {
  const fileCredentials = await readSecretFile(config.speaker.secretFile);
  const userId = firstNonEmpty(
    fileCredentials.userId,
    envValue(config.speaker.userIdEnv),
    envValue(config.speaker.accountEnv),
  );
  const password = firstNonEmpty(fileCredentials.password, envValue(config.speaker.passwordEnv));
  const passToken = firstNonEmpty(fileCredentials.passToken, envValue(config.speaker.passTokenEnv));

  if (!userId) {
    throw new Error(`Missing Xiaomi userId. Set ${config.speaker.userIdEnv} to your numeric Xiaomi ID or put userId in speaker.secretFile.`);
  }
  if (!password && !passToken) {
    throw new Error(`Missing Xiaomi password/passToken. Set ${config.speaker.passwordEnv} or ${config.speaker.passTokenEnv}, or put password/passToken in speaker.secretFile.`);
  }
  return { userId, password, passToken };
}

async function readSecretFile(path: string): Promise<XiaomiCredentials> {
  if (!path.trim()) {
    return {};
  }
  const resolved = resolve(path);
  const raw = await readFile(resolved, "utf8");
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  return {
    userId: stringValue(parsed.userId),
    password: stringValue(parsed.password),
    passToken: stringValue(parsed.passToken),
  };
}

function buildLoginError(config: AppConfig, did: string): string {
  return [
    "Failed to initialize MiNA client through @mi-gpt/miot.",
    `Configured device selector: ${did || "(empty)"}.`,
    `Check ${config.speaker.userIdEnv}, ${config.speaker.passwordEnv}, ${config.speaker.passTokenEnv}, or speaker.secretFile.`,
    "If Xiaomi requires captcha/2FA, obtain a passToken and set it instead of relying on password login.",
    "If login succeeds but device lookup fails, run the devices smoke command with speaker.debug=true and update speaker.deviceId.",
  ].join(" ");
}

function mapMiNADevice(device: MiNADevice | undefined): SpeakerDevice {
  const did = device?.deviceID ?? device?.deviceId ?? device?.miotDID ?? device?.mac ?? device?.name ?? "unknown-mina-device";
  return {
    did,
    name: device?.alias || device?.name,
    hardware: device?.hardware,
    online: device?.presence ? device.presence === "online" : undefined,
    alias: device?.alias,
    deviceID: device?.deviceID,
    deviceId: device?.deviceId,
    miotDID: device?.miotDID,
    mac: device?.mac,
  };
}

function newestRecordTimestamp(records: MiNAConversationRecord[]): number | undefined {
  const timestamps = records
    .map((record) => record.time)
    .filter((time): time is number => typeof time === "number" && Number.isFinite(time));
  if (timestamps.length === 0) {
    return undefined;
  }
  return Math.max(...timestamps);
}

function deviceMatches(device: MiNADevice | undefined, did: string): boolean {
  if (!device || !did) {
    return false;
  }
  return [device.deviceID, device.deviceId, device.miotDID, device.name, device.alias, device.mac].includes(did);
}

function isUserTextConversation(record: MiNAConversationRecord): boolean {
  const answers = record.answers ?? [];
  if (answers.length === 0) {
    return true;
  }
  return answers.length === 1 && ["TTS", "LLM"].includes(answers[0]?.type ?? "");
}

function parseTimestampCursor(value: string | undefined): number | undefined {
  if (!value) {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function firstNonEmpty(...values: Array<string | undefined>): string | undefined {
  return values.find((value) => typeof value === "string" && value.trim().length > 0)?.trim();
}

function envValue(name: string): string | undefined {
  return name ? process.env[name] : undefined;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}
