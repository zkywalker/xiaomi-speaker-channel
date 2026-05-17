import type { SpeakerDeviceRef } from "./events.ts";

export type ChannelOutputAction =
  | SpeakAction
  | PlayAudioUrlAction
  | PlaybackControlAction
  | VolumeAction
  | StatusQueryAction
  | DeviceListAction
  | CapabilityProbeAction;

export interface SpeakAction {
  type: "speaker.output.speak";
  actionId: string;
  device: SpeakerDeviceRef;
  text: string;
  segment?: { index: number; total: number; mode: "sentence" | "length" };
  interrupt?: { tryAbortXiaoai: boolean; stopPreviousChannelAudio: boolean };
}

export interface PlayAudioUrlAction {
  type: "speaker.output.play_audio_url";
  actionId: string;
  device: SpeakerDeviceRef;
  url: string;
  title?: string;
  source?: "agent" | "xiaomusic" | "manual";
  expiresAtMs?: number;
}

export interface PlaybackControlAction {
  type: "speaker.output.control";
  actionId: string;
  device: SpeakerDeviceRef;
  command: "stop" | "pause" | "resume" | "next" | "previous" | "abort_xiaoai";
  args?: Record<string, unknown>;
}

export interface VolumeAction {
  type: "speaker.output.volume";
  actionId: string;
  device: SpeakerDeviceRef;
  operation: "get" | "set";
  value?: number;
}

export interface StatusQueryAction {
  type: "speaker.output.status_query";
  actionId: string;
  device: SpeakerDeviceRef;
  fields: Array<"playback" | "volume" | "online" | "capabilities">;
}

export interface DeviceListAction {
  type: "speaker.output.device_list";
  actionId: string;
  filter?: { speakerOnly?: boolean };
}

export interface CapabilityProbeAction {
  type: "speaker.output.capability_probe";
  actionId: string;
  device: SpeakerDeviceRef;
  capabilities: string[];
}

export interface ActionResult {
  ok: boolean;
  actionId: string;
  message?: string;
  unsupported?: boolean;
  metadata?: Record<string, unknown>;
}

export function unsupportedAction(action: ChannelOutputAction, message = "Action is not supported by this adapter"): ActionResult {
  return { ok: false, actionId: action.actionId, unsupported: true, message };
}

