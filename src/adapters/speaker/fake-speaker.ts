import type { ChannelInputEvent } from "../../channel/events.ts";
import { defaultCapabilities, type SpeakerCapabilities } from "../../channel/capabilities.ts";
import type { ActionResult, CapabilityProbeAction, DeviceListAction, PlaybackControlAction, PlayAudioUrlAction, SpeakAction, StatusQueryAction, VolumeAction } from "../../channel/actions.ts";
import { unsupportedAction } from "../../channel/actions.ts";
import type { InputCursor, PollInputResult, SpeakerAdapter, SpeakerDevice, SpeakerStatus } from "./types.ts";

export class FakeSpeakerAdapter implements SpeakerAdapter {
  readonly id = "fake";
  readonly spoken: SpeakAction[] = [];
  private readonly device: SpeakerDevice;
  private readonly events: ChannelInputEvent[];

  constructor(params: { deviceId?: string; inputs?: ChannelInputEvent[] } = {}) {
    this.device = {
      did: params.deviceId ?? "fake-speaker-1",
      name: "Fake Xiaomi Speaker",
      hardware: "FAKE",
      room: "test",
      online: true,
    };
    this.events = params.inputs ?? [];
  }

  async listDevices(): Promise<SpeakerDevice[]> {
    return [this.device];
  }

  async getCapabilities(): Promise<SpeakerCapabilities> {
    return {
      ...defaultCapabilities,
      tts: true,
      playAudioUrl: "disabled",
      controlPlayback: "disabled",
      volume: "disabled",
      statusQuery: true,
      deviceList: true,
      capabilityProbe: true,
    };
  }

  async pollInputs(cursor: InputCursor): Promise<PollInputResult> {
    const start = cursor.lastEventId ? this.events.findIndex((event) => event.eventId === cursor.lastEventId) + 1 : 0;
    const next = this.events.slice(Math.max(0, start), Math.max(0, start) + 1);
    return {
      events: next,
      cursor: { lastEventId: next.at(-1)?.eventId ?? cursor.lastEventId, initialized: true },
    };
  }

  async speakText(action: SpeakAction): Promise<ActionResult> {
    this.spoken.push(action);
    return { ok: true, actionId: action.actionId, message: `fake spoke: ${action.text}` };
  }

  async playAudioUrl(action: PlayAudioUrlAction): Promise<ActionResult> {
    return unsupportedAction(action, "fake speaker playAudioUrl is disabled by default");
  }

  async controlPlayback(action: PlaybackControlAction): Promise<ActionResult> {
    return unsupportedAction(action, "fake speaker controlPlayback is disabled by default");
  }

  async setVolume(action: VolumeAction): Promise<ActionResult> {
    return unsupportedAction(action, "fake speaker setVolume is disabled by default");
  }

  async getStatus(deviceId: string): Promise<SpeakerStatus> {
    return {
      device: { ...this.device, did: deviceId || this.device.did },
      online: true,
      playback: "idle",
      volume: undefined,
      capabilities: await this.getCapabilities(this.device.did),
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
}
