import type {
  ActionResult,
  CapabilityProbeAction,
  DeviceListAction,
  PlaybackControlAction,
  PlayAudioUrlAction,
  SpeakAction,
  StatusQueryAction,
  VolumeAction,
} from "../../channel/actions.ts";
import type { SpeakerCapabilities } from "../../channel/capabilities.ts";
import type { ChannelInputEvent, SpeakerDeviceRef } from "../../channel/events.ts";

export interface SpeakerDevice extends SpeakerDeviceRef {
  online?: boolean;
  alias?: string;
  deviceID?: string;
  deviceId?: string;
  miotDID?: string;
  mac?: string;
  model?: string;
}

export interface InputCursor {
  lastEventId?: string;
  lastTimestampMs?: number;
  initialized?: boolean;
}

export interface PollInputResult {
  events: ChannelInputEvent[];
  cursor: InputCursor;
}

export interface SpeakerStatus {
  device: SpeakerDeviceRef;
  online: boolean;
  playback?: "idle" | "playing" | "paused" | "unknown";
  volume?: number;
  capabilities?: SpeakerCapabilities;
}

export interface SpeakerAdapter {
  id: string;
  listDevices(): Promise<SpeakerDevice[]>;
  getCapabilities(deviceId: string): Promise<SpeakerCapabilities>;
  pollInputs(cursor: InputCursor): Promise<PollInputResult>;
  speakText(action: SpeakAction): Promise<ActionResult>;
  playAudioUrl(action: PlayAudioUrlAction): Promise<ActionResult>;
  controlPlayback(action: PlaybackControlAction): Promise<ActionResult>;
  setVolume(action: VolumeAction): Promise<ActionResult>;
  getStatus(deviceId: string): Promise<SpeakerStatus>;
  queryStatus?(action: StatusQueryAction): Promise<ActionResult>;
  listDevicesAction?(action: DeviceListAction): Promise<ActionResult>;
  probeCapabilities?(action: CapabilityProbeAction): Promise<ActionResult>;
}
