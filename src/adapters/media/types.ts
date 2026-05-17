import type { ActionResult } from "../../channel/actions.ts";

export interface MediaItem {
  id: string;
  title: string;
  url?: string;
  artist?: string;
}

export interface MediaAdapter {
  id: string;
  search(query: string): Promise<MediaItem[]>;
  play(deviceId: string, item: MediaItem): Promise<ActionResult>;
  control(deviceId: string, command: "stop" | "pause" | "resume" | "next" | "previous"): Promise<ActionResult>;
}

