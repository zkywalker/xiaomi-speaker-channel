import { createServer } from "node:http";
import type { ChannelBridge } from "./bridge.ts";
import type { AppConfig } from "../config/schema.ts";
import type { Logger } from "./logger.ts";

export function startHttpServer(params: { config: AppConfig; bridge: ChannelBridge; logger: Logger }) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", `http://${params.config.server.host}`);
      if (req.method === "GET" && url.pathname === "/health") {
        return sendJson(res, 200, { ok: true, service: "xiaomi-speaker-channel" });
      }
      if (req.method === "POST" && url.pathname === "/input") {
        const body = await readJson(req);
        const input = validateManualInputBody(body);
        if (!input.ok) {
          return sendJson(res, 400, { ok: false, error: input.error });
        }
        const result = await params.bridge.handleManualText(input.text, input.eventId);
        return sendJson(res, 200, result);
      }
      return sendJson(res, 404, { ok: false, error: "not found" });
    } catch (error) {
      params.logger.error("http handler failed", { error: error instanceof Error ? error.message : String(error) });
      return sendJson(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  });

  server.listen(params.config.server.port, params.config.server.host, () => {
    params.logger.info("server listening", { host: params.config.server.host, port: params.config.server.port });
  });
  return server;
}

function sendJson(res: { statusCode: number; setHeader(name: string, value: string): void; end(body: string): void }, statusCode: number, body: unknown) {
  res.statusCode = statusCode;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.end(`${JSON.stringify(body)}\n`);
}

async function readJson(req: NodeJS.ReadableStream): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  const maxBytes = 64 * 1024;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    bytes += buffer.byteLength;
    if (bytes > maxBytes) {
      throw new Error(`request body exceeds ${maxBytes} bytes`);
    }
    chunks.push(buffer);
  }
  if (chunks.length === 0) {
    return {};
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export function validateManualInputBody(body: Record<string, unknown>): { ok: true; text: string; eventId?: string } | { ok: false; error: string } {
  if (typeof body.text !== "string" || body.text.trim().length === 0) {
    return { ok: false, error: "body.text must be a non-empty string" };
  }
  if (body.eventId !== undefined && (typeof body.eventId !== "string" || body.eventId.trim().length === 0)) {
    return { ok: false, error: "body.eventId must be a non-empty string when provided" };
  }
  return {
    ok: true,
    text: body.text,
    eventId: typeof body.eventId === "string" ? body.eventId : undefined,
  };
}
