import { spawn } from "node:child_process";
import type { AgentBackendAdapter, AgentBackendInput, AgentBackendOutput } from "./types.ts";

export interface OpenClawCliOptions {
  command: string;
  agent?: string;
  timeoutMs: number;
}

export class OpenClawCliBackendAdapter implements AgentBackendAdapter {
  readonly id = "openclaw-cli";
  private readonly options: OpenClawCliOptions;

  constructor(options: OpenClawCliOptions) {
    this.options = options;
  }

  async send(input: AgentBackendInput): Promise<AgentBackendOutput> {
    const args = [
      "agent",
      "--message",
      input.text,
      "--json",
      "--session-id",
      toOpenClawSessionId(input.sessionKey),
      "--timeout",
      String(Math.max(1, Math.ceil(this.options.timeoutMs / 1000))),
    ];
    if (this.options.agent) {
      args.push("--agent", this.options.agent);
    }
    const { stdout } = await runCommand(this.options.command, args, this.options.timeoutMs);
    return parseOpenClawOutput(stdout);
  }
}

interface RunResult {
  stdout: string;
  stderr: string;
}

function runCommand(command: string, args: string[], timeoutMs: number): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      child.kill("SIGTERM");
      reject(new Error(`OpenClaw CLI timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", (error) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      reject(new Error(`Failed to start OpenClaw CLI command ${JSON.stringify(command)}: ${error.message}`));
    });
    child.on("close", (code) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(`OpenClaw CLI exited with code ${code}: ${stderr.trim() || stdout.trim() || "(no output)"}`));
      } else {
        resolve({ stdout, stderr });
      }
    });
  });
}

export function extractReply(stdout: string): string {
  const parsed = parseOpenClawJson(stdout);
  if (parsed.text) {
    return parsed.text;
  }
  const lines = stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length === 0) {
    return "";
  }
  return lines.at(-1) ?? "";
}

export function parseOpenClawOutput(stdout: string): AgentBackendOutput {
  const parsed = parseOpenClawJson(stdout);
  if (parsed.text || parsed.media || parsed.actions) {
    return compactOutput(parsed);
  }
  return { text: extractReplyFromPlainText(stdout), final: true };
}

function parseOpenClawJson(stdout: string): Partial<AgentBackendOutput> {
  const trimmed = stdout.trim();
  if (!trimmed) {
    return {};
  }

  for (const candidate of jsonCandidates(trimmed)) {
    const parsed = tryParseJson(candidate);
    if (parsed) {
      const coerced = coerceOpenClawJson(parsed);
      if (coerced.text || coerced.media || coerced.actions) {
        return coerced;
      }
    }
  }
  return {};
}

function* jsonCandidates(stdout: string): Generator<string> {
  yield stdout;
  for (const block of extractJsonBlocks(stdout).reverse()) {
    yield block;
  }
  const objectCandidate = betweenOuter(stdout, "{", "}");
  if (objectCandidate) {
    yield objectCandidate;
  }
  const arrayCandidate = betweenOuter(stdout, "[", "]");
  if (arrayCandidate) {
    yield arrayCandidate;
  }
  for (const line of stdout.split(/\r?\n/).map((item) => item.trim()).filter(Boolean).reverse()) {
    if (line.startsWith("{") || line.startsWith("[")) {
      yield line;
    }
  }
}

function extractJsonBlocks(value: string): string[] {
  const blocks: string[] = [];
  for (let i = 0; i < value.length; i++) {
    const char = value[i];
    if (char !== "{" && char !== "[") {
      continue;
    }
    const end = findJsonBlockEnd(value, i);
    if (end !== -1) {
      blocks.push(value.slice(i, end + 1));
    }
  }
  return blocks;
}

function findJsonBlockEnd(value: string, startIndex: number): number {
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  for (let i = startIndex; i < value.length; i++) {
    const char = value[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (char === "\\") {
      escaped = inString;
      continue;
    }
    if (char === "\"") {
      inString = !inString;
      continue;
    }
    if (inString) {
      continue;
    }
    if (char === "{") {
      stack.push("}");
    } else if (char === "[") {
      stack.push("]");
    } else if (char === "}" || char === "]") {
      const expected = stack.pop();
      if (expected !== char) {
        return -1;
      }
      if (stack.length === 0) {
        return i;
      }
    }
  }
  return -1;
}

function betweenOuter(value: string, start: string, end: string): string | undefined {
  const startIndex = value.indexOf(start);
  const endIndex = value.lastIndexOf(end);
  if (startIndex === -1 || endIndex === -1 || endIndex <= startIndex) {
    return undefined;
  }
  return value.slice(startIndex, endIndex + 1);
}

function tryParseJson(value: string): unknown | undefined {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function coerceOpenClawJson(value: unknown): Partial<AgentBackendOutput> {
  if (!isRecord(value)) {
    return {};
  }
  const text = firstString(
    firstPayloadText(value.payloads),
    value.text,
    value.reply,
    value.response,
    value.output,
    value.message,
    value.content,
    isRecord(value.result) ? value.result.text : undefined,
    isRecord(value.result) ? value.result.reply : undefined,
    isRecord(value.final) ? value.final.text : undefined,
    isRecord(value.meta) ? value.meta.finalAssistantVisibleText : undefined,
    isRecord(value.meta) ? value.meta.finalAssistantRawText : undefined,
  );
  return {
    text,
    media: Array.isArray(value.media) ? value.media as AgentBackendOutput["media"] : undefined,
    actions: Array.isArray(value.actions) ? value.actions : undefined,
    final: typeof value.final === "boolean" ? value.final : true,
  };
}

function compactOutput(value: Partial<AgentBackendOutput>): AgentBackendOutput {
  const output: AgentBackendOutput = { final: value.final ?? true };
  if (value.text !== undefined) {
    output.text = value.text;
  }
  if (value.media !== undefined) {
    output.media = value.media;
  }
  if (value.actions !== undefined) {
    output.actions = value.actions;
  }
  return output;
}

function extractReplyFromPlainText(stdout: string): string {
  const lines = stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return lines.at(-1) ?? "";
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return undefined;
}

function firstPayloadText(value: unknown): string | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  for (const item of value) {
    if (isRecord(item)) {
      const text = firstString(item.text, item.content, item.message);
      if (text) {
        return text;
      }
    }
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function toOpenClawSessionId(sessionKey: string): string {
  const normalized = sessionKey
    .normalize("NFKD")
    .replace(/[^\w.-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96);
  return normalized || `xsc-${Date.now()}`;
}
