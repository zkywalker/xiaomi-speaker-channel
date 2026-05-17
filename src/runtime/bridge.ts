import type { AgentBackendAdapter } from "../adapters/backend/types.ts";
import type { SpeakerAdapter } from "../adapters/speaker/types.ts";
import type { AppConfig } from "../config/schema.ts";
import { DedupeGuard } from "../channel/dedupe.ts";
import { matchTrigger } from "../channel/trigger.ts";
import { SessionManager } from "../channel/session.ts";
import { buildManualTextEvent, type SpeakerInputTextEvent } from "../channel/events.ts";
import { planSpeakActions } from "../channel/output-planner.ts";
import type { ChannelStateStore } from "../state/store.ts";
import { defaultCapabilities, mergeCapabilities } from "../channel/capabilities.ts";
import type { Logger } from "./logger.ts";
import type { InputCursor } from "../adapters/speaker/types.ts";

export interface BridgeResult {
  handled: boolean;
  ignored?: boolean;
  reason?: string;
  replyText?: string;
  spokenSegments: number;
}

export class ChannelBridge {
  private readonly dedupe: DedupeGuard;
  private readonly sessions: SessionManager;
  private readonly deps: {
    config: AppConfig;
    speaker: SpeakerAdapter;
    backend: AgentBackendAdapter;
    stateStore: ChannelStateStore;
    logger: Logger;
  };

  constructor(deps: {
    config: AppConfig;
    speaker: SpeakerAdapter;
    backend: AgentBackendAdapter;
    stateStore: ChannelStateStore;
    logger: Logger;
  }) {
    this.deps = deps;
    this.dedupe = new DedupeGuard(deps.stateStore);
    this.sessions = new SessionManager(deps.config.channel.sessionTtlSeconds);
  }

  async handleManualText(text: string, eventId = `manual:${Date.now()}`): Promise<BridgeResult> {
    const devices = await this.deps.speaker.listDevices();
    const device = devices.find((item) => {
      return [item.did, item.deviceID, item.deviceId, item.miotDID, item.name, item.alias, item.mac].includes(this.deps.config.speaker.deviceId);
    }) ?? devices[0];
    if (!device) {
      return { handled: false, reason: "no speaker device available", spokenSegments: 0 };
    }
    const trigger = matchTrigger(text, this.deps.config.channel.triggerPrefixes);
    const session = this.sessions.resolve(device);
    const capabilities = mergeCapabilities(defaultCapabilities, await this.deps.speaker.getCapabilities(device.did));
    const event = buildManualTextEvent({
      eventId,
      text,
      device,
      trigger: trigger.match,
      normalizedText: trigger.normalizedText,
      session,
      capabilities,
    });
    return this.handleTextEvent(event);
  }

  async handleTextEvent(event: SpeakerInputTextEvent): Promise<BridgeResult> {
    if (await this.dedupe.hasSeen(event.eventId)) {
      this.deps.logger.debug("duplicate input ignored", { eventId: event.eventId });
      return { handled: false, ignored: true, reason: "duplicate event", spokenSegments: 0 };
    }

    if (!event.trigger.matched && this.deps.config.channel.ignoreUnmatched) {
      await this.dedupe.markSeen(event.eventId, event.text);
      this.deps.logger.debug("unmatched input ignored", { eventId: event.eventId });
      return { handled: false, ignored: true, reason: "trigger not matched", spokenSegments: 0 };
    }

    const prompt = event.trigger.matched ? event.normalizedText : event.text;
    if (!prompt) {
      await this.dedupe.markSeen(event.eventId, event.text);
      return { handled: false, ignored: true, reason: "empty prompt after trigger", spokenSegments: 0 };
    }

    await this.dedupe.markSeen(event.eventId, event.text);
    const output = await this.deps.backend.send({
      sessionKey: event.session.key,
      text: prompt,
      source: "xiaomi-speaker",
      deviceId: event.device.did,
      metadata: {
        eventId: event.eventId,
        trigger: event.trigger,
        source: event.source,
        capabilities: event.capabilities,
      },
    });

    const replyText = output.text?.trim() ?? "";
    if (!replyText) {
      return { handled: true, reason: "backend returned no text", replyText, spokenSegments: 0 };
    }

    const actions = planSpeakActions({
      text: replyText,
      device: event.device,
      maxReplyChars: this.deps.config.channel.maxReplyChars,
      maxSegmentChars: this.deps.config.channel.maxTtsSegmentChars,
    });
    for (const action of actions) {
      const result = await this.deps.speaker.speakText(action);
      if (!result.ok) {
        this.deps.logger.warn("speaker TTS action failed", { actionId: action.actionId, message: result.message, unsupported: result.unsupported });
      }
    }
    return { handled: true, replyText, spokenSegments: actions.length };
  }

  async pollOnce(cursor: InputCursor = { initialized: true }): Promise<{ cursor: InputCursor; results: BridgeResult[] }> {
    const result = await this.deps.speaker.pollInputs(cursor);
    const results: BridgeResult[] = [];
    for (const event of result.events) {
      if (event.type === "speaker.input.text") {
        results.push(await this.handleTextEvent(event));
      }
    }
    return { cursor: result.cursor, results };
  }

  async initializePollCursor(): Promise<InputCursor> {
    return (await this.deps.speaker.pollInputs({ initialized: false })).cursor;
  }
}
