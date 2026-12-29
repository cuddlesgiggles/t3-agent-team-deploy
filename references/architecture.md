# T3 Code 多 Agent 团队架构与工作流

## 1. T3 Code 如何接入外部 Agent

- T3 Code（v0.1.17，桌面端 Electron + 本地服务 `127.0.0.1:<port>`）通过 `T3CODE_HOME/userdata/settings.json` 的 `providerInstances` 管理 Provider。
- 每个自定义本地 Agent 的配置形如：

```json
{
  "driver": "acpRegistry",
  "displayName": "TeleAgent (星辰)",
  "enabled": true,
  "usageAccess": "allowed",
  "config": {
    "source": "local",
    "agentId": "",
    "commandPath": "E:/T3Code/runtime/node.exe",
    "commandArgs": ["E:/T3Code/bridges/teleagent-acp.mjs"],
    "authMethodId": "",
    "distribution": "auto",
    "customModels": []
  }
}
```

- T3 以 **ACP（Agent Client Protocol）v1 over stdio JSON-RPC** 启动 `commandPath + commandArgs`：发送 `initialize`、`session/new`、`session/prompt`、`session/cancel`、`session/set_model` / `session/set_config_option`，接收 `session/update`（`agent_message_chunk`、`agent_thought_chunk`、`tool_call` 等）与 `session/request_permission` 请求。
- T3 会热加载 `settings.json`（文件监听）。每次同步会调用 `AcpRegistryDriver.checkProviderStatus` 拉起一次 Provider 进程做 ACP 握手探测，结果缓存到 `T3CODE_HOME/caches/<providerId>.json`（`status: "ready"`、`models`、`version`、`checkedAt`）。
- **同内容重写 `settings.json` 不一定触发重新探测**；要让 T3 重新探测，改一处配置（例如把 `enabled` 切 `false` 再切 `true`）或重启 T3。
- T3 模型列表来源（`normalizeAcpRegistryLiveConfiguration`）：
  - 若 `session/new` 返回 `models.availableModels`，用 `{modelId, name, description}`，`currentModelId` 对应 `isDefault`；
  - 或若返回 ACP `configOptions` 里 `category:"model"` 的 `select`（如 dsh），把每个 option 的 `value` 当模型 slug，`set_model` 时自动转成 `session/set_config_option`。
  - `configOptions` 中 `category:"thought_level"`/`role:"reasoning"` 会成为模型的推理强度选项（如 dsh 的 Reasoning effort）。

## 2. 为什么要桥接器 / 启动器

不是每个 Agent 都原生支持标准 ACP，或直接启动会被环境污染：

| Provider | 缺口 | 解决方式 |
|---|---|---|
| ZCode | 只有 `zcode.cjs` CLI，没有原生 ACP | `zcode-acp.mjs`：每回合 `spawn zcode.cjs --prompt --cwd --mode --output-format json`，解析 `sessionId` 续聊 |
| 豆包 | 原生支持 `doubao.exe acp serve` | 直接配置，无需桥接 |
| WorkBuddy CN/AI | 桌面版内置 CLI 不支持 `--acp`；需锁定国内/国际站；token 存 `os.homedir()` 下易串号 | 独立 `codebuddy.exe --acp` + `codebuddy-edition-launcher.mjs`：过滤污染环境变量、注入隔离 `USERPROFILE` 与 `ACC_PRODUCT_CONFIG_PATH` 产品快照 |
| TeleAgent | 内核是 Go HTTP/SSE 服务（OpenCode 魔改），无 ACP | `teleagent-acp.mjs`：stdin 二进制帧传 env、本地 HMAC 签名 HTTP、SSE 转发为 ACP chunk |
| dsh | 原生 `dsh acp`，但默认模型指向失效的 API Key 渠道，且模型切换走 `configOptions` | `dsh-acp-launcher.mjs`：干净 env + 拦截 `session/new` 响应后自动 `session/set_config_option` 切到可用默认模型 |
| 小浣熊 | 内置 `box-agent-acp.exe` 原生 ACP（Box-Agent 1.0.10），不支持 `set_model`，模型/鉴权靠 `_meta.llmBinding`（**camelCase wire 字段**，混入 snake_case 会被判 `Expected ACP field llmBinding at request`） | `raccoon-acp-launcher.mjs`：在 initialize/session/new/prompt 的 `_meta` 注入 camelCase `llmBinding`/`hostClientInfo`/`permissionMode`/`filesystemPolicy`/`workspaceLayout` 等，把托管模型列表补进 `session/new` 响应，并在每回合 `session/prompt` 注入所选模型 |
| DevEco | 原生 `deveco.exe acp` | 直接配置，首次接入默认停用（已登录启用后保留） |
| Antigravity | 官方 ACP 二进制是独立 `agy.exe`（317MB，不在桌面 IDE 内；桌面 IDE 只是 Electron 壳） | `deploy.mjs` 从 ACP Registry / Google 桶下载并校验 SHA256 到 `providers/antigravity/agy.exe`；`antigravity-acp-launcher.mjs` 干净 env 运行 `agy.exe acp --process-per-session`（支持 `AGY_PROXY_URL`） |
| PhanthyWork | 核心 `phanthy-codeo.exe` 原生支持 `acp`；桌面版的 sidecar 私有 proof 签名是付费隔离墙 | `phanthy-acp-launcher.mjs` 包装 `phanthy-codeo.exe acp`（干净 env，复用 `~/.config/phanthy-codeo` 与 DB）；不伪造 sidecar 签名，套餐限制如实透传 |
| SCnet | 超算「计算服务」是 Electron 桌面客户端，Agent 能力走本地命名管道 RPC（`agent.invoke`），无 CLI ACP | 自写 `bridges/scnet-acp.mjs`：直连 `runtime.json` 的 `socketPath`（带 `token`）调 `sessions.*`/`chat.*` 能力，映射 cwd→SCnet project，`events.subscribe` + 1.2s 轮询双保险提取增量，退出时 `sessions.delete` 清理会话 |
| Grok | 官方 CLI `grok agent stdio` 原生 ACP，但 T3 内置 legacy `grok` 驱动被源码硬编码禁用（`driver==='grok'` 恒 disabled） | `grok-acp-launcher.mjs` 通过 `driver:"acpRegistry", source:"local"` 启动 `grok.exe agent stdio`，注入 `GROK_HOME` 与干净 env，支持可选 `GROK_PROXY_URL` |

## 3. 沙箱环境继承坑（最重要的工程纪律）

在 WorkBuddy / 沙箱 AI 会话中直接 `spawn` 出来的进程会继承 `CODEBUDDY_*`、`WORKBUDDY_*`、`HTTP_PROXY`、`NODE_OPTIONS`、`BASH_ENV`、`ACC_PRODUCT_CONFIG_PATH`、`SANDBOX_*` 等变量，导致：

- WorkBuddy/codebuddy 读到本体会话 token → `Authentication required` 或读到错账号；
- axios 在带 `HTTP_PROXY` 时 `setProxy` 报 `instanceof URL` 错误；
- `reg.exe` / 部分系统调用被沙箱黑名单拦截，退出码 5；
- 本地服务（如 Magpie `127.0.0.1:3425`）被代理劫持。

解决：
1. **T3 本身**通过 `tools/launch-t3-clean.mjs`（或 `Start-T3-Clean.cmd`）启动：它只保留 `ALLUSERSPROFILE`、`APPDATA`、`COMPUTERNAME`、`ComSpec`、`HOMEDRIVE/HOMEPATH`、`LOCALAPPDATA`、`OS`、`ProgramFiles*`、`SystemRoot`、`TEMP/TMP`、`USERPROFILE`、`windir` 等白名单变量，再设置干净的 `PATH` 和 `T3CODE_HOME`。
2. **各启动器/桥接器**再自建最小 env（见模板），不直接 `...process.env`；仅按需传入 `DSH_HOME`、`MAGPIE_GATEWAY_KEY`、`PYTHONUTF8` 等。
3. 需要弹窗给用户登录的脚本（`Login-*.cmd`）由用户双击或在资源管理器启动，不要从沙箱终端拉起。

## 4. 并行多 Agent 工作方式

- **图形界面**：左侧 Projects 添加仓库；每个 Thread 顶部选不同 Provider，开启 Worktree 隔离；适合分工（需求/文档/实现/审查/鸿蒙）。
- **命令行并行**（T3 桌面端已运行）：

```powershell
$env:T3CODE_HOME = "E:\T3Code\home"
t3 project add "D:\your-repo"
t3 thread start "D:\your-repo" "任务说明" --provider zcode --model zcode-default --worktree main --branch task-zcode --wait
t3 thread start "D:\your-repo" "任务说明" --provider workbuddy --worktree main --branch task-wb-cn
t3 thread start "D:\your-repo" "任务说明" --provider workbuddyai --model deepseek-v4.1-flash --worktree main --branch task-wb-ai
t3 thread start "D:\your-repo" "任务说明" --provider teleagent --model chat-pro --worktree main --branch task-ta
t3 thread start "D:\your-repo" "任务说明" --provider dsh --model '["deepseek-account","deepseek-flash"]' --worktree main --branch task-dsh
t3 thread start "D:\your-repo" "任务说明" --provider raccoon --model sn-sensenova-6-9-flash --worktree main --branch task-rcc
t3 thread list / t3 thread show <id> / t3 thread send <id> "追加指令" --wait / t3 thread configure <id> --provider dsh --model ...
```

- **跨 Agent 委派**：在允许 Bash 的线程里让 Agent 调 `t3 thread start ... --wait` 派子线程给另一个 Provider，并等待结果。
- **Workflows**：`settings.json` 开启 `workflowsEnabled` 后可在 Labs/Workflows 配置多阶段流水线（需求→实现→审查→适配）。
- **清理**：测试项目用 `t3 project remove <id> --force`；它会把项目软删并删除其全部线程。不要删用户自己的项目。

## 5. 各 Provider 隔离目录一览

| 位置 | 用途 |
|---|---|
| `T3CODE_HOME/userdata/settings.json` | T3 服务端配置（providerInstances） |
| `T3CODE_HOME/caches/<id>.json` | Provider 状态/模型缓存 |
| `T3CODE_HOME/userdata/statev2.sqlite` | T3 项目/线程/消息数据库（只读排查可用 SQLite） |
| `T3_DIR/providers/profiles/workbuddy-cn[-home]`、`workbuddy-ai[-home]` | WorkBuddy 双版本隔离配置/认证目录 |
| `T3_DIR/providers/profiles/workbuddy-{cn,ai}-product.json` | 官方产品端点快照（锁定国内/国际站） |
| `T3_DIR/providers/profiles/teleagent` | TeleAgent 桥内核数据/配置/日志/工作区（不污染桌面版会话库） |
| `T3_DIR/providers/profiles/raccoon/workspace` | 小浣熊桥默认工作区 |
| `T3_DIR/providers/teleagent/bin/TeleAgent.exe` + `.oscrypt-key` | 解包的 TeleAgent Go 内核与 DPAPI 解出的 OSCrypt 密钥 |
