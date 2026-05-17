import type { SpeakerCapabilities } from "./capabilities.ts";

export interface SpeakerDeviceRef {
  did: string;
  name?: string;
  hardware?: string;
  room?: string;
}

export interface TriggerMatch {
  matched: boolean;
  prefix?: string;
  mode: "explicit_prefix" | "none" | "command";
}

export interface ChannelSessionRef {
  key: string;
  ttlSeconds: number;
}

export interface SpeakerInputTextEvent {
  type: "speaker.input.text";
  eventId: string;
  device: SpeakerDeviceRef;
  source: {
    kind: "mina_conversation" | "migpt_next" | "miservice" | "manual" | "local_client" | "fake";
    rawId?: string;
    timestampMs: number;
  };
  text: string;
  normalizedText: string;
  trigger: TriggerMatch;
  session: ChannelSessionRef;
  capabilities: SpeakerCapabilities;
}

export interface SpeakerInputCommandEvent {
  type: "speaker.input.command";
  eventId: string;
  command: "stop" | "pause" | "resume" | "next" | "previous" | "reset_session";
  text: string;
  device: SpeakerDeviceRef;
  target: "channel" | "speaker";
}

export interface SpeakerInputMediaQueryEvent {
  type: "speaker.input.media_query";
  eventId: string;
  query: string;
  intent: "play_music" | "search_music";
  sourceText: string;
  device: SpeakerDeviceRef;
}

export type ChannelInputEvent =
  | SpeakerInputTextEvent
  | SpeakerInputCommandEvent
  | SpeakerInputMediaQueryEvent;

export function buildManualTextEvent(params: {
  eventId: string;
  text: string;
  device: SpeakerDeviceRef;
  trigger: TriggerMatch;
  normalizedText: string;
  session: ChannelSessionRef;
  capabilities: SpeakerCapabilities;
  timestampMs?: number;
}): SpeakerInputTextEvent {
  return {
    type: "speaker.input.text",
    eventId: params.eventId,
    device: params.device,
    source: {
      kind: "manual",
      rawId: params.eventId,
      timestampMs: params.timestampMs ?? Date.now(),
    },
    text: params.text,
    normalizedText: params.normalizedText,
    trigger: params.trigger,
    session: params.session,
    capabilities: params.capabilities,
  };
}

