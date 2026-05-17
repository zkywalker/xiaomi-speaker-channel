import type { SpeakerDeviceRef, ChannelSessionRef } from "./events.ts";

export interface SessionRecord {
  key: string;
  deviceId: string;
  updatedAtMs: number;
  expiresAtMs: number;
}

export class SessionManager {
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly ttlSeconds: number;
  private readonly now: () => number;

  constructor(ttlSeconds: number, now: () => number = () => Date.now()) {
    this.ttlSeconds = ttlSeconds;
    this.now = now;
  }

  resolve(device: SpeakerDeviceRef): ChannelSessionRef {
    const deviceId = device.did;
    const key = `speaker:${deviceId}:default`;
    const updatedAtMs = this.now();
    this.sessions.set(key, {
      key,
      deviceId,
      updatedAtMs,
      expiresAtMs: updatedAtMs + this.ttlSeconds * 1000,
    });
    return { key, ttlSeconds: this.ttlSeconds };
  }

  isActive(sessionKey: string): boolean {
    const record = this.sessions.get(sessionKey);
    return Boolean(record && record.expiresAtMs > this.now());
  }

  pruneExpired(): void {
    const now = this.now();
    for (const [key, record] of this.sessions.entries()) {
      if (record.expiresAtMs <= now) {
        this.sessions.delete(key);
      }
    }
  }
}
