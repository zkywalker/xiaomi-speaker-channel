import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { defaultState, type ChannelState, type ChannelStateStore } from "./store.ts";

export class FileStateStore implements ChannelStateStore {
  private readonly path: string;

  constructor(path: string) {
    this.path = path;
  }

  async load(): Promise<ChannelState> {
    try {
      const raw = await readFile(this.path, "utf8");
      const parsed = JSON.parse(raw) as Partial<ChannelState>;
      return {
        ...defaultState(),
        ...parsed,
        processedEventIds: Array.isArray(parsed.processedEventIds) ? parsed.processedEventIds : [],
      };
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? String((error as { code: unknown }).code) : "";
      if (code === "ENOENT") {
        return defaultState();
      }
      throw error;
    }
  }

  async save(state: ChannelState): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true });
    const tempPath = `${this.path}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tempPath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
    await rename(tempPath, this.path);
  }
}
