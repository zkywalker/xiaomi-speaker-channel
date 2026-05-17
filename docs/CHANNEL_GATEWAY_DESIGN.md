# Xiaomi Speaker Channel Gateway Design

This document is the canonical design brief for reviewers and future implementers.

The short version: this project should be a local, agent-neutral Xiaomi speaker channel gateway. OpenClaw is the first runtime integration, but the Xiaomi side must not be coupled to OpenClaw internals or to `openclaw agent` subprocess calls.

## Problem Statement

Xiaomi/XiaoAI speakers can be useful voice endpoints for local agents, but they are not built as generic agent clients. The practical integration surface is indirect:

- Use Xiaomi account credentials to access MiNA/MiIO-compatible APIs.
- Discover the target speaker.
- Poll XiaoAI conversation records to observe recognized user utterances.
- Send replies through MiNA text-to-speech.

The first working prototype treated OpenClaw as an `AgentBackendAdapter` and invoked `openclaw agent` for every utterance. Real testing showed that this is the wrong production shape:

- The Xiaomi I/O path is fast enough and can be tested independently.
- The OpenClaw CLI path is slow, sensitive to Gateway/session state, and blocks the voice loop.
- OpenClaw already has channel plugin and channel turn concepts; a Xiaomi speaker should appear to OpenClaw as a channel, not as a shell command wrapper.
- The gateway should later support other runtimes, such as nanobot, without rewriting the Xiaomi adapter.

The architecture therefore needs a stable boundary:

```text
Xiaomi speaker <-> xiaomi-speaker-channel <-> runtime connector <-> agent runtime
```

## Design Goals

- Run as a local sidecar near the user's Xiaomi credentials and speaker.
- Own all Xiaomi-specific behavior: login, token cache, device discovery, MiNA polling, TTS, dedupe, cursor handling, and firmware quirks.
- Expose a small versioned protocol for inbound user utterances and outbound speech.
- Integrate OpenClaw as a native channel plugin using OpenClaw channel runtime semantics.
- Keep agent runtimes pluggable. OpenClaw, nanobot, echo/debug, or future runtimes should all speak the same gateway protocol.
- Avoid dropping user utterances when an agent runtime is slow, restarting, or unavailable.
- Avoid committing private machine paths, Xiaomi credentials, device identifiers, token files, or local state.

## Non-Goals

- Do not embed an OpenClaw agent host inside this repository.
- Do not make Xiaomi polling depend on model latency.
- Do not use `openclaw agent` as the production message path.
- Do not put OpenClaw SDK dependencies in the Xiaomi gateway core.
- Do not attempt to modify XiaoAI's own cloud behavior or fully suppress XiaoAI native replies.
- Do not assume every Xiaomi account/firmware exposes conversation records with identical timing.

## Current Empirical Findings

The following findings came from real local testing, sanitized to remove account, device, and machine identifiers:

- Xiaomi credential loading through a local secret file works.
- Xiaomi device discovery works and can identify an online speaker.
- MiNA TTS works on a real physical speaker.
- MiNA conversation polling can observe user utterances containing a configured trigger phrase.
- Trigger normalization works: the gateway can strip a configured prefix and forward only the user prompt.
- An echo backend proved the Xiaomi I/O loop: `voice input -> gateway -> reply text -> Xiaomi TTS`.
- The previous OpenClaw CLI backend can parse some CLI output, but it is too slow and environment-sensitive for the production channel.
- A MiNA polling bug was found and fixed: passing `timestamp` into `getConversations()` can behave like a history pagination cursor on some accounts. For live polling, the adapter should fetch latest records and filter locally.

These facts are enough to accept the Xiaomi side as feasible. They are not enough to accept the OpenClaw production integration, because that integration should be rewritten as a channel plugin.

## Conceptual Model

```mermaid
flowchart LR
  user["User"]
  speaker["Xiaomi / XiaoAI speaker"]
  gateway["xiaomi-speaker-channel\nlocal gateway"]
  protocol["XSC v1 protocol\nHTTP + SSE"]
  openclaw["OpenClaw channel plugin"]
  openclawRuntime["OpenClaw channel turn runtime"]
  agent["Agent"]
  nanobot["Future nanobot connector"]

  user --> speaker
  speaker <--> gateway
  gateway <--> protocol
  protocol <--> openclaw
  openclaw <--> openclawRuntime
  openclawRuntime <--> agent
  protocol -. same contract .-> nanobot
```

There are three separate responsibilities:

- Xiaomi gateway: talks to Xiaomi and exposes a stable local protocol.
- Runtime connector: maps the gateway protocol into one agent runtime.
- Agent runtime: decides what to say or do.

Keeping those responsibilities separate is the main architectural decision.

## Component Boundaries

### Gateway Core

`xiaomi-speaker-channel` core should:

- Authenticate with Xiaomi using env vars or a local secret file.
- Treat Xiaomi token cache files as private runtime state.
- List speakers and select the configured target device.
- Poll MiNA conversation history.
- Convert XiaoAI query records into normalized gateway events.
- Apply trigger matching and local filtering.
- Maintain polling cursors and processed native event ids.
- Store retained inbound events for connector replay.
- Track per-consumer ack/cursor state.
- Expose outbound text-to-speech.
- Segment long replies for TTS.
- Provide diagnostics: device list, TTS smoke, polling debug, polling watch, local echo.

Gateway core should not:

- Import OpenClaw SDKs.
- Start OpenClaw agents.
- Know OpenClaw agent ids beyond optional connector metadata.
- Block Xiaomi polling while waiting for a model response.

### Runtime Connector

A connector should:

- Authenticate to the local gateway protocol.
- Consume inbound gateway events.
- Map those events into its runtime's native message or turn shape.
- Send visible replies back through gateway outbound APIs.
- Own runtime-specific account config, routing, and session mapping.

The first connector should be an OpenClaw channel plugin. A future nanobot connector should be able to use the same gateway API.

### OpenClaw Plugin

The OpenClaw plugin should:

- Declare a channel id, for example `xiaomi-speaker`.
- Define account config for `sidecarBaseUrl`, shared secret, consumer id, allowlist, and default route.
- Start a long-lived account gateway.
- Read `speaker.message.created` events from the sidecar.
- Use OpenClaw's channel turn runtime for dispatch.
- Deliver replies by calling the gateway's outbound TTS endpoint.
- Ack events only after OpenClaw has accepted, handled, or intentionally dropped the event.
- Never spawn `openclaw agent`.

Relevant OpenClaw concepts identified from docs and local SDK types:

- `ChannelPlugin`
- `ChannelGatewayAdapter.startAccount`
- `ChannelGatewayContext.channelRuntime`
- `ChannelTurnAdapter`
- `NormalizedTurnInput`
- `runChannelTurn`
- `ChannelTurnDeliveryAdapter`

References:

- [OpenClaw Channel Plugins](https://docs.openclaw.ai/plugins/sdk-channel-plugins)
- [OpenClaw Channel Turn](https://docs.openclaw.ai/plugins/sdk-channel-turn)
- [OpenClaw Channel Message](https://docs.openclaw.ai/plugins/sdk-channel-message)

## XSC v1 Protocol

The gateway protocol should be versioned as `xsc.v1`.

Protocol principles:

- Agent-neutral.
- JSON over local HTTP for commands.
- Server-Sent Events for first-pass inbound streaming.
- Explicit consumer ids and event acknowledgements.
- Idempotency keys for outbound speech.
- Bearer-token auth by default.
- HMAC signing can be added later for non-local deployment.

### Inbound Message Event

The gateway emits `speaker.message.created` after it observes and normalizes an utterance.

```ts
interface XscInboundMessageCreated {
  protocol: "xsc.v1";
  type: "speaker.message.created";
  id: string;
  accountId: string;
  conversationId: string;
  timestampMs: number;
  speaker: {
    provider: "xiaomi";
    deviceId: string;
    did?: string;
    miotDID?: string;
    name?: string;
    model?: string;
  };
  sender: {
    id: string;
    kind: "human";
    displayName?: string;
  };
  message: {
    rawText: string;
    text: string;
    trigger?: {
      matched: boolean;
      prefix?: string;
    };
  };
  source: {
    adapter: "migpt-next";
    nativeEventId?: string;
    cursor?: string;
  };
  capabilities?: {
    tts?: boolean;
    audioUrl?: boolean;
    playbackControl?: boolean;
    volume?: boolean;
  };
}
```

Recommended id format:

```text
mina:<device-key>:<native-event-or-content-hash>
```

Recommended conversation id:

```text
speaker:<device-key>
```

`device-key` must be stable but should not expose raw private device identifiers in logs when avoidable. A hashed or internally assigned device key is preferable for persisted event ids and public logs.

### Event Stream

Preferred first implementation:

```http
GET /v1/events/stream?consumerId=<consumer-id>&cursor=<last-seen-event-id>
authorization: Bearer <gateway-secret>
```

SSE frame:

```text
id: mina:speaker-1:event-1
event: speaker.message.created
data: {"protocol":"xsc.v1","type":"speaker.message.created",...}
```

Why SSE first:

- The sidecar already owns a local HTTP server.
- OpenClaw channel plugins can start long-lived account gateways.
- The plugin does not need to expose an inbound HTTP route.
- Reconnect and cursor replay are straightforward.
- The same API is easy to test with a fake connector.

Webhook push can be added later for runtimes that cannot consume SSE.

### Event Replay

```http
GET /v1/events?consumerId=<consumer-id>&after=<event-id>&limit=100
authorization: Bearer <gateway-secret>
```

The replay endpoint is useful for tests, reconnect recovery, and future connectors that prefer polling over SSE.

### Event Ack

```http
POST /v1/events/:eventId/ack
content-type: application/json
authorization: Bearer <gateway-secret>
```

```json
{
  "consumerId": "openclaw:default",
  "status": "accepted"
}
```

Allowed statuses:

- `accepted`: connector accepted and dispatched or queued the event.
- `handled`: connector handled without model dispatch, for example a command.
- `dropped`: connector intentionally ignored the event.
- `failed`: connector failed and wants retry later.

Ack state is per consumer. This lets OpenClaw and future connectors test independently without stealing each other's events.

### Outbound Speech

Runtime connectors send visible agent replies to the gateway:

```http
POST /v1/messages
content-type: application/json
authorization: Bearer <gateway-secret>
idempotency-key: <request-id>
```

```ts
interface XscSendMessageRequest {
  protocol: "xsc.v1";
  requestId: string;
  conversationId: string;
  target?: {
    deviceId?: string;
  };
  message: {
    text: string;
  };
  options?: {
    interrupt?: boolean;
    maxSegmentChars?: number;
    ttlMs?: number;
  };
}
```

Response:

```ts
interface XscSendMessageResponse {
  ok: boolean;
  requestId: string;
  messageIds?: string[];
  spokenSegments?: number;
  duplicate?: boolean;
  error?: string;
}
```

The gateway, not the connector, owns:

- Segmenting text for Xiaomi TTS.
- Device lookup.
- Retry policy.
- TTS failure logging.
- Idempotency protection.

### Health And Diagnostics

Suggested endpoints:

```http
GET /health
GET /v1/health
GET /v1/devices
GET /v1/capabilities
```

`/health` can stay unauthenticated for localhost-only smoke tests. `/v1/*` endpoints should require auth unless explicitly configured otherwise.

## Runtime Flow

### Voice Input To Agent Reply

```mermaid
sequenceDiagram
  participant U as User
  participant X as Xiaomi speaker
  participant G as Gateway
  participant P as OpenClaw plugin
  participant O as OpenClaw runtime
  participant A as Agent

  U->>X: Speaks configured trigger phrase and prompt
  G->>X: Poll MiNA conversations
  X-->>G: Conversation record
  G->>G: Normalize, trigger-match, dedupe, persist event
  P->>G: Read /v1/events/stream
  G-->>P: speaker.message.created
  P->>O: runChannelTurn(raw event)
  O->>A: Dispatch agent turn
  A-->>O: Reply payload
  O-->>P: Delivery callback
  P->>G: POST /v1/messages
  G->>X: MiNA TTS
  P->>G: ACK event
```

### Important Timing Detail

This is not raw microphone interception. It is transcript/event interception after XiaoAI has recorded the user's utterance in conversation history. Xiaomi's own assistant may still answer some phrases. The gateway design should therefore:

- Use trigger phrases that minimize unwanted XiaoAI native responses.
- Expect occasional native XiaoAI replies.
- Treat gateway TTS as a follow-up channel reply.
- Avoid promising full suppression of XiaoAI's built-in behavior unless a future adapter proves it.

## OpenClaw Mapping

The OpenClaw plugin should convert `XscInboundMessageCreated` into a channel turn.

Suggested normalized input:

```ts
const input: NormalizedTurnInput = {
  id: event.id,
  timestamp: event.timestampMs,
  rawText: event.message.rawText,
  textForAgent: event.message.text,
  textForCommands: event.message.text,
  raw: event,
};
```

Suggested facts:

- `SenderFacts.id`: `event.sender.id`
- `SenderFacts.displayLabel`: speaker/user label from sanitized gateway metadata
- `ConversationFacts.kind`: `direct`
- `ConversationFacts.id`: `event.conversationId`
- `ConversationFacts.routePeer`: `{ kind: "direct", id: event.conversationId }`
- `RouteFacts.agentId`: configured default agent or OpenClaw routing result
- `RouteFacts.routeSessionKey`: `xiaomi-speaker:<accountId>:<conversationId>`
- `ReplyPlanFacts.to`: `event.conversationId`
- `MessageFacts.rawBody`: `event.message.rawText`
- `MessageFacts.bodyForAgent`: `event.message.text`

Suggested plugin structure:

```text
integrations/openclaw/
  package.json
  src/index.ts
  src/config.ts
  src/sidecar-client.ts
  src/turn-adapter.ts
  test/turn-adapter.test.ts
```

Suggested plugin account config:

```ts
interface XiaomiSpeakerAccount {
  enabled: boolean;
  sidecarBaseUrl: string;
  sharedSecretRef: string;
  consumerId?: string;
  defaultAgent?: string;
  allowFrom?: string[];
}
```

Delivery adapter shape:

```ts
const delivery = {
  deliver: async (payload) => {
    const text = extractVisibleText(payload);
    if (!text.trim()) return;

    await sidecar.sendMessage({
      protocol: "xsc.v1",
      requestId: `openclaw:${event.id}`,
      conversationId: event.conversationId,
      message: { text },
    });

    return { visibleReplySent: true };
  },
};
```

Implementation detail to verify during plugin development: prefer `ctx.channelRuntime` when available for external plugins, and keep direct internal imports minimal so the plugin remains compatible with OpenClaw's public plugin surface.

## Reliability Model

The gateway should maintain durable state for:

- MiNA polling cursor.
- Native event id/content hash dedupe.
- Normalized inbound events.
- Per-consumer ack state.
- Outbound TTS request idempotency.
- Recent outbound delivery results.

Rules:

- Poll Xiaomi on schedule even if OpenClaw is busy.
- Store inbound events before exposing them to connectors.
- Do not mark an event fully consumed just because model dispatch has started.
- Retry connector delivery after reconnect unless the event was acked.
- Collapse duplicate native records into one gateway event.
- Collapse duplicate outbound `requestId` into one TTS delivery.
- Keep retention bounded by time and count.

Initial storage can remain file-backed. The data model should be shaped so SQLite can replace it later without protocol changes.

## Security And Privacy

Commit-safe documentation and examples must not include:

- Absolute local paths.
- Real Xiaomi account ids.
- Real device ids, DIDs, miotDIDs, MAC addresses, aliases, or token cache contents.
- `xiaomi-secret.json`.
- `.mi.json`.
- `data/state.json`.
- OpenClaw local session paths.

Runtime security recommendations:

- Bind to `127.0.0.1` by default.
- Require `Authorization: Bearer <gateway-secret>` for `/v1/events*`, `/v1/messages`, and `/v1/devices*`.
- Keep `/health` minimal if unauthenticated.
- Never log credentials, passToken, shared secret, token cache content, or raw local filesystem paths.
- Redact device identifiers in normal logs; expose full ids only in explicit debug commands.
- Add HMAC signing before any non-local deployment:
  - `X-XSC-Timestamp`
  - `X-XSC-Signature: v1=<hex>`
  - reject stale timestamps

Suggested commit checklist:

```bash
rg -n "passToken|password|miotDID|deviceID|mac|\\.mi\\.json|xiaomi-secret" README.md docs examples src test package.json
```

Also manually scan for absolute home-directory paths. Manual review is still required because placeholder words such as `passToken` may appear safely in examples or docs.

## Configuration

### Gateway Config

Example values must be placeholders:

```json
{
  "server": {
    "host": "127.0.0.1",
    "port": 39281
  },
  "speaker": {
    "adapter": "migpt-next",
    "deviceId": "<xiaomi-speaker-device-id>",
    "secretFile": "./xiaomi-secret.json",
    "pollIntervalMs": 1000
  },
  "gateway": {
    "protocol": "xsc.v1",
    "sharedSecretEnv": "XSC_GATEWAY_SECRET",
    "eventRetentionSeconds": 86400,
    "defaultConsumerId": "openclaw:default"
  },
  "channel": {
    "triggerPrefixes": ["<trigger-prefix>"],
    "ignoreUnmatched": true,
    "maxTtsSegmentChars": 120
  },
  "state": {
    "path": "./data/state.json"
  }
}
```

### OpenClaw Account Config

```json
{
  "enabled": true,
  "sidecarBaseUrl": "http://127.0.0.1:39281",
  "sharedSecretRef": "env:XSC_GATEWAY_SECRET",
  "consumerId": "openclaw:default",
  "defaultAgent": "main",
  "allowFrom": ["speaker:<device-key>"]
}
```

## Existing Codebase Impact

Keep and build on:

- `src/adapters/speaker/*`: fake adapter, MiGPT-Next adapter, future speaker adapters.
- `src/channel/trigger.ts`: trigger normalization.
- `src/channel/output-planner.ts`: TTS segmentation.
- `src/runtime/logger.ts`: runtime logging.
- `src/state/*`: file-backed persistence.
- CLI diagnostics: `devices`, `tts`, `poll-debug`, `poll-watch`, fake demo.

Refactor:

- `src/runtime/bridge.ts`: keep for diagnostics, but stop treating it as the production OpenClaw path.
- `src/adapters/backend/*`: keep echo and OpenClaw CLI as diagnostics/examples.
- `src/runtime/server.ts`: grow from `/input` into authenticated `/v1` gateway APIs.
- `src/state/file-store.ts`: extend from processed ids into event store, consumer ack state, and outbound idempotency.

Add:

```text
src/protocol/
  types.ts
  validation.ts
  auth.ts

src/gateway/
  input-poller.ts
  event-store.ts
  event-stream.ts
  outbound-service.ts
  consumer-state.ts

integrations/openclaw/
  package.json
  src/index.ts
  src/config.ts
  src/sidecar-client.ts
  src/turn-adapter.ts
  test/turn-adapter.test.ts
```

## Development Roadmap

### Phase 0: Preserve Verified Xiaomi Diagnostics

Goal: keep the known-good Xiaomi path stable while architecture changes happen.

Tasks:

- Keep `devices` working.
- Keep `tts` working.
- Keep `poll-debug` and `poll-watch` working.
- Keep fake speaker and echo backend tests.
- Replace committed example config values with placeholders.
- Document CLI OpenClaw as diagnostic only.

Acceptance:

- `npm test` passes.
- `npm run check` passes.
- Fake demo still works.
- Real Xiaomi smoke can be run by a developer with local secrets, without changing committed examples.

### Phase 1: Implement XSC v1 Gateway Protocol

Goal: make `xiaomi-speaker-channel` a real sidecar gateway independent of OpenClaw.

Tasks:

- Define protocol types and validation.
- Add bearer-token auth helper.
- Add event store and consumer state.
- Add `/v1/messages`.
- Add `/v1/events`.
- Add `/v1/events/stream`.
- Add `/v1/events/:id/ack`.
- Add idempotency for outbound TTS.
- Add tests for validation, auth, event replay, SSE framing, ack state, and outbound idempotency.

Acceptance:

- Fake speaker can produce retained gateway events.
- A debug connector can consume SSE and send a reply to `/v1/messages`.
- Duplicate inbound events do not duplicate connector-visible turns.
- Duplicate outbound request ids do not repeat TTS.
- Gateway runs without OpenClaw installed.

### Phase 2: Implement OpenClaw Channel Plugin

Goal: make OpenClaw consume the sidecar as a native channel.

Tasks:

- Create `integrations/openclaw`.
- Export a `ChannelPlugin`.
- Implement account config and config schema.
- Implement sidecar SSE client with reconnect.
- Implement event ack behavior.
- Implement turn adapter.
- Implement delivery adapter to `/v1/messages`.
- Add tests with fake sidecar and fake channel runtime.

Acceptance:

- OpenClaw lists/configures a `xiaomi-speaker` channel account.
- One gateway event creates one OpenClaw channel turn.
- One OpenClaw visible reply creates one outbound gateway TTS request.
- No `openclaw agent` subprocess is spawned.

### Phase 3: Hardening

Goal: make the gateway robust enough for daily use.

Tasks:

- Add retention cleanup.
- Add explicit device health snapshots.
- Add log redaction.
- Add HMAC signing option for non-local deployment.
- Add multiple-speaker routing.
- Add optional webhook push.
- Add nanobot proof-of-concept connector using the same protocol.

Acceptance:

- Connector restart does not lose unacked events.
- Gateway restart preserves recent event and ack state.
- Logs are safe to share.
- A second runtime can integrate without Xiaomi adapter changes.

## Open Questions

- How much XiaoAI native response can be avoided with trigger phrase choice alone?
- Should device ids in protocol payloads be raw Xiaomi ids, hashed keys, or both with debug-only raw exposure?
- Should the first event store extension remain JSON, or is it worth moving directly to SQLite?
- How should OpenClaw plugin packaging be distributed: inside this repo, separate package, or plugin marketplace bundle?
- What is the minimum OpenClaw plugin SDK version that reliably exposes the channel runtime surface needed by external plugins?
- Should outbound replies support audio URLs later, or should v1 stay text-only until TTS is stable?

## Final Design Decision

The project is a Xiaomi speaker channel gateway.

OpenClaw is a runtime connector, not the center of the Xiaomi integration. The Xiaomi side should be useful and testable on its own; OpenClaw should receive a native channel integration; future runtimes should share the same gateway protocol.
