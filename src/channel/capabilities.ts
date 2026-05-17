export type CapabilityValue = true | false | "best_effort" | "needs_test" | "disabled";

export interface SpeakerCapabilities {
  inputText: CapabilityValue | "polling";
  inputAudioStream: CapabilityValue;
  tts: CapabilityValue;
  playAudioUrl: CapabilityValue;
  controlPlayback: CapabilityValue;
  volume: CapabilityValue;
  statusQuery: CapabilityValue;
  deviceList: CapabilityValue;
  capabilityProbe: CapabilityValue;
  abortXiaoai: CapabilityValue;
  continuousDialogue: CapabilityValue;
  streamingSpeak: CapabilityValue;
  localMedia: CapabilityValue | "optional" | "via_xiaomusic";
}

export const defaultCapabilities: SpeakerCapabilities = {
  inputText: "polling",
  inputAudioStream: false,
  tts: "needs_test",
  playAudioUrl: "disabled",
  controlPlayback: "disabled",
  volume: "disabled",
  statusQuery: "disabled",
  deviceList: true,
  capabilityProbe: true,
  abortXiaoai: "best_effort",
  continuousDialogue: "best_effort",
  streamingSpeak: false,
  localMedia: "disabled",
};

export function mergeCapabilities(
  base: SpeakerCapabilities,
  override: Partial<SpeakerCapabilities>,
): SpeakerCapabilities {
  return { ...base, ...override };
}

export function isCapabilityEnabled(value: CapabilityValue | "polling" | "optional" | "via_xiaomusic"): boolean {
  return value === true || value === "best_effort" || value === "needs_test" || value === "polling" || value === "optional" || value === "via_xiaomusic";
}

