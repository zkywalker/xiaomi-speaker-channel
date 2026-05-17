import test from "node:test";
import assert from "node:assert/strict";
import { extractReply, parseOpenClawOutput, toOpenClawSessionId } from "../src/adapters/backend/openclaw-cli.ts";

test("extractReply returns the last non-empty CLI line", () => {
  assert.equal(extractReply("\nthinking\nfinal answer\n"), "final answer");
});

test("parseOpenClawOutput reads JSON text fields", () => {
  assert.deepEqual(parseOpenClawOutput('{"text":"json answer","final":true}\n'), {
    text: "json answer",
    final: true,
  });
});

test("parseOpenClawOutput tolerates logs before JSON", () => {
  assert.equal(parseOpenClawOutput('log line\n{"result":{"reply":"nested answer"}}\n').text, "nested answer");
});

test("parseOpenClawOutput extracts pretty JSON after stderr-like logs", () => {
  const output = [
    "warning line",
    "{",
    '  "response": "pretty answer",',
    '  "final": true',
    "}",
  ].join("\n");
  assert.equal(parseOpenClawOutput(output).text, "pretty answer");
});

test("parseOpenClawOutput reads OpenClaw payload text", () => {
  const output = JSON.stringify({
    payloads: [{ text: "payload answer", mediaUrl: null }],
    meta: { finalAssistantVisibleText: "meta answer" },
  });
  assert.equal(parseOpenClawOutput(output).text, "payload answer");
});

test("parseOpenClawOutput ignores earlier log JSON-like blocks", () => {
  const output = [
    'log {"request":{"id":1}}',
    JSON.stringify({
      payloads: [{ text: "late payload", mediaUrl: null }],
      meta: { durationMs: 10 },
    }, null, 2),
  ].join("\n");
  assert.equal(parseOpenClawOutput(output).text, "late payload");
});

test("toOpenClawSessionId strips unsupported session key characters", () => {
  assert.equal(toOpenClawSessionId("speaker:Xiaomi 智能音箱 Pro:default"), "speaker-Xiaomi-Pro-default");
});
