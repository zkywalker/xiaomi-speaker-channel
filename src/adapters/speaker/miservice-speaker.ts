import {
  unsupportedAction,
  type CapabilityProbeAction,
  type DeviceListAction,
  type PlaybackControlAction,
  type PlayAudioUrlAction,
  type SpeakAction,
  type StatusQueryAction,
  type VolumeAction,
} from "../../channel/actions.ts";
import { defaultCapabilities, type SpeakerCapabilities } from "../../channel/capabilities.ts";
import type { InputCursor, PollInputResult, SpeakerAdapter, SpeakerDevice, SpeakerStatus } from "./types.ts";

export class MiserviceSpeakerAdapter implements SpeakerAdapter {
  readonly id = "miservice-stub";

  async listDevices(): Promise<SpeakerDevice[]> {
    throw new Error("miservice speaker is a fallback stub. Manual probes: `micli list`, `micli spec <did>`, and TTS command via MiService/miservice.");
  }

  async getCapabilities(): Promise<SpeakerCapabilities> {
    return { ...defaultCapabilities, tts: "needs_test", deviceList: "needs_test", capabilityProbe: "needs_test" };
  }

  async pollInputs(_cursor: InputCursor): Promise<PollInputResult> {
    throw new Error("miservice pollInputs is not implemented. Use xiaogpt/miservice_fork spike to verify XiaoAI conversation records.");
  }

  async speakText(action: SpeakAction) {
    return unsupportedAction(action, "miservice speakText is a TODO stub; verify micli TTS command first.");
  }

  async playAudioUrl(action: PlayAudioUrlAction) {
    return unsupportedAction(action, "miservice playAudioUrl is a TODO stub.");
  }

  async controlPlayback(action: PlaybackControlAction) {
    return unsupportedAction(action, "miservice controlPlayback is a TODO stub.");
  }

  async setVolume(action: VolumeAction) {
    return unsupportedAction(action, "miservice setVolume is a TODO stub.");
  }

  async getStatus(deviceId: string): Promise<SpeakerStatus> {
    return { device: { did: deviceId }, online: false, playback: "unknown", capabilities: await this.getCapabilities(deviceId) };
  }

  async queryStatus(action: StatusQueryAction) {
    return unsupportedAction(action, "miservice queryStatus is a TODO stub.");
  }

  async listDevicesAction(action: DeviceListAction) {
    return unsupportedAction(action, "miservice listDevicesAction is a TODO stub.");
  }

  async probeCapabilities(action: CapabilityProbeAction) {
    return unsupportedAction(action, "miservice probeCapabilities is a TODO stub.");
  }
}
