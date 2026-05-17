import type { ChannelBridge } from "./bridge.ts";
import type { Logger } from "./logger.ts";

export class PollScheduler {
  private timer: NodeJS.Timeout | undefined;
  private cursor: { lastEventId?: string; lastTimestampMs?: number; initialized?: boolean } = {};
  private tickInFlight = false;
  private readonly bridge: ChannelBridge;
  private readonly intervalMs: number;
  private readonly logger: Logger;

  constructor(bridge: ChannelBridge, intervalMs: number, logger: Logger) {
    this.bridge = bridge;
    this.intervalMs = intervalMs;
    this.logger = logger;
  }

  start(): void {
    if (this.timer) {
      return;
    }
    void this.initializeCursor();
    this.timer = setInterval(() => {
      this.tick().catch((error) => {
        this.logger.error("poll tick failed", { error: error instanceof Error ? error.message : String(error) });
      });
    }, this.intervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  async tick(): Promise<void> {
    if (this.tickInFlight) {
      this.logger.debug("poll tick skipped because previous tick is still running");
      return;
    }
    this.tickInFlight = true;
    try {
      const initialized = await this.initializeCursor();
      if (!initialized) {
        return;
      }
      const result = await this.bridge.pollOnce(this.cursor);
      this.cursor = result.cursor;
      for (const item of result.results) {
        this.logger.info("poll handled input", item);
      }
    } finally {
      this.tickInFlight = false;
    }
  }

  private async initializeCursor(): Promise<boolean> {
    if (this.cursor.initialized) {
      return true;
    }
    try {
      this.cursor = await this.bridge.initializePollCursor();
      this.logger.info("poll cursor initialized", this.cursor);
      return Boolean(this.cursor.initialized);
    } catch (error) {
      this.logger.error("poll cursor initialization failed", { error: error instanceof Error ? error.message : String(error) });
      return false;
    }
  }
}
