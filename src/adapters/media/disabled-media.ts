import type { ActionResult } from "../../channel/actions.ts";
import type { MediaAdapter, MediaItem } from "./types.ts";

export class DisabledMediaAdapter implements MediaAdapter {
  readonly id = "disabled-media";

  async search(_query: string): Promise<MediaItem[]> {
    return [];
  }

  async play(_deviceId: string, item: MediaItem): Promise<ActionResult> {
    return { ok: false, actionId: `media:${item.id}`, unsupported: true, message: "Media adapter is disabled" };
  }

  async control(deviceId: string, command: "stop" | "pause" | "resume" | "next" | "previous"): Promise<ActionResult> {
    return { ok: false, actionId: `media:${deviceId}:${command}`, unsupported: true, message: "Media adapter is disabled" };
  }
}

