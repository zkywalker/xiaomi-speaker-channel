import type { SpeakAction } from "./actions.ts";
import type { SpeakerDeviceRef } from "./events.ts";

export function truncateReply(text: string, maxChars: number): string {
  if (text.length <= maxChars) {
    return text;
  }
  return `${text.slice(0, Math.max(0, maxChars - 1)).trim()}…`;
}

export function splitForTts(text: string, maxSegmentChars: number): string[] {
  const clean = text.trim();
  if (!clean) {
    return [];
  }
  if (clean.length <= maxSegmentChars) {
    return [clean];
  }

  const chunks: string[] = [];
  let buffer = "";
  const parts = clean.split(/(?<=[。！？!?；;])\s*/u);
  for (const part of parts) {
    if (!part) {
      continue;
    }
    if ((buffer + part).length <= maxSegmentChars) {
      buffer += part;
      continue;
    }
    if (buffer) {
      chunks.push(buffer.trim());
      buffer = "";
    }
    if (part.length <= maxSegmentChars) {
      buffer = part;
      continue;
    }
    for (let i = 0; i < part.length; i += maxSegmentChars) {
      chunks.push(part.slice(i, i + maxSegmentChars).trim());
    }
  }
  if (buffer) {
    chunks.push(buffer.trim());
  }
  return chunks.filter(Boolean);
}

export function planSpeakActions(params: {
  text: string;
  device: SpeakerDeviceRef;
  maxReplyChars: number;
  maxSegmentChars: number;
}): SpeakAction[] {
  const truncated = truncateReply(params.text, params.maxReplyChars);
  const segments = splitForTts(truncated, params.maxSegmentChars);
  return segments.map((segmentText, index) => ({
    type: "speaker.output.speak",
    actionId: `speak:${Date.now()}:${index}`,
    device: params.device,
    text: segmentText,
    segment: { index, total: segments.length, mode: segmentText.length >= params.maxSegmentChars ? "length" : "sentence" },
    interrupt: { tryAbortXiaoai: true, stopPreviousChannelAudio: true },
  }));
}

