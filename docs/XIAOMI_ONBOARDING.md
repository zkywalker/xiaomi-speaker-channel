# Xiaomi Onboarding Runbook

Use this when a human is ready to provide Xiaomi account access and choose the real speaker. Do not commit real credentials or token files.

## 0. Local Preflight

```bash
cd xiaomi-speaker-channel
npm test
npm run check
npm run validate:config
npm run demo
```

These commands do not require Xiaomi credentials. `npm run check` is syntax-level because this repo does not currently install `typescript`.

## 1. Add Xiaomi Credentials

Preferred secret-file path:

```bash
cd xiaomi-speaker-channel
cp examples/xiaomi-secret.example.json ./xiaomi-secret.json
chmod 600 ./xiaomi-secret.json
export XSC_XIAOMI_SECRET_FILE=./xiaomi-secret.json
```

Edit `./xiaomi-secret.json`:

```json
{
  "userId": "123456789",
  "password": "optional-if-passToken-works",
  "passToken": "preferred-when-password-login-needs-verification"
}
```

Environment-variable alternative:

```bash
export XIAOMI_USER_ID="123456789"
export XIAOMI_PASSWORD="your-password"
# or, when Xiaomi asks for verification/captcha/2FA:
export XIAOMI_PASS_TOKEN="your-pass-token"
```

`XIAOMI_USER_ID` must be the numeric Xiaomi ID, not a phone number and not an email address. In the Xiaomi account UI, look under account profile/personal information for "Xiaomi ID".

The underlying `@mi-gpt/miot` login path may still need a password-shaped value even when using a passToken. If passToken-only login fails before real network auth, keep `password` populated in the secret file as well. If password login triggers verification, use the passToken flow referenced by the MiGPT-Next project: https://github.com/idootop/migpt-next/issues/4

The dependency may write a Xiaomi token cache named `.mi.json` in this repo. `.mi.json` and `xiaomi-secret.json` are ignored by `.gitignore`; treat both as secrets.

## 2. Validate Config

```bash
npm run validate:config
```

Expected result:

```json
{
  "ok": true,
  "configPath": "examples/config.migpt-next.example.json",
  "warnings": []
}
```

If this fails, fix the JSON before attempting login.

## 3. List Devices

```bash
npm run devices
```

If you need verbose Xiaomi device matching output:

```bash
XSC_XIAOMI_DEBUG=true npm run devices
```

You can also temporarily set `XSC_LOG_LEVEL=debug` for this service's own logs.

Copy one identifier from the listed target speaker:

- `deviceID`
- `miotDID`
- `did`
- `name`
- `alias`
- `mac`

Update `speaker.deviceId` in `examples/config.migpt-next.example.json` to that exact value. Prefer `deviceID` or `miotDID` when available because names and aliases are easier to mistype.

## 4. Test Real TTS

```bash
npm run tts
```

Acceptance:

- command exits 0
- JSON includes `"ok": true`
- the selected physical speaker says the configured test text

If it returns `false` or exits non-zero, re-check `speaker.deviceId`, speaker online state, account token validity, and whether the model supports MiNA ubus text-to-speech.

## 5. Test Polling

Say a fresh trigger phrase to XiaoAI, for example:

```text
问 OpenClaw 现在测试轮询
```

Then run:

```bash
npm run poll-once
```

`poll-once` intentionally processes current records; the long-running server initializes a cursor first so old conversation history is not replayed on startup. If `poll-once` returns no events, speak another fresh trigger and rerun it.

Acceptance:

- triggered text appears as a `speaker.input.text` event or is handled
- repeated runs do not repeatedly handle the same event ID
- unmatched XiaoAI commands are ignored when `channel.ignoreUnmatched` is true

If polling is unavailable for this account/firmware, use the HTTP fallback path in section 7 for input while keeping Xiaomi speaker TTS as output.

## 6. Optional OpenClaw CLI Diagnostics

The current `openclaw-cli` backend is diagnostic only. It is useful for testing output parsing and local OpenClaw health, but it is not the target production channel architecture. The target design is an OpenClaw native channel plugin that consumes the `xiaomi-speaker-channel` gateway protocol.

First verify the OpenClaw CLI backend without the speaker, if you need this diagnostic:

```bash
npm run verify:openclaw
```

Then verify CLI output through real Xiaomi TTS:

```bash
npm run verify:openclaw-tts
```

Known local behavior: OpenClaw can take over 1 minute when the local Gateway times out and falls back to the embedded agent. The example config sets `backend.timeoutMs` to 600000 for this reason. This latency is one reason the CLI path should not become the production channel path.

Treat OpenClaw CLI diagnostics as environment-sensitive. They can fail because of Gateway, provider, model, or local session-lock state. This is expected and is one reason production integration should move to the OpenClaw channel plugin described in `docs/CHANNEL_GATEWAY_DESIGN.md`.

## 7. Run The Service

```bash
node src/cli/main.ts serve --config examples/config.migpt-next.example.json
```

Health check:

```bash
curl -s http://127.0.0.1:39281/health
```

Manual input fallback:

```bash
curl -s http://127.0.0.1:39281/input \
  -H 'content-type: application/json' \
  -d '{"text":"问 OpenClaw hello","eventId":"manual-1"}'
```

This fallback is acceptable only as "external trigger -> runtime connector -> Xiaomi TTS". It is not proof that MiNA conversation polling works.

## Troubleshooting

- `Missing Xiaomi userId`: set `XIAOMI_USER_ID` or put `userId` in `./xiaomi-secret.json`; it must be numeric.
- `Missing Xiaomi password/passToken`: set `XIAOMI_PASSWORD`, set `XIAOMI_PASS_TOKEN`, or populate the secret file.
- Xiaomi asks for captcha/verification/2FA: use passToken; password-only login is not enough.
- Login succeeds but device is not selected: run `XSC_XIAOMI_DEBUG=true npm run devices` and update `speaker.deviceId`.
- TTS returns false: selected device may be wrong, offline, unsupported for ubus TTS, or token-expired.
- `poll-once` sees nothing: speak a new trigger after the last poll, then retry. Some firmware/account combinations may not expose conversation records.
- OpenClaw `Invalid session ID`: rerun current code; session keys are normalized before CLI invocation.
- OpenClaw Gateway 1006 or long fallback: run `openclaw doctor`, then verify Gateway, TLS, and provider/model configuration.

## Acceptance Checklist

- `npm test` passes locally.
- `npm run check` passes locally.
- `npm run validate:config` returns `"ok": true`.
- `npm run devices` lists the target speaker with credentials.
- `speaker.deviceId` is set to a listed stable identifier.
- `npm run tts` makes the real speaker speak.
- Optional: `npm run verify:openclaw` returns parseable text for CLI diagnostics.
- Optional: `npm run verify:openclaw-tts` makes the real speaker speak the CLI diagnostic answer.
- `npm run poll-once` handles a fresh trigger phrase, or the deployment explicitly accepts `/input` as the input fallback.

Only after the credentialed Xiaomi checks pass should the real Xiaomi speaker side be called complete. OpenClaw production acceptance belongs to the gateway/plugin design in `docs/CHANNEL_GATEWAY_DESIGN.md`.
