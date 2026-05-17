# Implementation Notes

## Direction Update

The original MVP below describes the current synchronous bridge:

```text
SpeakerAdapter -> ChannelBridge -> AgentBackendAdapter -> SpeakerAdapter.speakText()
```

That path is useful for local smoke tests, especially with the echo backend, but it is no longer the target production architecture for OpenClaw. The target architecture is documented in [CHANNEL_GATEWAY_DESIGN.md](./CHANNEL_GATEWAY_DESIGN.md): `xiaomi-speaker-channel` should be a local Xiaomi speaker channel gateway, while OpenClaw integration should be a native channel plugin that consumes the gateway protocol.

Treat `OpenClawCliBackendAdapter` and `verify-openclaw*` commands as diagnostics only.

## Architecture

```text
SpeakerAdapter
  -> ChannelBridge
  -> AgentBackendAdapter
  -> output planner
  -> SpeakerAdapter.speakText()
```

The endpoint is independent from OpenClaw. In the current MVP code, OpenClaw exists as one backend adapter. In the target design, OpenClaw should be a channel plugin connector that consumes the gateway protocol.

## Modules

- `src/channel/*`: event/action/capability types, trigger matching, dedupe, session TTL, TTS output planning.
- `src/adapters/speaker/*`: fake adapter, real MiGPT-Next/MiNA adapter, and miservice fallback stub.
- `src/adapters/backend/*`: echo backend and OpenClaw CLI backend.
- `src/adapters/media/*`: disabled media adapter plus xiaomusic stub.
- `src/state/*`: file-backed state store for processed event ids.
- `src/runtime/*`: bridge orchestration, HTTP server, poll scheduler, logging.
- `src/cli/main.ts`: demo/server entry point.

## Event Flow

1. A speaker input event arrives from `SpeakerAdapter.pollInputs()` or manual `/input`.
2. `ChannelBridge` checks dedupe state.
3. Trigger prefixes strip text such as `问 OpenClaw`.
4. The normalized prompt is sent to `AgentBackendAdapter`.
5. Backend output text is truncated and split for TTS.
6. `SpeakerAdapter.speakText()` executes each `speaker.output.speak` action.

## OpenClaw CLI Backend

`OpenClawCliBackendAdapter` runs:

```text
openclaw agent --message <text> --json --session-id <safe-session-id> --agent <agent>
```

It parses JSON first, including pretty JSON with log lines before it, and falls back to the last non-empty stdout line. Speaker session keys are normalized before being passed as OpenClaw session IDs because OpenClaw rejects raw keys such as `speaker:<did>:default`.

Sanitized verification notes:

- CLI exists and `openclaw agent --help` works.
- Direct CLI calls can return parseable text, including `payloads[0].text`.
- CLI calls can also hit Gateway, provider, model, or session-lock issues.
- Runtime can exceed 1 minute when Gateway fallback or model startup is involved.

Do not extend this CLI path into the production integration. The production OpenClaw path should be the native channel plugin described in [CHANNEL_GATEWAY_DESIGN.md](./CHANNEL_GATEWAY_DESIGN.md).

## MiGPT-Next / MiNA Adapter

`src/adapters/speaker/migpt-next.ts` uses `@mi-gpt/miot`:

- `getMiNA()` initializes Xiaomi login with `userId/password` or `userId/passToken`.
- `MiNA.getDevices()` lists targetable speakers.
- `MiNA.play({ text })` does TTS.
- `MiNA.play({ url })`, `pause()`, `stop()`, `setVolume()`, and `getStatus()` provide best-effort device control.
- `MiNA.getConversations()` polls XiaoAI conversation history and maps user query records into `speaker.input.text` events.

Credentials are read from `speaker.secretFile` or configured env var names. The adapter deliberately throws actionable errors for missing `userId`, missing password/passToken, login failure, or device mismatch.

Input polling follows the same practical model MiGPT-Next uses for the long-running server: startup initializes a history cursor without emitting old records; later scheduler ticks only emit records newer than the cursor. The `poll-once` CLI smoke processes current records so a human can speak a fresh trigger and immediately inspect handling. If a user's Xiaomi account or device firmware cannot expose conversation records reliably, `/input` remains the deployable fallback trigger path while keeping real Xiaomi TTS output.

## Disabled Operations

The action model reserves:

- `play_audio_url`
- `control_playback`
- `set_volume`
- `get_status`
- `device_list`
- `capability_probe`

Fake adapters return `unsupported` unless fake status/device list is safe. MiGPT-Next implements the subset exposed by MiNA and returns `unsupported` for commands that MiNA does not expose in this MVP, such as `abort_xiaoai`.

`SpeakerAdapter` also exposes explicit `listDevicesAction()` and `probeCapabilities()` hooks so device-list and capability-probe actions have a stable boundary before real Xiaomi integrations are added.

## Testing

Tests use Node's built-in runner:

```bash
npm test
```

Coverage focus:

- trigger matching
- output segmentation
- session TTL
- file state dedupe
- fake speaker + echo backend end-to-end bridge
- OpenClaw CLI output extraction
- OpenClaw session id normalization

No unit test requires Xiaomi credentials, a real speaker, OpenClaw, or network access.

## Smoke Commands

```bash
npm run devices
npm run tts
npm run poll-once
npm run verify:openclaw
npm run verify:openclaw-tts
```

For a fresh checkout, provide `XIAOMI_USER_ID` plus `XIAOMI_PASSWORD` or `XIAOMI_PASS_TOKEN`, then run `npm run devices` and update `speaker.deviceId` in a local config. The detailed credentialed acceptance procedure is in `docs/XIAOMI_ONBOARDING.md`.

## Next Steps

1. Keep the Xiaomi diagnostics working: `devices`, `tts`, `poll-debug`, and echo closed-loop polling.
2. Add the `xsc.v1` gateway protocol endpoints and persistent event/ack state.
3. Implement the OpenClaw native channel plugin under `integrations/openclaw`.
4. Prove a real Xiaomi utterance creates one OpenClaw channel turn and one Xiaomi TTS reply.
5. Keep `openclaw-cli` verification only as a diagnostic smoke path.
