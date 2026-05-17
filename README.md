# Xiaomi Speaker Channel

本地运行的 Xiaomi speaker channel gateway，用小米/小爱音箱作为 agent runtime 的语音入口和播报出口。当前真实小米路径使用 MiGPT-Next 生态里的 `@mi-gpt/miot`：小米账号登录、列 MiNA 设备、选择设备、TTS 播报、轮询小爱对话记录。

## Architecture Direction

新的目标架构是把本项目做成一个本地运行的 Xiaomi speaker channel gateway：它负责小米登录、设备、MiNA 轮询、TTS、去重和本地协议；OpenClaw 通过原生 channel plugin 接入这个 gateway，而不是在生产路径里调用 `openclaw agent` CLI。

整体设计见 [docs/CHANNEL_GATEWAY_DESIGN.md](docs/CHANNEL_GATEWAY_DESIGN.md)。当前 `openclaw-cli` backend 仅保留为诊断/过渡工具。

## 当前状态

已实现并验证：

- `migpt-next` 真实 `SpeakerAdapter`：读取小米凭据、列设备、TTS、URL 播放、播放控制、音量、状态、MiNA conversation polling。
- 真实设备发现：已能发现并选择在线小爱音箱。
- 真实 TTS：已能让物理音箱播报文本。
- 真实轮询：MiNA conversation polling 已能捕获包含配置触发词的用户语音，并正确剥离触发前缀。
- Echo 闭环：`Xiaomi voice -> sidecar -> echo -> Xiaomi TTS` 已跑通。
- fake speaker、echo backend 和单元测试保留，用于无账号环境回归。
- `openclaw-cli` backend：可用于诊断 CLI 输出解析，但不再作为目标生产路径。

待实现：

- `xsc.v1` gateway protocol：事件流、ack、出站 TTS API、认证、持久化 outbox。
- OpenClaw 原生 channel plugin：消费 gateway 事件并调用 OpenClaw channel turn runtime。
- nanobot 等其他 runtime 的 connector 可以在同一协议上追加。

## 要求

- Node.js `>=25.0.0`
- 小米账号的小米 ID，不是手机号或邮箱。
- `XIAOMI_PASSWORD` 或 `XIAOMI_PASS_TOKEN`。如果登录触发验证码/二次验证，必须使用 passToken。
- 一个支持 MiNA ubus TTS 的小米/小爱音箱，并知道设备 name、deviceID、miotDID、alias 或 mac 之一。
- 本机 `openclaw` CLI 只用于当前诊断命令；目标 OpenClaw 接入会迁移到 channel plugin。

## Fake Demo

```bash
cd xiaomi-speaker-channel
npm test
npm run demo
```

自定义消息：

```bash
node src/cli/main.ts demo --message "问 OpenClaw 今天做什么"
```

输出会通过 fake speaker 记录一次 `speaker.output.speak`，backend 使用 echo。

## 真实小米配置

完整交接步骤见 [docs/XIAOMI_ONBOARDING.md](docs/XIAOMI_ONBOARDING.md)。下面是最短路径。

方式一：环境变量。

```bash
export XIAOMI_USER_ID="123456789"
export XIAOMI_PASSWORD="your-password"
# 如果密码登录要求验证码，改用：
# export XIAOMI_PASS_TOKEN="your-pass-token"
```

方式二：本地 secret 文件。不要提交真实 secret。

```bash
cp examples/xiaomi-secret.example.json ./xiaomi-secret.json
chmod 600 ./xiaomi-secret.json
export XSC_XIAOMI_SECRET_FILE=./xiaomi-secret.json
```

先列设备：

```bash
npm run validate:config
npm run devices
```

拿到设备后，把 [examples/config.migpt-next.example.json](examples/config.migpt-next.example.json) 里的 `speaker.deviceId` 改成列出的 `deviceID`、`miotDID`、设备名、alias 或 mac。若找不到设备，把 `speaker.debug` 改为 `true` 再运行：

```bash
node src/cli/main.ts devices --config examples/config.migpt-next.example.json
```

测试真实 TTS：

```bash
npm run tts
```

轮询一次小爱对话记录：

```bash
npm run poll-once
```

启动真实闭环：

```bash
node src/cli/main.ts serve --config examples/config.migpt-next.example.json
```

健康检查：

```bash
curl http://127.0.0.1:39281/health
```

手动输入：

```bash
curl -s http://127.0.0.1:39281/input \
  -H 'content-type: application/json' \
  -d '{"text":"问 OpenClaw hello","eventId":"manual-1"}'
```

## 输入路径

优先路径是 MiNA conversation polling：用户对小爱说出包含触发前缀的文本，例如“问 OpenClaw 总结今天安排”，adapter 通过 `MiNA.getConversations()` 轮询到这条 query。当前诊断闭环会送入 echo 或 `openclaw-cli` backend；目标生产闭环会通过 gateway protocol 送入 runtime connector，再用 `MiNA.play({ text })` 播报。

`serve` 启动时会先初始化 polling cursor，避免把历史对话重新播报。`poll-once` 用于人工 smoke，会处理当前可见的新记录；如果没有事件，先对小爱说一条新的触发语再重试。

如果某些账号/固件无法可靠读到 conversation，可用现实可部署的替代闭环：让米家自动化、快捷指令、Webhook 工具或局域网按钮调用本服务 `/input`，仍由真实小米音箱 TTS 输出。

```bash
curl -s http://127.0.0.1:39281/input \
  -H 'content-type: application/json' \
  -d '{"text":"问 OpenClaw hello","eventId":"webhook-1"}'
```

这条替代路径满足“外部触发 -> runtime connector -> 小米音箱播报”，但不是直接从小爱语音历史读入。

## OpenClaw CLI Diagnostics

```bash
npm run verify:openclaw
npm run verify:openclaw-tts
```

注意：这条路径只用于诊断，不是目标生产架构。目标 OpenClaw 集成应实现为原生 channel plugin，详见 [docs/CHANNEL_GATEWAY_DESIGN.md](docs/CHANNEL_GATEWAY_DESIGN.md)。

- `openclaw agent --help` 可调用。
- CLI 输出解析逻辑可用于 smoke test。
- CLI 调用可能受本机 OpenClaw Gateway、provider、session lock、模型耗时影响，单次耗时可能超过 1 分钟。
- 不要在生产语音链路里为每条用户语音启动 `openclaw agent`。

## 常见故障

- `Missing Xiaomi userId`：设置 `XIAOMI_USER_ID`，必须是数字小米 ID。
- 登录要求验证码：设置 `XIAOMI_PASS_TOKEN`，不要只靠密码。
- 找不到设备：用 `devices` 列表里的 `deviceID`、`miotDID`、name、alias 或 mac 更新 `speaker.deviceId`，必要时打开 `speaker.debug`。
- TTS 返回 false：设备可能不支持 MiNA ubus TTS、离线、DID 选错，或账号 token 失效。
- OpenClaw `Invalid session ID`：当前 adapter 已把 speaker session key 转成 OpenClaw 可接受的 session id；若仍出现，检查是否运行的是旧代码。
- OpenClaw Gateway 1006：先运行 `openclaw doctor`，确认 Gateway、TLS 和 model provider 配置。

## 配置

参考：

- [examples/config.json](examples/config.json)：fake+echo。
- [examples/config.migpt-next.example.json](examples/config.migpt-next.example.json)：真实小米 + OpenClaw CLI 诊断配置模板。
- [examples/xiaomi-secret.example.json](examples/xiaomi-secret.example.json)：本地 secret 模板。
- [docs/XIAOMI_ONBOARDING.md](docs/XIAOMI_ONBOARDING.md)：真实设备验收 runbook。

真实凭据只通过环境变量或本地 secret 文件读取，不要提交仓库。
