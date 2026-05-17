import type { AgentBackendAdapter, AgentBackendInput, AgentBackendOutput } from "./types.ts";

export class EchoBackendAdapter implements AgentBackendAdapter {
  readonly id = "echo";

  async send(input: AgentBackendInput): Promise<AgentBackendOutput> {
    return {
      text: `Echo: ${input.text}`,
      final: true,
    };
  }
}

