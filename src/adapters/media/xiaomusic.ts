import type { ActionResult } from "../../channel/actions.ts";
import type { MediaAdapter, MediaItem } from "./types.ts";

export class XiaomusicMediaAdapter implements MediaAdapter {
  readonly id = "xiaomusic-stub";
  private readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  async search(_query: string): Promise<MediaItem[]> {
    throw new Error(`xiaomusic adapter is a TODO stub. Probe xiaomusic API at ${this.baseUrl} before enabling.`);
  }

  async play(_deviceId: string, item: MediaItem): Promise<ActionResult> {
    return { ok: false, actionId: `xiaomusic:${item.id}`, unsupported: true, message: "xiaomusic play is not implemented in MVP" };
  }

  async control(deviceId: string, command: "stop" | "pause" | "resume" | "next" | "previous"): Promise<ActionResult> {
    return { ok: false, actionId: `xiaomusic:${deviceId}:${command}`, unsupported: true, message: "xiaomusic control is not implemented in MVP" };
  }
}
