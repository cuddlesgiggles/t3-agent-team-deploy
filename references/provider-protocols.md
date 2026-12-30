# 各 Provider 协议细节与逆向笔记

## 1. TeleAgent（星辰，`@mmx-agent` / `@teleai-agent/super-agent-code-windows-x64` v2.7.1）

**结构**
- 桌面版 `D:\teleagent\TeleAgent.exe`（Electron），内核压缩包 `D:\teleagent\resources\super-agent-code-win32-x64.tar.gz`，解包后 `bin\TeleAgent.exe`（约 48MB，Go 编写，基于 OpenCode 魔改的 HTTP 服务）。
- 真实数据目录：`%USERPROFILE%\.local\share\TeleAgent`（不是 `AppData\Roaming\TeleAgent`）；配置目录：`%USERPROFILE%\.config\TeleAgent`；缓存：`%USERPROFILE%\.cache\TeleAgent`。

**启动方式**
- 内核不接受命令行参数（传 `--help` 报 `unknown command`），无参数默认作为服务器启动；端口由环境变量 `SERVER_PORT` 指定（0 为随机，监听 `127.0.0.1`）。
- 完整环境变量通过 **stdin 二进制帧** 传入：`4 字节大端 uint32 长度 + JSON UTF-8 buffer`（`buildEnvPayload`）。
- 必需环境变量：`OPENCODE_CONFIG_CONTENT`（JSON，含 `provider.NewApi`、`enabled_providers:["NewApi"]`、`permission`、`model`、`small_model` 等）、`XDG_DATA_HOME`、`XDG_CONFIG_HOME`、`XDG_CACHE_HOME`、`SUPER_AGENT_APP_DATA_DIR`（设备数据根，指向桌面版 `.local\share\TeleAgent` 以复用 runtimes）、`SUPER_AGENT_APP_CONFIG_DIR`、`TELEAGENT_DATA_DIR`、`TELEAGENT_CONFIG_DIR`、`OPENCODE_CONFIG_DIR`、`USER_AGENT_CONFIG_PATH`、`OPENCODE_MODELS_EXTRA_CONTENT:"{}"`、`OPENCODE_TOOLS_PROVIDER_CONTENT`（NewApi 工具 provider JSON）、`SERVER_PORT`、`SUPER_AGENT_LOG_DIR`、`OPENCODE_CLIENT:"desktop"`、`SUPER_AGENT_SERVER_URL`、`SUPER_AGENT_APP_VERSION:"2.7.1"`、`SUPER_AGENT_LOCAL_SESSION_KEY`、`SUPER_AGENT_AUTH_STATE`、`OPENCODE_DISABLE_CLAUDE_CODE:"1"`、`OPENCODE_DISABLE_AUTOUPDATE:"1"`、`OPENCODE_DISABLE_LSP_DOWNLOAD:"1"`、`OPENCODE_DISABLE_PROJECT_CONFIG:"true"`、`SUPER_AGENT_IGNORE_DOT_GIT:"1"`、`OPENCODE_DISABLE_EXTERNAL_SKILLS:"true"`、`OPENCODE_SHELL_PATH_PERMISSION_MODE:"all"`、`OPENCODE_SERVER_USERNAME/PASSWORD:""`。
- 模型中继配置（内置 `NewApi` provider）：
  ```json
  "NewApi": {
    "id": "new-api", "name": "预置模型",
    "options": {
      "baseURL": "https://agent.teleai.com.cn/superCowork/sapi/api/v1",
      "apiKey": "sk-qvp4m6h9g20uM6PgYP7E",
      "headers": { "X-Route-Target": "ops-gateway" },
      "useSuperAgentAuth": true,
      "timeout": 1200000, "chunkTimeout": 900000
    },
    "models": { "chat-pro": {...}, "chat-flagship": {...}, "chat-flash": {...}, "chat-lite": {...}, "chat-nano": {...}, "kimi-k3.1-pro-a": {...}, "qwen4-max": {...}, "xing4.1-preview": {...} }
  }
  ```
  模型列表来自 `%USERPROFILE%\.config\TeleAgent\users\<ownerDir>\TeleAgent.jsonc` 的 `provider.NewApi.models`。

**本地 HTTP 鉴权（HMAC，ipc-auth）**
- 密钥 `sessionKey`：自己生成的 32 字节随机 `base64url` 字符串，作为 `SUPER_AGENT_LOCAL_SESSION_KEY` 传给内核。
- 请求头：`X-SA-Sign-Version: local-v1`、`X-SA-Timestamp: <Date.now() 字符串>`、`X-SA-Nonce: <12 字节随机 hex>`、`X-SA-Signature: base64url(HMAC_SHA256(key=sessionKey 字符串本身, msg=["local-v1", METHOD大写, pathname+search, timestamp, nonce].join("\n")))`。
- `/ready` 免签名，用于探活。

**登录 token 解密与传递**
- 用户 token 在 `%USERPROFILE%\.local\share\TeleAgent\users\<ownerDir>\app-auth\token.json`：`{version:1, encryptedToken:"<base64>", encrypted:true, scheme:"safe_storage"}`；`current-owner.json` 给出 `ownerDir`。
- `encryptedToken` base64 解码后前缀 `v10`（Chromium OSCrypt AES-256-GCM）：nonce=bytes[3:15]，tag=末 16 字节，ciphertext=bytes[15..len-16]。
- AES-256 密钥来自 `%USERPROFILE%\.local\share\TeleAgent\Local State` 的 `os_crypt.encrypted_key`：base64 解码 → 去掉 5 字节 `DPAPI` 前缀 → Windows DPAPI `CryptUnprotectData`（CurrentUser）得到 32 字节 key。用 Python ctypes 或 PowerShell `ProtectedData.Unprotect`。`scripts/extract-teleagent-key.py` 已实现，写出 base64 key 到 `.oscrypt-key`（不打印明文）。
- token 明文格式 `<tenant>:<jwt>`，可用 JWT payload `exp` 判断是否过期。
- `AppAuthState = { token, deviceId, installId }`（`deviceId/installId` 来自 `.local\share\TeleAgent\app-auth\device-meta.json`），用 `AES-256-GCM(key=SHA256(sessionKey))` 加密为 `{version:"v1", iv, tag, ciphertext}`（均 base64url）JSON 字符串放进 `SUPER_AGENT_AUTH_STATE`。

**ACP 桥接要点**
- 建会话：`POST /session?directory=<encoded cwd>`（body `{title}`）；发消息：`POST /session/:id/prompt_async?directory=...`，body `{model:{providerID:"NewApi",modelID}, parts:[{type:"text",text}]}`（返回 204）。
- 事件流：`GET /event`（带签名）SSE。完成判定：`session.status` 且 `properties.status.type === "idle"`（tool 多步过程保持 busy，最后才 idle）。
- 流式文本坑：**只把 `message.part.delta`（`field === "text"`）作为 `agent_message_chunk`**，并用 `message.updated`（`role==="assistant"`）记录 assistant 消息 ID 过滤；**不要用 `message.part.updated` 的 text 快照**（会带用户消息回显、与 delta 重叠或漏字）。reasoning 用 `part.type==="reasoning"` 的 `part.updated` 差分发 `agent_thought_chunk`。part 完成时若快照比累计 delta 长且前缀一致，补发尾差。
- 取消：`session/cancel` → `POST /session/:id/abort?directory=...`。
- 权限：配置 `permission: {"*":"allow"}` 让工具自动执行；退出时 `taskkill /F /T /PID` 杀内核进程树。

## 2. DeepSeek Harness（dsh）

- npm 全局包 `@deepseek-ai/dsh`（v0.3.0-rc.4），入口 `%APPDATA%\npm\node_modules\@deepseek-ai\dsh\lib\bin.js`；`dsh acp`（=`dsh --profile acp`）是原生 ACP stdio 服务（`authMethods: []`，`agentInfo.name = deepseek-harness-acp`）。
- `DSH_HOME` 默认 `%USERPROFILE%\.dsh`；`.env` 里有 `MAGPIE_GATEWAY_KEY=magpie`；`settings.yaml` 配置 provider；`profiles/acp/cordis.patch.yml` 由 DSH 自动生成。
- `session/new` 不返回 `models`，而是返回 ACP `configOptions`：
  - `{id:"model", category:"model", type:"select", currentValue:'["provider","model"]', options:[{group, name, options:[{value:'["provider","model"]', name}]}]}`
  - 另可能有 `{id:"reasoning_effort"/"thought_level", category:"thought_level", ...}` 推理强度。
  - T3 原生支持这种 `configOptions` 模型选择器（把 `value` 作为模型 slug，切换时发 `session/set_config_option`）。
- **默认模型坑**：DSH 默认模型由 `settings.yaml`/settings store 的 `agent-default-model`（volatile）决定，默认 `deepseek-official`（用 `DEEPSEEK_API_KEY` 环境变量，常失效 → `Invalid token`）；profile patch 的 `cordis.patch.yml` 覆盖不了。
- 实测可用渠道：
  - `deepseek-account`（DeepSeek 官方账号 OAuth，`["deepseek-account","deepseek-flash"]` = DeepSeek-V4.1-Flash，`deepseek-v4-pro`）——**推荐默认**。
  - `magpie`（本地 Magpie 网关 `http://127.0.0.1:3425/v1`，需网关在运行；`auto/deepseek-v4.1-flash`、`auto/qwen4-max`、`group/free` 等 80+ 路由模型）。
- 包装器 `dsh-acp-launcher.mjs`：拦截 T3 的 `session/new` 响应，先向 dsh 发内部 `session/set_config_option`（`configId:"model"`, `value:'["deepseek-account","deepseek-flash"]'`），用返回的 `configOptions` 更新原响应后再回给 T3；不改用户全局 `settings.yaml`。退出时杀进程树（含 DSH 启动的 MCP 子进程）。
- 环境注意：必须传干净 env（无沙箱 `HTTP_PROXY`），并设 `NO_PROXY=127.0.0.1,localhost`、`DSH_HOME`、`MAGPIE_GATEWAY_KEY`。

## 3. 商汤小浣熊（Raccoon / 商汤小浣熊桌面版 v1.3.0）

- 安装目录 `D:\raccoon-ai`，内置原生 ACP 二进制 `resources\box-agent-runtime\bin\box-agent-acp.exe`（box-agent v1.0.7，PyInstaller 打包，标准 ACP stdio，`initialize` 返回 `agentCapabilities.loadSession=true` 等）。
- 配置/登录：`%USERPROFILE%\.box-agent`（`config/config.yaml`、`config/auth.json`、`config/model-profiles.json`、`config/mcp.json`）；桌面端数据 `%APPDATA%\office-raccoon`（`default-session-model-binding.json`、`settings.json`、日志）。
- `auth.json` 结构：`{access_token:"<jwt>", office_identity:"personal"}`；JWT `exp` 可判断有效期。若被平台禁用：`GET https://xiaohuanxiong.com/api/web/llm/v2/model_catalog` 带 `Authorization: Bearer <token>` 会返回 HTTP 403 `{"biz_code":"COMMON_USER_DISABLED","code":200009,"message":"user_disabled_error"}`（假 token 是 401 `AUTH_AUTHORIZATION_VERIFY_FAILED`）。换正常账号在桌面版重登即可刷新 `auth.json`。
- `model-profiles.json`：`profiles` 下按 revision 存多个 hosted profile（`profileId: "hosted:af7c7e00e649e03b"`，含 `apiBase: "https://xiaohuanxiong.com/api/web/llm/v2"`、`apiKey: "box-agent-auth-json"`、`authFile`、`defaultModel`、`contextWindow`、`maxTokens`、`raccoonThinkingModels`）。每次桌面版登录会新建一个最新 revision（按 `createdAt` 选最新）。
- **关键协议**：
  - box-agent 不支持 `session/set_model` / `session/set_config_option`（返回 -32601 Method not found）。
  - 它通过 `initialize` 和 `session/new` 的 `_meta.llmBinding`（camelCase wire 字段；内部解码表 `box_agent.acp.wire_fields` 只接受 camelCase，混入 snake_case 键会报 `Expected ACP field llmBinding at request`）选择 profile 和模型：`{source:"profile", version:2, bindingId, profileId, profileRevision, routingMode:"manual", model, contextWindow, maxTokens}`。
  - 实测在 `session/prompt` 的 `_meta.llmBinding` 中传新模型可以**按回合切模型**（错误响应 `_meta.errorDetails.model` 可验证生效）。
  - `session/new` 响应只有 `{sessionId, _meta}`，没有模型列表；包装器给它补 `models: {currentModelId, availableModels}`，并拦截 T3 的 `set_model`/`set_config_option` 存到内存表，在 `session/prompt` 时注入对应 `_meta.llmBinding`。
  - `session/new._meta` 还需带 `permission_mode:"unrestricted_filesystem"`、`autoApprovePlan/skipPlanApproval: true`、`filesystem_policy`、`workspace_layout` 以贴近桌面端行为。
  - 模型目录 `/api/web/llm/v2/model_catalog` 的 `data.categories[type=chat].models` 给出 `model_name` 与 `visible`；`visible:false` 的内部 `raccoon-*` 模型（`raccoon-090dd3/19b265/405a1c`）在 T3 下拉中隐藏。模型名称可能随登录刷新变化，包装器按 `model-profiles.json` 最新 profile 动态生成列表与默认模型（优先 `sn-sensenova-6-9-flash` / `sn-sensenova-6-8-flash`）。
  - 环境：设 `USERPROFILE`、`PYTHONIOENCODING=utf-8`、`PYTHONUTF8=1`、`NO_PROXY=127.0.0.1,localhost`，并在存在时设置 `BOX_AGENT_PYTHON*`、`BOX_AGENT_NODE/NPM/NPX`、`PLAYWRIGHT_BROWSERS_PATH`、`BOX_AGENT_PLAYWRIGHT_MODULE_PATH`、`NODE_PATH`。

## 4. WorkBuddy 双版本（CN / AI）

- 桌面端本体：`D:\workbuddy`（国内版，workbuddy.cn）与 `D:\WorkBuddyAI`（国际版，workbuddy.ai）；桌面自带 `codebuddy-lite-wb.mjs` 不支持 `--acp` stdio，需独立原生二进制 `codebuddy.exe --acp`（v2.191.6）。
- `codebuddy.exe` 来源：CodeBuddy CLI 发布源 `https://acc-1258344699.cos.accelerate.myqcloud.com/@tencent-ai/codebuddy-code/releases`：`GET /latest` 取版本号 → 下载 `download/<ver>/codebuddy-code_Windows_x86_64.zip`，用 `checksums.txt` 校验 SHA256，解压出 `codebuddy.exe`。
- 认证存储坑：`codebuddy.exe` 走 `FileAuthenticationStorage`，路径为 `os.homedir()/AppData/Local/CodeBuddyExtension/Data/Public/auth/workbuddy-desktop[-ai].info`（明文 JSON，含 accessToken/refreshToken/expiresAt/account），**不受 `CODEBUDDY_CONFIG_DIR` 控制**，只认 `USERPROFILE`。
- `codebuddy-edition-launcher.mjs` 做法：
  - 过滤 `NODE_OPTIONS|BASH_ENV|PYTHONPATH|ELECTRON_RUN_AS_NODE`、`HTTP(S)_PROXY|ALL_PROXY`、`CODEBUDDY_|WORKBUDDY_|ACC_PRODUCT_CONFIG|SANDBOX_`；
  - `CODEBUDDY_CONFIG_DIR` / `WORKBUDDY_CONFIG_DIR` 指向 `T3_DIR/providers/profiles/workbuddy-{cn,ai}`；
  - 注入隔离 `USERPROFILE = T3_DIR/providers/profiles/workbuddy-{cn,ai}-home`；
  - `ACC_PRODUCT_CONFIG_PATH` 指向 `workbuddy-{cn,ai}-product.json`（官方产品端点快照，锁定站点与模型）；
  - `CODEBUDDY_DISABLE_PROXY_CONFIG_FILE=1`、`CODEBUDDY_DISABLE_IDE=1`、`CODEBUDDY_DISABLE_PRODUCT_CACHE=1`、`CODEBUDDY_API_KEY_HELPER_DISABLED=1`、`CODEBUDDY_DISABLE_AUTO_MEMORY=1`。
- 登录助手 `codebuddy-edition-login.mjs <cn|ai>`：ACP `initialize` → `authenticate`（`methodId`：cn=`internal`，ai=`external`）→ 捕获 `_codebuddy.ai/authUrl` 用 `cmd /c start` 开浏览器 → 成功后提示凭据已保存。T3 settings 里 `authMethodId` 也对应 `internal`/`external`。
- 模型建议：国内版用默认；国际版在 T3 模型下拉显式选 `deepseek-v4.1-flash`（实测秒回；默认 `auto`/`hy4.1-flash` 会卡 `model_requesting`；`custom-local:*` 无 Key 会 403）。

## 5. 豆包 Doubao

- 可执行文件 `%LOCALAPPDATA%\doubao_cli\app\current\doubao.exe`（npm 包 `@bytedance/doubao-cli` 安装/更新）。
- 原生 ACP：`doubao.exe acp serve`；`initialize` 必须传非空 `clientInfo.name`，否则 `-32602 Product name is required`（T3 会传）。
- 登录：`doubao.exe login` 终端二维码，约 2 分钟过期，必须用**豆包 App 或飞书 App**扫（微信不行）。`Login-Doubao.cmd` 已做退出码非 0 自动 3 秒刷新二维码循环。

## 6. ZCode（GLM）

- 安装目录 `D:\ZCode`；CLI 入口 `D:\ZCode\resources\glm\zcode.cjs`（用 `E:\T3Code\runtime\node.exe` 跑）；内置 provider 配置 `D:\ZCode\resources\config\provider\zcode-builtin.json`。
- 无原生 ACP，由 `zcode-acp.mjs` 每回合执行 `zcode.cjs --prompt <text> --cwd <cwd> --mode <edit|plan|yolo> --output-format json --locale zh-CN --no-color [--resume <sessionId>]`，解析 stdout JSON 的 `response` 与 `sessionId`；`session/cancel` 杀掉子进程。
- 复用 ZCode 桌面版登录与 GLM 额度，无需登录操作。

## 7. DevEco Code（鸿蒙）

- 可执行文件 `%USERPROFILE%\.local\bin\deveco.exe`（v2.x）；原生 ACP：`deveco.exe acp`；`authMethodId: "opencode-login"`。
- 登录：`deveco providers login -p deveco`（注意是位置参数）；注销：`deveco providers logout deveco`；凭据在 `%USERPROFILE%\.local\share\deveco\auth.json`（可用 `XDG_DATA_HOME` 重定向）。
- `session/new` 不返回 `models.availableModels`，模型选择不走标准 `session/set_model`。
- 由 `providers/deveco-acp-launcher.mjs` 启动（剥掉 `DEEPSEEK_API_KEY/DEEPSEEK_BASE_URL/OPENAI_API_KEY/OPENAI_BASE_URL` 第三方中转环境变量）：存在这些变量时 deveco 会挂出 `deepseek/*`、`openai/*` 第三方模型并默认选 `openai/gpt-5.6-terra-pro`，中转无渠道时线程 run 显示 completed 却无回复；剥掉后只保留官方模型 `deveco/DeepSeek-V4.1-Flash-1214` 并默认选中。`DEVECO_KEEP_RELAY_ENV=1` 可保留原环境变量。
- 若提示账号被平台封停（`Your account has been temporarily suspended due to multiple anomalous usage records`），只能换号或等解封；部署默认 `enabled:false`。

## 8. Antigravity（Google，`agy.exe` v1.6.2）

- 桌面 IDE `Antigravity.exe`（`%LOCALAPPDATA%\Programs\antigravity`）本身不是 ACP 服务。官方 ACP CLI 为 `agy.exe`（来自 ACP Registry `antigravity` 条目：`https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json`）。
- 已验证固定版本 `1.6.2-5702762789470208` 直链：`https://storage.googleapis.com/antigravity-public/antigravity-cli/1.6.2-5702762789470208/windows-x64/cli_windows_x64.exe`，大小 `332,987,400` 字节，SHA256 `3f01a04dff7563f0d88090016de55a3efcbc30fce91b129b0e74565474eb1054`（Google 桶直连下载即可，317MB，务必下载到 `.part`/`.download` 并校验 SHA256 后再改名）。
- ACP 启动：`agy.exe acp --process-per-session`（可加 `--dangerously-skip-permissions`）。`initialize` 的 `authMethods`：`oauth-personal`（Continue with Google）、`gemini-api-key`、`agent-platform`（Gemini Enterprise）。
- 未登录时 `session/new` 返回 `-32000 Authentication required`；T3 缓存为 `status:"warning"`、`auth.status:"unauthenticated"`、`setup.canAuthenticate:true`（T3 界面会出现 Continue with Google 登录入口）。
- 登录命令：`agy.exe login`（支持 `--no-browser` 打印授权 URL 后手动粘贴码、`--status` 查状态）。登录与推理均需网络可达 Google OAuth（`oauth2.googleapis.com` / `daily-cloudcode-pa.googleapis.com`）；启动器支持 `AGY_PROXY_URL` 环境变量注入 `HTTP_PROXY`/`HTTPS_PROXY`。

## 9. PhanthyWork（`phanthy-codeo.exe` v0.2.23，OpenCode 分支）

- 桌面版目录（如 `D:\PhanthyWork`）下核心二进制 `phanthy-codeo.exe`；配置 `~/.config/phanthy-codeo`，数据库 `~/.local/share/phanthy-codeo/opencode.db`。
- 官方 ACP：`phanthy-codeo.exe acp`。`initialize` 成功，`authMethods:[opencode-login]`；`session/new` 通过 `configOptions` 返回：
  - `model`（21 个 `phanthy/*` 模型，默认 `phanthy/kimi-k3.1-pro`）、`effort`（`low/high/max/default`）、`mode`（`build/plan`）。T3 原生支持 `configOptions` 下拉。
- **套餐隔离（重要）**：直接通过 ACP/CLI 发消息会返回 HTTP 402 `missing_or_expired_plan`：「免费用户不支持使用 CLI，请升级到付费套餐后重试。」
- 桌面版为何能用：桌面链路是 `PhanthyWork.exe` → `claude-sidecar.exe server` → `phanthy-codeo.exe serve --desktop`（需 `PHANTHY_CODEO_SERVER_PASSWORD`）。sidecar 用本地私钥签发 `x-phanthy-proof-signature` 防伪签名头转发到 `https://code.phanthy.com`，云端据此允许桌面计费放行。
- **工程决策**：不伪造 proof 签名、不绕过商业套餐限制。Skill 按官方原生 `acp` 接入；免费账号下 T3 能列出全部模型并在发消息时收到明确的套餐升级报错，升级付费套餐后立即可用。

## 10. SCnet（超算互联网「计算服务」客户端，OpenClaw 分支本地 Agent）

- 桌面程序：`D:\scnet-client\计算服务.exe`（路径随安装位置不同，桥接器会在管道不可达时尝试拉起 `SCNET_APP_EXE`）。
- 运行描述文件：`%APPDATA%\scnet-client\cli\runtime.json`（客户端运行时生成），含 `{ socketPath: '\\.\pipe\...', token, protocolVersion:2, pid }`。
- 协议（命名管道 + JSON Lines）：
  - 单次请求（每次新建 `net.createConnection(socketPath)` 连接）：发一行 `{"id":uuid,"method":...,"payload":...,"token":desc.token,"acceptResultChunks":true}\n`。
  - 响应帧：`type:"result"`、`type:"result_chunk"`（`data` 为 base64 分片，需拼回 JSON）、`type:"end"`（流结束，解析 result 或拼接后的 chunk）、`type:"error"`。
  - 能力调用统一外层方法 `agent.invoke`，payload 形如 `{ operation:"<cap>", input:<args对象，仅在有参数时传>, confirmation:{confirmWrite:true,confirmNetwork:true,confirmDestructive:true} }`。注意：`input` 字段值就是能力的参数对象本身（例如 `sessions.open` 传 `{sessionId, messageLimit:50}`，`chat.prompt` 传 `{sessionId, input:{message}}`，`projects.create` 传 `{input:{name, workspaceDir}}`）；无参数能力（如 `runtime.status`、`projects.list`）**不要传 `input`**（否则报 `payload field ...` 或 `payload is not allowed`）。
  - 返回帧的 `payload` 是能力信封 `{ok, value, failure}`：`!ok` 时读 `failure.code` / `failure.message`；`ok` 时取 `value`。注意不同能力的 `value` 结构不同：`sessions.create` 返回快照 `{session:{id,workspaceDir,...}, messages, busy, model, scope}`；`projects.create` 的 `value` 直接就是项目对象 `{id, name, workspaceDir, ...}`；`projects.list` 的 `value` 是数组。
- 事件订阅：在同一管道连接上发 `{id:uuid, method:"events.subscribe", token:desc.token}\n`（无 payload）。ack 之后持续推 `{type:"event", event, payload}`，有用事件：`agent:session-message-update`、`agent:session-snapshot`（`payload.patch.messages` 中 assistant 消息含 `blocks:[{type:"text",text}]`、`turnStatus`、`turnFailure`；`busy` 在 `payload.patch.state.busy` 或顶层）。
- 常用能力：
  - 模型目录：`~/.sclaw/agent/models.json` 的 `providers.scnet.models` + `visibleModelIds`（31 个模型，`providerId` 固定 `"scnet"`），默认模型在 `settings.json` 的 `defaultModel`（通常 `SCNet-Max`）。
  - 建会话：`sessions.create` 参数 `{model:{providerId:"scnet",modelId}, scope:{type:"project",projectId}}` 或 `{type:"global"}`。`scope.type="project"` 会让 `session.workspaceDir` 精确等于项目目录。
  - 项目映射：`projects.list` 找 `canonicalWorkspaceDir`（或 `workspaceDir`）匹配 cwd 的项目；找不到则 `projects.create`（部分系统目录如 `Temp`、用户根目录会被拒 `project.workspace_not_allowed`，此时回退 `scope:{type:"global"}` 并在 prompt 末尾追加当前工作目录说明）。
  - 切换模型：`sessions.set-model` 参数 `{sessionId, model:{providerId:"scnet",modelId}}`（桥接器同时支持 `session/set_model` 与 `session/set_config_option`）。
  - 发消息/中止/清理：`chat.prompt`（非阻塞返回快照）、`chat.abort`、`sessions.open`（轮询，返回 `messages` / `busy` / `awaitingConfirmation` / `lastTurnOutcome`）、`operations.list` + `operations.approve-and-execute`（自动批准待确认工具操作）、`sessions.delete`（清理会话，避免测试残留）。
- 完成判定：`busy===false` 且最后一条新 assistant 消息 `turnStatus` 为终态或 `lastTurnOutcome.status` 终态（连续两次轮询确认）。失败时 `lastTurnOutcome.status==="failed"` / `turnFailure.code==="model.quota_exceeded"` / HTTP 402 `Insufficient Balance` → 桥接器向 T3 发送中文余额提示文本块并以 `end_turn` 结束。

## 11. Grok（xAI Grok Build CLI）

- 本机安装如 `D:\grok\bin\grok.exe`；数据目录 `~/.grok`（常是指向真实 `GROK_HOME` 目录的符号链接，如 `D:\grok\home`；桥接包装器用 `fs.realpathSync` 解析后通过环境变量 `GROK_HOME` 传给子进程）。
- 官方 ACP 子命令是 **`grok agent stdio`**（不是 `grok acp`）。
- **为什么不能用 T3 内置 `driver:"grok"`**：T3 v0.1.17 服务端源码中 `resolveProviderInstanceEnabled` 对 `driver==='grok'` 硬编码返回 `false`（legacy 驱动已废弃）。必须配置为 `driver:"acpRegistry"`、`config.source:"local"`、`commandPath: node.exe`、`commandArgs:[grok-acp-launcher.mjs]`，即稳定工作（T3 缓存 `status:"ready"`）。
- `session/new` 返回 `models`（`grok-4.6` 默认、`grok-4.5`）和 `configOptions`（`model` 下拉 + `reasoning_effort`：`xhigh/high/medium/low`）。`initialize` 的 `authMethods`：`cached_token`、`grok.com`。
- 鉴权与网络：`~/.grok/auth.json` 的 OIDC token 过期后，`session/new` 可能仍通过 `cached_token` 成功建会话，但 `session/prompt` 会在尝试向 `auth.x.ai` 刷新 token 时超时/失败。必须保证外网代理可通 `auth.x.ai`（Clash 等本地代理节点有效），必要时执行 `grok login` 重登，或在 `grok-acp-launcher.mjs` 中设置环境变量 `GROK_PROXY_URL=http://127.0.0.1:<port>`（包装器会转成 `HTTP_PROXY`/`HTTPS_PROXY` 传给 grok 子进程）。
