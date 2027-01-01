# 故障排查速查表

| 症状 | 可能原因 | 修复 |
|---|---|---|
| T3 里 Provider 显示未连接 / 一直 `Checking...` | 进程被沙箱环境污染；或刚改完 settings 未触发探测 | 用 `Start-T3-Clean.cmd` 重启 T3；把 `settings.json` 里该 Provider `enabled` 切 `false` 再切 `true` 触发重探；查看 `home/logs/server.trace.ndjson` 与 `caches/<id>.json` |
| Provider 探测超时或报 `Authentication required` | T3 从沙箱终端启动，继承 `CODEBUDDY_*` / `HTTP_PROXY` / `NODE_OPTIONS` / `BASH_ENV`；或 WorkBuddy 读到了本体 token | 用 `tools/launch-t3-clean.mjs` 启动 T3；确认 launcher 过滤了这些变量并注入隔离 `USERPROFILE`；测试脚本用最小干净 env |
| `setProxy` / `instanceof URL` 异常 | 进程带 `HTTP_PROXY` 运行 axios 的 codebuddy | 启动器删除 `HTTP(S)_PROXY|ALL_PROXY`；本地服务设 `NO_PROXY=127.0.0.1,localhost` |
| 子进程退出码 5、`reg.exe` 失败 | 沙箱黑名单拦截系统调用 | 通过 `explorer.exe` / `launch-t3-clean.mjs` 脱离沙箱进程树运行 |
| 豆包 `-32602 Product name is required` | ACP `initialize` 没传 `clientInfo.name` | 用 T3（会传）或测试客户端补 `clientInfo:{name:"t3-test",version:"1"}` |
| 豆包扫码二维码很快失效 / 登录失败 | 二维码约 2 分钟过期；用微信扫无效 | 用 `Login-Doubao.cmd`（自动刷新二维码），用豆包 App 或飞书 App 扫 |
| WorkBuddy 国内版登录成功但 T3 仍 `Authentication required` | token 写到了共享全局路径（`AppData\Local\CodeBuddyExtension\...`）或启动器未隔离 `USERPROFILE`；或测试进程带 `CODEBUDDY_*` 污染 | 确保 `codebuddy-edition-launcher.mjs` 设置隔离 `USERPROFILE`；`Login-WorkBuddy.cmd` 重新登录；测试脚本用干净 env |
| WorkBuddy AI 国际版 `session/prompt` 卡在 `model_requesting` 60s+ | 默认 `auto` / `hy4.1-flash` 在国际站渠道慢/卡 | T3 模型下拉显式选 `deepseek-v4.1-flash` |
| WorkBuddy AI 报 `403 custom_model_auth` | 选了 `custom-local:*` 本地自定义渠道模型但隔离 profile 无 Key | 改选官方模型（`deepseek-v4.1-flash`） |
| WorkBuddy 报 `Invalid token` / 无法登录 | 登录凭据过期（`expiresAt`） | 双击 `Login-WorkBuddy.cmd` / `Login-WorkBuddyAI.cmd` 重登 |
| TeleAgent 报「请先打开 TeleAgent 桌面版重新登录」 | `auth.json` 的 JWT `exp` 已过期，或 `.oscrypt-key` 缺失/不匹配 | 打开 TeleAgent 桌面版登录刷新 token；重跑 `extract-teleagent-key.py` 或 `deploy.mjs`；重启 T3 |
| TeleAgent 回复中混入用户提问/重复/漏字 | 用了 `message.part.updated` 快照发 chunk | 只把 `message.part.delta`（`field==="text"`）发 `agent_message_chunk`，并按 assistant 消息 ID 过滤（模板已实现） |
| TeleAgent 内核启动即退出或报 missing required path env | 未用 stdin 二进制帧传 env，或缺 `XDG_*`/`SUPER_AGENT_*` 必填路径变量 | 按 `references/provider-protocols.md` 的 env 清单与 `4字节BE长度+JSON` 帧传参 |
| dsh 发消息报 `Invalid token` | 默认模型是 `deepseek-official`（本机 `DEEPSEEK_API_KEY` 失效） | 用 `dsh-acp-launcher.mjs` 自动切 `["deepseek-account","deepseek-flash"]`；在 T3 下拉避开「DeepSeek API / deepseek-official」分组 |
| dsh 选 Magpie 模型报错 | 本地 Magpie 网关 `127.0.0.1:3425` 未运行 | 启动 Magpie 桌面版；或改选 `deepseek-account` 官方账号直连模型 |
| dsh 模型下拉为空/只有 default | 启动器 `session/new` 拦截逻辑异常或 DSH 版本变化 | 直接运行 `dsh acp` 检查 `session/new` 返回的 `configOptions`；确认 `dsh-acp-launcher.mjs` 已渲染最新路径 |
| 小浣熊报 `403 当前账号无权访问该模型或接口` | 账号被平台禁用（`/model_catalog` 返回 `COMMON_USER_DISABLED`）或选了未开通/已下架模型 | 打开小浣熊桌面版换正常账号重登（刷新 `.box-agent\config\auth.json`）后重启 T3；模型选当前目录里存在的（如 `sn-sensenova-6-9-flash`） |
| 小浣熊模型列表是旧的 / 缺新模型 | 桌面版登录后 `model-profiles.json` 更新但 T3 缓存未刷新 | 包装器会自动读取最新 profile；在 T3 里把 raccoon `enabled` 切 false/true 触发重探或重启 T3 |
| 小浣熊 `session/set_model` 返回 -32601 / `Expected ACP field llmBinding at request` | box-agent 不支持该方法 | 由 `raccoon-acp-launcher.mjs` 拦截并在 `session/prompt._meta.llmBinding`（camelCase）注入所选模型（不要直接改 T3 配置直连 exe） |
| SCnet 报 `The ACP agent could not create a test session` / `无法连接 SCnet 本地服务` / `Provider has no credential` | ① 桥的 `MODELS_JSON/SETTINGS_JSON` 指向不存在的 `~/.sclaw`（如被改成 workbuddy-ai-home 隔离目录）→ 桥启动即 ENOENT；② 桌面客户端「计算服务.exe」未运行（`runtime.json` 的 pid 已死）；③ 桥自动拉起客户端时继承了 `ELECTRON_RUN_AS_NODE=1`，Electron 客户端以 Node 模式启动后立刻退出（exit code 9 / bad option） | 确认 `bridges/scnet-acp.mjs` 的 `MODELS_JSON/SETTINGS_JSON` 为 `C:/Users/<用户>/.sclaw/agent/...`（模板 `{{HOME}}` 渲染值）；确保桥 spawn 客户端时 `delete clientEnv.ELECTRON_RUN_AS_NODE`（v1.5.23 模板已带）；手动打开 `计算服务.exe` 并确认已登录，或等桥自动拉起后把 T3 里 scnet `enabled` 切 false/true 触发重探（cache 变 `ready`） |
| 小浣熊 agent 无法交接：调用 `delegate_task` / `orchestrator_capabilities` 报「未找到」，或终端回退打印 `T3_ACP_UNAVAILABLE` | ① box-agent 忽略 ACP `session/new.mcpServers`，只从 `~/.box-agent/config/mcp.json` 加载 MCP；② box-agent 不向 stdio MCP 子进程传递自身环境变量；③ launcher 原先未转发 T3 的 `T3_ACP_MCP_*` 回退环境变量 | 新版部署会：在 `mcp.json` upsert `t3-code` 代理入口、渲染 `bridges/raccoon-t3-mcp-proxy.mjs`、launcher 在 `session/new` 按 box-agent pid 写 `<T3>/home/raccoon-t3-mcp/box-<pid>.json` 且转发 `T3_ACP_MCP_*`；更新后重启 T3（或结束旧的 raccoon launcher 进程）再开新线程即可；桌面版小浣熊里该入口无上下文时为无工具空桩，不影响使用 |
| 小浣熊调 T3 的 `tool_search` / `tool_call` 冲突 | box-agent 自带同名本地工具，MCP 同名会冲突（服务器被标 `EXECUTION_UNAVAILABLE`） | 代理把 T3 侧暴露为 `t3_tool_search` / `t3_tool_call`（调用时自动映射回原名），其余 `orchestrator_capabilities` / `delegate_task` / `task_status` 保持原名 |
| DevEco 线程 run 显示 completed 但没有任何回复（deveco.log 报 `Response Reset by EdgeOne` / `No available channel for model ...`） | 本机 `DEEPSEEK_API_KEY`/`OPENAI_API_KEY`/`*_BASE_URL` 指向的第三方中转站无可用渠道，deveco 把 `deepseek/*`、`openai/*` 模型挂进列表并默认选 `openai/gpt-5.6-terra-pro` | 让 deveco 走 `providers/deveco-acp-launcher.mjs`（部署脚本默认），启动前剥掉 `DEEPSEEK_API_KEY/DEEPSEEK_BASE_URL/OPENAI_API_KEY/OPENAI_BASE_URL`，只用官方模型 `deveco/DeepSeek-V4.1-Flash-1214`；已开的旧线程用 `t3 thread configure <thread> --provider deveco --model deveco/DeepSeek-V4.1-Flash-1214` 切模型；中转恢复后可设 `DEVECO_KEEP_RELAY_ENV=1` |
| Trae CN / magpie `trae-cn/*` 报 `429 access_rejected [U002] (code 4011)` | 自 2026-12-26 起 Trae CN 拒绝非其官方客户端签名的请求，重新登录或更换账号无效（magpie 插件 plugins#2998）；与 T3 或桥无关，直接调 `http://127.0.0.1:3425/v1/messages` 也复现 | 等待 magpie trae-cn 插件更新；期间改用 magpie 中可用的其他 vendor（`auto/glm-5.3-flash`、`group/*`、`autoclaw*`、`astudio/*`、`opencode-zen-free/*`、`our-free-model/*`、`doubao/*` 等）；`traecn` provider 已接入但**默认停用（`enabled:false`）**，待上游恢复后加 `--enable-traecn` 重新部署或手动改 `enabled=true` |
| Trae CN 桌面端 SOLO（`traecnui`）在 T3 里选不了/发消息报「Trae CN 页面未就绪（未找到工作台窗口）」或切模型报「界面切换失败」 | ① 旧版桥只匹配 URL 含 `workbench` 的页面和 `button.icd-model-select-trigger`，而新版 SOLO 页面是 `.../solo/solo-lite.html`、模型下拉是 `button.core-model-select-trigger`；② 窗口最小化/被其他窗口遮挡时真实鼠标点选打不开 Radix 下拉；③ 误在「模型管理」设置页上做真实鼠标点击 | 用当前模板重新部署 `traecn-ui-acp.mjs`（1.1.0+：兼容新旧 SOLO UI；模型下拉改用合成 Pointer 事件打开/点选，最小化也能切模型且不会误点下层界面；模型名优先读 `.core-model-select-model-item-name`）；`bridges/traecn-ui-acp.mjs.bak-*` 为旧版备份；更新后重启 T3 让 provider 重探 |
| Trae CN 停在「模型管理 / 添加模型 / 通过服务商添加（选择服务商）」页面或弹窗时，T3 报「桥接不会在设置页上操作」 | 桥接检测到设置页/弹窗（`.icu-settings-title-content` / `.back-to-app-container` / `.icd-modal-*`）后主动拒绝操作并跳过模型列表刷新，避免干扰用户配置服务商与自定义模型（`session/new` 仍返回上次已知模型列表） | 在 Trae CN 里点返回回到对话界面后重试；通过服务商添加的自定义模型会出现在模型下拉的「自定义模型 / 高级模型 / 超级模型」分组，下次 `session/new` 刷新时一并纳入 T3 可选模型（description 带分组名） |
| zcode 线程偶发 `[ZCode 执行失败] Error: Turn execution failed` 或耗时数分钟 | ① ZCode CLI 默认加载 `~/.agents/skills` 下 1200+ 共享 skill，单次 `--prompt` 注入约 21 万 tokens（30~90 秒）；② magpie `auto/*` 路由可能落到 U002 的 trae-cn；③ 真实 `~/.zcode/v2/provider_config.json` 会被 ZCode 桌面端改写 | zcode 桥已隔离用户目录到 `<T3>/home/zcode-t3`（只带 `~/.zcode/skills` 约 176 个，实测 2.3 万 tokens / 12~14 秒），临时模型切换只写隔离副本；模型列表把已验证可用 vendor 排前，`zcode-default` 回退 `autoclaw-cn/zai_glm-5.4`；仍建议选具体 vendor 而非 `auto/*` |
| zcode 线程发消息后瞬间失败 `Provider error: spawn ENAMETOOLONG` | fork/交接/长消息的 prompt 超过 Windows CreateProcess 命令行 32767 字符上限，而桥把整段 prompt 作为 `--prompt` 参数传给 ZCode CLI | 新版 zcode 桥对超过 6000 字符的 prompt 改写为 `<T3>/home/zcode-t3/prompt-inbox/prompt-<uuid>.txt` 并用官方 `--attach` 传入（命令行只留短指令），结束后自动清理；更新桥后需重启 T3（或结束旧的 `zcode-acp.mjs` 进程）使其重新加载 |
| zcode 线程长时间「思考中」不输出任何文字 | 旧桥用 `--output-format json`，ZCode CLI 只在整轮结束后一次性输出；大任务首 token 可能要几十秒到数分钟，T3 侧完全看不到进度 | 新版 zcode 桥改用 `--output-format stream-json`：文本增量实时回传 `agent_message_chunk`，推理与工具调用作为 `agent_thought_chunk` 进度回传 |
| DevEco 返回 `temporarily suspended due to multiple anomalous usage records` | 华为账号被平台风控封停 | 换未封禁华为号：`deveco providers logout deveco` → `Login-DevEco.cmd` 重登（新号登录后 `caches/deveco.json` 会变 ready，`deploy.mjs` 保留 `enabled:true`）；或等解封；封停期间改 `enabled:false` |
| 改完 `settings.json` T3 没反应 | 同内容重写不触发 watcher | 改一处内容（切换 `enabled`）或重启 T3；确认 `T3CODE_HOME` 指向正确目录 |
| `t3` 命令找不到或报连不上 server | 未设置 `T3CODE_HOME` 或 T3 桌面端未运行 | `setx T3CODE_HOME "E:\T3Code\home"` 并重开终端；先启动 T3 桌面端 |
| 用户 T3 侧栏看不到自己的项目（如 `duodao`） | T3 侧栏主列表是线程列表，项目名下 0 线程时不显示 | 侧栏 `Projects` 下拉筛选该项目，在其中新建第一个线程 |
| 测试后残留测试项目/线程 | 未清理 | `t3 project remove <id> --force`（官方命令，删除项目及其全部线程）；同时删除临时工作目录与测试脚本 |
| 残留 TeleAgent/box-agent/dsh 子进程 | 启动器退出未杀进程树 | 启动器退出时执行 `taskkill /F /T /PID <childPid>`；手动排查用 PowerShell `Get-CimInstance Win32_Process` 按命令行过滤，勿误杀用户桌面端进程 |
| Antigravity 状态为 `warning` / `unauthenticated` 或 `-32000 Authentication required` | `agy.exe` 尚未登录 Google 账号，或代理无法访问 `oauth2.googleapis.com` | 确认外网代理节点可用后双击 `Login-Antigravity.cmd`（或 T3 中点 Continue with Google）；可用 `set AGY_PROXY_URL=http://127.0.0.1:7897` 后再登录 |
| Antigravity 启动报找不到 `agy.exe` | 只装了 Antigravity 桌面 IDE，没有 ACP CLI `agy.exe`（两者是不同的二进制） | 重跑 `deploy.mjs --only antigravity --install-missing` 自动下载并校验 SHA256，或设环境变量 `ANTIGRAVITY_ACP_EXE` 指向已有 `agy.exe` |
| Phanthy 在 T3 中能列出模型但发消息报 402 `missing_or_expired_plan` / 「免费用户不支持使用 CLI」 | Phanthy 平台限制免费账号使用 CLI（与本地配置无关） | 升级 Phanthy 付费套餐即可直接用；不要尝试伪造桌面 sidecar 的 `x-phanthy-proof-signature` 头 |
| Phanthy 启动找不到 `phanthy-codeo.exe` | 桌面版安装在非默认盘符 | 设环境变量 `PHANTHY_ACP_EXE` 指向完整 exe 路径后重跑 deploy |
| SCnet 报 `402 Insufficient Balance` / `model.quota_exceeded` | SCnet 钱包余额为 0 或额度耗尽（桥接和握手本身正常） | 在「超算互联网计算服务」客户端或 scnet.cn 充值/领额度后重试 |
| SCnet 桥接连不上命名管道 | SCnet 客户端未启动、`runtime.json` 过期（如客户端崩溃重启后） | 启动 SCnet 客户端并登录；桥接器每次 RPC 都会重读 `runtime.json` 并在管道失败时自动拉起客户端 |
| SCnet 在 `~/.sclaw/workspace` 而不是项目目录下操作 | 当前 cwd 被 SCnet 拒绝作为项目目录（如 Temp、用户主目录），回退到了 global scope | 桥接器会自动在 prompt 末尾附带目标工作目录；尽量在真实代码仓库目录（如 `G:\...\duodao`）下建线程 |
| Grok 在 T3 显示 `ready`，但发消息卡很久/超时 | `auth.json` 的 OAuth 已过期或网络不通 `auth.x.ai`（沙箱代理 502 / Clash 节点失效） | 先在浏览器/终端验证代理能打开 `https://auth.x.ai`；恢复 Clash 有效节点后双击 `Login-Grok.cmd` 登录；也可给启动器设 `GROK_PROXY_URL` |
| 启用 Grok 后 T3 显示 disabled 或 `Grok Build is disabled` | 误用了 T3 内置 `driver:"grok"`（源码硬编码禁用 legacy 驱动），或 `providerInstances.grok` 与内置 grok 键冲突 | 确保 `providerInstances.grok.driver === "acpRegistry"` 且 `config.source === "local"` 指向 `grok-acp-launcher.mjs`（deploy.mjs 已按此生成） |

| 豆包 doubao 线程打不开：`Failed to open acpRegistry provider session ... doubao`，内层 `Internal error: MCP server startup failed` | doubao 2.41.1 ACP 的 MCP helper 无法拉起外部 stdio MCP 进程（连 `node.exe` 探测也起不来），而 T3 总会注入内置 `t3-code` MCP，导致 session/new 必失败 | 用 `providers/doubao-acp-proxy.mjs` 作 doubao provider 入口（deploy.mjs 已默认生成）：透明转发 ACP，只把 session/new|load|resume|fork 的 `mcpServers` 置空；改完 settings.json 需重启 T3 |

## 验证命令片段

```bash
# 查看 T3 服务运行信息
cat "E:/T3Code/home/userdata/server-runtime.json"

# 查看 Provider 探测缓存
python -c "import json; d=json.load(open(r'E:\T3Code\home\caches\teleagent.json', encoding='utf-8')); print(d['status'], [m['slug'] for m in d.get('models', [])])"

# 查看活动项目（SQLite 只读）
python -c "import sqlite3; c=sqlite3.connect('file:E:/T3Code/home/userdata/statev2.sqlite?mode=ro', uri=True); print(list(c.execute('select project_id,title from projection_projects where deleted_at is null')))"

# 查残留 Provider 进程（PowerShell）
# Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'TeleAgent|box-agent-acp|dsh-acp-launcher' } | Select ProcessId,ParentProcessId,CommandLine
```
