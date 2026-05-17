import { createHash } from "node:crypto";
import type { ChannelStateStore } from "../state/store.ts";

export function hashText(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export class DedupeGuard {
  private readonly store: ChannelStateStore;

  constructor(store: ChannelStateStore) {
    this.store = store;
  }

  async hasSeen(eventId: string): Promise<boolean> {
    const state = await this.store.load();
    return state.processedEventIds.includes(eventId);
  }

  async markSeen(eventId: string, text: string): Promise<void> {
    const state = await this.store.load();
    const nextIds = [...state.processedEventIds.filter((id) => id !== eventId), eventId].slice(-state.maxProcessedEvents);
    await this.store.save({
      ...state,
      processedEventIds: nextIds,
      lastInputHash: hashText(text),
      updatedAtMs: Date.now(),
    });
  }
}
