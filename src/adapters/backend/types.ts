export interface AgentBackendInput {
  sessionKey: string;
  text: string;
  source: "xiaomi-speaker";
  deviceId: string;
  metadata?: Record<string, unknown>;
}

export interface AgentBackendOutput {
  text?: string;
  media?: Array<{ type: "audio_url"; url: string; title?: string }>;
  actions?: unknown[];
  final: boolean;
}

export interface AgentBackendAdapter {
  id: string;
  send(input: AgentBackendInput): Promise<AgentBackendOutput>;
  abort?(sessionKey: string): Promise<void>;
}

