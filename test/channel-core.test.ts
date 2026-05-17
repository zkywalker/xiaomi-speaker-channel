import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { matchTrigger } from "../src/channel/trigger.ts";
import { splitForTts, truncateReply } from "../src/channel/output-planner.ts";
import { SessionManager } from "../src/channel/session.ts";
import { FileStateStore } from "../src/state/file-store.ts";
import { DedupeGuard } from "../src/channel/dedupe.ts";
import { defaultConfig, validateConfig } from "../src/config/schema.ts";
import { loadConfig } from "../src/config/load.ts";

test("matchTrigger strips explicit prefixes", () => {
  const result = matchTrigger("问 OpenClaw 今天做什么", ["问 OpenClaw", "电脑助手"]);
  assert.equal(result.match.matched, true);
  assert.equal(result.match.prefix, "问 OpenClaw");
  assert.equal(result.normalizedText, "今天做什么");
});

test("matchTrigger reports unmatched text", () => {
  const result = matchTrigger("打开客厅灯", ["问 OpenClaw"]);
  assert.equal(result.match.matched, false);
  assert.equal(result.normalizedText, "打开客厅灯");
});

test("splitForTts splits on sentence boundaries and length", () => {
  assert.deepEqual(splitForTts("第一句。第二句。", 5), ["第一句。", "第二句。"]);
  assert.deepEqual(splitForTts("abcdefghijkl", 5), ["abcde", "fghij", "kl"]);
});

test("truncateReply preserves short text and truncates long text", () => {
  assert.equal(truncateReply("hello", 10), "hello");
  assert.equal(truncateReply("hello world", 8), "hello w…");
});

test("SessionManager keeps session active until TTL", () => {
  let now = 1000;
  const manager = new SessionManager(1, () => now);
  const session = manager.resolve({ did: "speaker-1" });
  assert.equal(session.key, "speaker:speaker-1:default");
  assert.equal(manager.isActive(session.key), true);
  now = 2500;
  assert.equal(manager.isActive(session.key), false);
});

test("DedupeGuard persists processed event ids", async () => {
  const dir = await mkdtemp(join(tmpdir(), "xsc-"));
  try {
    const store = new FileStateStore(join(dir, "state.json"));
    const guard = new DedupeGuard(store);
    assert.equal(await guard.hasSeen("e1"), false);
    await guard.markSeen("e1", "hello");
    assert.equal(await guard.hasSeen("e1"), true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("validateConfig rejects invalid adapter choices and unsafe timing", () => {
  const config = {
    ...defaultConfig,
    speaker: { ...defaultConfig.speaker, adapter: "bad-adapter", pollIntervalMs: 0 },
  };
  const errors = validateConfig(config);
  assert.match(errors.join("\n"), /speaker\.adapter/);
  assert.match(errors.join("\n"), /speaker\.pollIntervalMs/);
});

test("loadConfig reports malformed raw config sections", async () => {
  const dir = await mkdtemp(join(tmpdir(), "xsc-config-"));
  try {
    const path = join(dir, "bad.json");
    await writeFile(path, "{\"speaker\":false}\n", "utf8");
    await assert.rejects(() => loadConfig(path), /speaker must be a JSON object/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
