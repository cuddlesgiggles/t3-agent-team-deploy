# t3-agent-team-deploy

**把本机已安装的多个 AI Agent 一键接入 [T3 Code](https://github.com/pingdotgg/t3code)，组成可并行、可委派、可跨机协作的多 Agent 团队。** 本仓库同时是一个 **WorkBuddy Skill**（根目录含 `SKILL.md`），克隆到 `%USERPROFILE%\.workbuddy-ai\skills\t3-agent-team-deploy` 后即可被 WorkBuddy 及其他 Agent 按技能名调用。

`Windows 10/11 x64` · `Node.js >= 20` · `13 个 Provider` · `全固定盘自动检测` · `缺省降级链` · `多机协作`

---

## 它做什么（六件事）

| # | 能力 | 说明 |
|---|---|---|
| 1 | **一键接入 13 个 Agent** | 自动检测本机安装的 Agent 桌面端/CLI，渲染桥接器与启动器，合并写入 T3 `settings.json` 的 `providerInstances`，并生成各 `Login-*.cmd` 与 `Start-T3-Clean.cmd`；**登录态优先自动复用本机已有登录**（T3 缓存 `ready` 或本机凭据；WorkBuddy 自动复制 auth `.info`），复用不到才标「需用户登录」 |
| 2 | **全固定盘检测** | 枚举所有盘符（C..Z），按应用目录名扫描（含 `<盘>:\Program Files\<应用>`），装在 F/G/H 等任意盘都能识别；不传 `--t3-dir` 时还会自动寻找 `T3Code` 目录 |
| 3 | **缺省 Agent 降级链** | S/M/L 三档各有一条候选链，缺谁自动换下一个（官方直连优先 → 受限客户端兜底 → 第三方中转按缓存跳过）；部署时按本机可用 Provider 自动回填默认/兜底/文本生成模型 |
| 4 | **模型分级 durable workflows** | 写入 `home/workflows/tiered-delivery.ts`（S 规划 → M 执行 → S 复核 → L 汇总）与 `quick-task.ts`（L 档单步），配 `tools/t3-model-tier.mjs` 做档位解析、线程切档、上下文压缩 |
| 4.5 | **模型选择器直选 Agent Team（本机 + 远端执行机）** | 自动接入路由 Provider `team`（`bridges/team-router-acp.mjs`）：在 T3 模型选择器里直接选 `team`（全流程 S→M→S→L）、`S`/`M`/`L`（单档自动降级路由）、`L-restricted`（L 档允许 R 类 `zhipu`/`phanthy` 兜底）、`phanthy` / `zhipu`（显式 R 类纯前端 UI 桥）；`TEAM_ROUTER_ALLOW_RESTRICTED=1` 可让全流程也允许 R 类兜底。每台电脑（含远端执行机）部署后都有 |
| 4.6 | **配额上限（按请求次数）** | `tools/t3-quota.mjs` + `home/quota/limits.json`：给每个 Provider 设日/周/月请求上限；Agent Team 路由与工作流解析档位时自动跳过超限 Provider 并降级到链上下一个，全链超限则明确报错；每次调用自动记账（`ledger.json`），`show` 查看用量 |
| 5 | **多机协作** | 基于 Tailscale + `t3 environment link`：列出远端环境、按主控机搭建任务、远端成果走 Git 分支回流；技能内置「搭任务前先确认主控机」硬性流程 |
| 6 | **风控与委派边界** | 区分 A 官方直连 / B 受限客户端 / C 第三方中转 / R 桌面 UI 桥；受限客户端只做纯前端任务委派（不并发、不多开、不批量、不高频、单账号、人工在场） |

## 支持的 Agent

| Provider ID | 显示名 | 接入方式 | 登录 / 备注 | 委派边界 |
|---|---|---|---|---|
| `zcode` | ZCode (GLM) | 桥接 `zcode.cjs` | 复用 ZCode 桌面版登录 | A 常规 |
| `teleagent` | TeleAgent (星辰) | 自写 ACP ↔ Go 内核 HTTP/SSE 桥 | 自动解密桌面版 token，无需重登 | A 常规 |
| `scnet` | SCnet (超算互联网) | 自写 ACP ↔ 客户端命名管道桥（31 模型下拉） | 复用「计算服务」客户端登录；推理需账户余额 | A 常规 |
| `dsh` | DeepSeek Harness | 包装原生 `dsh acp` | 复用 `DSH_HOME`，自动切可用默认模型 | A 常规 |
| `antigravity` | Antigravity (Google) | 官方 `agy.exe acp`（自动下载 + SHA256 校验） | `Login-Antigravity.cmd`；需外网代理通 Google OAuth | A 常规 |
| `deveco` | DevEco Code (鸿蒙) | `providers/deveco-acp-launcher.mjs` 启动 `deveco.exe acp`（剥掉第三方中转环境变量，只用官方模型 `deveco/DeepSeek-V4.1-Flash-1214` 并默认选中） | `Login-DevEco.cmd` 登录华为 ID（首次接入默认停用，登录启用后部署保留启用状态） | A 常规 |
| `doubao` | 豆包 Doubao | 经 `doubao-acp-proxy.mjs` 代理 `doubao.exe acp serve`（剥离 mcpServers） | `Login-Doubao.cmd` 用豆包/飞书 App 扫码 | B 纯前端 |
| `workbuddy` | WorkBuddy (国内版) | `codebuddy.exe --acp` + 隔离启动器 | `Login-WorkBuddy.cmd`（workbuddy.cn） | B 纯前端 |
| `workbuddyai` | WorkBuddy AI (国际版) | 同上（`ai` 参数） | `Login-WorkBuddyAI.cmd`（workbuddy.ai） | B 纯前端 |
| `raccoon` | 商汤小浣熊 | 包装官方 `box-agent-acp.exe` | 复用 `.box-agent` 登录态；自动向 `~/.box-agent/config/mcp.json` 注入 `t3-code` 代理入口，使小浣熊 agent 可直接调用 T3 委派工具（`orchestrator_capabilities` / `delegate_task` / `task_status`） | B 纯前端 |
| `grok` | Grok (xAI Build) | 原生 `grok agent stdio` | `Login-Grok.cmd`；需代理通 `auth.x.ai` 且 OAuth 未过期 | B 纯前端 |
| `phanthy` | PhanthyWork | **桌面 UI 桥** `phanthy-ui-acp.py`（Python + uiautomation：选工作区 → 输入框 → 运行 → 读回复）；无 Python 时回退 CLI | 复用桌面账号并保持桌面端运行；免费档 CLI 会 402 | R 纯前端（严格） |
| `traecn` | Trae CN (magpie) | `bridges/trae-cn-acp.mjs`（动态加载 magpie `trae-cn/*` 模型，HTTP SSE 直调） | 复用本机 magpie 网关 | 默认停用（`enabled:false`）：只是模型通道，不是 Trae CN agent；上游 `trae-cn/*` 全量 429 U002 不可用，恢复后加 `--enable-traecn` |
| `traecnui` | Trae CN (桌面端 SOLO) | **桌面 UI 桥** `traecn-ui-acp.mjs`（Node 22 + CDP：`--remote-debugging-port=9334` 启动官方 Trae CN → SOLO 新任务 → 模型下拉 → 输入框发送 → 读回复流式回传；跨进程文件锁串行） | 复用本机 Trae CN 桌面端登录态（`%APPDATA%\Trae CN`）；未登录需在桌面端窗口人工登录；绕开 magpie `trae-cn/*` 4011 拒绝；模型 20 个内置可用（受限模型需会员）+ 通过服务商添加的自定义模型，默认 `DeepSeek-V4.1-Flash-1214`；Trae CN 停在模型管理/添加模型（选择服务商）页面或弹窗时桥接不操作设置页、不干扰供应商选择 | R 纯前端（单窗口串行） |
| `zhipu` | 智谱清言 (Zhipu) | **桌面 UI 桥** `zhipu-ui-acp.mjs`（Node 22 + CDP：`--remote-debugging-port=9333` 启动官方桌面端 → 新建/打开对话 → 选模型 → 输入框发送 → 读 markdown 回复流式回传；跨进程文件锁串行） | 复用本机 C 端登录态（`%APPDATA%\ChatGLM` Cookies + 日志 token）；`Login-Zhipu.cmd` 可打开桌面端登录；原生 UI 模型 GLM-5.3-Flash / GLM-5.3 / GLM-5.4（R 类串行）；另自动加载 magpie 网关全部模型（`<provider>/<model>`，缓存 `home/caches/zhipu-magpie-models.json`）经 magpie HTTP `/v1/messages` 流式直调，不占 UI 锁 | R 纯前端（严格，仅原生 3 个） |

> 委派边界：**A 官方直连**可常规委派（规划/编码/测试/长任务/并行）；**B/R 受限客户端**只做纯前端任务委派。`claudeAgent` 已退出队伍（没有 opus 的第三方中转）；**magpie 网关模型只在 `zcode` 内考虑**（`zcode-default` 背后走 magpie，不单列 Provider）。

## 快速开始

```bat
:: 方式 1：克隆为 Skill 后运行（推荐）
git clone https://github.com/cuddlesgiggles/t3-agent-team-deploy.git "%USERPROFILE%\.workbuddy-ai\skills\t3-agent-team-deploy"
node "%USERPROFILE%\.workbuddy-ai\skills\t3-agent-team-deploy\scripts\deploy.mjs" --dry-run
node "%USERPROFILE%\.workbuddy-ai\skills\t3-agent-team-deploy\scripts\deploy.mjs" --install-missing --launch --verify

:: 方式 2：下载 zip 解压后运行
node "<解压目录>\scripts\deploy.mjs" --install-missing --launch --verify
```

前置条件：Windows 10/11 x64、Node.js >= 20、已安装对应 Agent 桌面端/CLI（缺失的会被跳过；T3 Code 缺失时脚本会尝试自动下载安装）。PhanthyWork 桌面 UI 桥另需 Python 3 + `uiautomation`（`--install-missing` 自动安装）。

| 参数 | 作用 |
|---|---|
| `--t3-dir <dir>` | 部署目录，默认 `E:\T3Code`；未指定且默认路径不存在时自动在所有固定盘找 `T3Code` |
| `--only id1,id2` / `--skip id` | 只部署/跳过指定 Provider |
| `--install-missing` | 自动 `npm i -g` 补装 dsh / 豆包 CLI；自动下载 CodeBuddy 二进制与 Antigravity `agy.exe`；为 UI 桥 `pip install uiautomation` |
| `--dry-run` | 只预演检测与计划，不写文件 |
| `--no-download-t3` / `--no-download-agy` | 禁止自动下载 T3 Code / Antigravity `agy.exe`（约 317MB） |
| `--launch` | 部署后以干净环境启动 T3 桌面端 |
| `--no-verify` / `--smoke-test` | 跳过状态校验 / 追加真实 T3 线程冒烟测试（自动清理测试项目） |
| `--no-set-env` / `--json` | 不设置 `T3CODE_HOME` / 输出机器可读摘要 |
| `--enable-traecn` | 启用默认停用的 `traecn` provider（仅当 magpie `trae-cn/*` 上游恢复可用时使用；默认写入 `enabled:false`） |

环境变量覆盖（优先于自动检测）：`PHANTHY_ACP_EXE`、`PHANTHY_EXE`、`GROK_ACP_EXE`、`SCNET_APP_EXE`、`ANTIGRAVITY_ACP_EXE`、`ZHIPU_APP_EXE`、`ZHIPU_USER_DATA`、`T3_PYTHON`。

## 缺省 Agent 降级链（缺谁换谁）

| 档 | 用途 | 候选链（→ 从上到下取第一个本机可用项） |
|---|---|---|
| S | 规划、复杂推理、复核 | `teleagent/kimi-k3.1-pro-a`(A) → `zcode/autoclaw-cn/zai_glm-5.4`(A) → `zcode/group/kimik3`(A) → `zcode/doubao/deepseek-v4-1-flash`(A) → `deveco/DeepSeek-V4.1-Flash-1214`(A) → `workbuddyai/kimi-k3.1-pro`(B) → `workbuddyai/minimax-m4`(B) → `workbuddyai/deepseek-v4.1-flash`(B) → `workbuddy/kimi-k3.1-pro`(B) → `workbuddy/minimax-m4`(B) → `workbuddy/deepseek-v4.1-flash`(B) → `doubao/person-kimi-k3-1-pro-261111`(B) → `doubao/person-minimax-m4`(B) → `doubao/person-deepseek-v4-1-flash-261017`(B) → `raccoon/sn-kimi-k3-1-pro`(B) → `raccoon/sn-minimax-m4`(B) → `raccoon/sn-deepseek-v4-1-flash-1214`(B)（规划最优先 kimi-k3.1；已移除 scnet；前 5 项 A 类，后 12 项 B 类） |
| M | 执行、日常编码 | `teleagent/chat-pro`(A) → `deveco/DeepSeek-V4.1-Flash-1214`(A) → `zcode/zcode-default`(A) → `doubao/person-deepseek-v4-1-flash-261017`(B) → `workbuddyai/deepseek-v4.1-flash`(B) → `workbuddy/deepseek-v4.1-flash`(B) → `raccoon/sn-deepseek-v4-1-flash-1214`(B) → `scnet/SCNet-Max`(A, 低优先级) → `zhipu/GLM-5.3-Flash`(R, 需 `--allow-restricted`) |
| L | 简单问题、文本生成、压缩上下文 | `teleagent/chat-nano`(A) → `zcode/minimax-code/MiniMax-M3.1-Flash`(A) → `zcode/zcode-default`(A) → `workbuddyai/hy4flash-free`(B) → `workbuddy/hy4flash-free`(B) → `doubao/seed-lite-7b`(B) → `scnet/SCNet-Max`(A, 低优先级) → `raccoon/sn-sensenova-6-8-flash-lite`(B) → `zhipu/GLM-5.3-Flash`(R, 需 `--allow-restricted`) → `phanthy/Phai-A1`(R, 需 `--allow-restricted`) |

- **可用判定**：`settings.json` 已接入且启用 + `caches/<id>.json` 状态 `ready`（T3 未启动无缓存时仅按已接入判定）+ 模型列表含该 slug；内置 `codex` 必须有 `ready` 缓存才算可用；`claudeAgent` 已退役，永不参与分档。
- **解析命令**：`node <T3_DIR>/tools/t3-model-tier.mjs show | plan | resolve <S|M|L>`；`use <档> <threadId>` 切档；`compact <threadId>` 压缩前切 L 档；`workflow tiered-delivery|quick-task "<project>" "<task>"` 自动带入解析后的模型。
- **缺失安排**：缺 `doubao` → M/L 档由 `teleagent → scnet → zcode` 兜住；缺 `teleagent` → `scnet → zcode → 受限客户端`；缺 `phanthy` / `zhipu` → 不做纯前端 UI 委派；只剩受限客户端 → 只接纯前端任务，编码/测试改人工或补接官方通道。

## 配额上限（按请求次数）

给每个 Provider 设请求次数上限，防止单个 Agent 烧光额度；仅在 **Agent Team 路由 + 分级工作流** 生效（模型选择器直选单个 Provider 不经过守卫）。

```bash
node E:\T3Code\tools\t3-quota.mjs show                                   # 今日/本周/本月用量与上限
node E:\T3Code\tools\t3-quota.mjs set teleagent --daily 50 --weekly 300  # 设上限（0=不限）
node E:\T3Code\tools\t3-quota.mjs reset all                              # 清零账本
```

- 配置：`home/quota/limits.json`（`daily` / `weekly`（周一起）/ `monthly`，`0`=不限；`default` 作缺省，`providers.<id>` 单独覆盖）；账本 `home/quota/ledger.json` 按天分桶。
- 超限的 Provider 在解析档位（`resolve` / `plan` / `show` / `use` / `compact` / `workflow`）时自动跳过并降级到链上下一个；整条链全部超限则报错提示调高上限或加 `--ignore-quota`。
- 路由每次真正调用 Provider 记 1 次；`workflow` 启动成功后按阶段预记（`tiered-delivery` 4 次、`quick-task` 1 次）。
- 临时绕过：`--ignore-quota`，或路由进程设 `TEAM_ROUTER_IGNORE_QUOTA=1`。
- 局限：C 端账号无公开积分余额接口，这里统计的是请求次数而非真实积分；工作流按阶段预记，不随重试回退。

## 部署产物

```
T3_DIR/
├── app/ runtime/node.exe bin/t3.cmd      T3 桌面端、统一 Node 运行时、T3 CLI
├── home/                                  T3CODE_HOME（settings.json、caches、workflows/、quota/limits.json+ledger.json）
├── bridges/                               zcode / teleagent / scnet / team-router 桥，phanthy-ui-acp.py，zhipu-ui-acp.mjs，登录助手
├── providers/                             各启动器、CodeBuddy 二进制、TeleAgent 内核、隔离 profiles
├── tools/                                 launch-t3-clean.mjs、t3-model-tier.mjs、t3-quota.mjs
├── Login-*.cmd / Start-T3-Clean.cmd       登录与干净启动脚本
└── 多Agent使用说明.txt                     自动生成（含 Provider、登录、命令、技能、主控机、风控、缺省层级）
```

## 部署后

1. **登录态复用优先**：部署 summary 会输出 `login reused:`（已复用本机登录态，无需操作）与 `need login:`（复用不到，需用户处理）；`多Agent使用说明.txt` 第二节逐项列出依据。只有 `need login` 的 Provider 才需要用户双击对应 `Login-*.cmd`（不要在沙箱 AI 终端里直接拉起）。
2. 双击 `Start-T3-Clean.cmd` 启动 T3（必须干净环境启动，避免沙箱 `CODEBUDDY_*` / `HTTP_PROXY` / `NODE_OPTIONS` 污染）。
3. 等 T3 自动探测，检查 `T3_DIR/home/caches/<provider>.json` 的 `status: "ready"`。
4. 并行/委派示例：

```bat
set T3CODE_HOME=E:\T3Code\home
t3 project add "D:\your-repo"
t3 thread start "D:\your-repo" "任务说明" --provider teleagent --model chat-pro --worktree main --branch task-ta --wait
node E:\T3Code\tools\t3-model-tier.mjs workflow tiered-delivery "D:\your-repo" "要实现的需求"
```

## 登录态复用

部署与使用都遵循「**先复用本机已有登录态，复用不到再让用户登录**」：

- 判定：`home/caches/<id>.json` 的 `status: "ready"` → 已复用；`warning/unauthenticated/error` → 需处理（会说明原因）；无缓存则查本机凭据文件（ZCode 桌面数据、`%LOCALAPPDATA%\doubao_cli\doubao-cli-pc-login`、`~/.dsh/.credentials.yaml`、`~/.box-agent/config/auth.json`、`~/.grok/auth.json`、`~/.sclaw/agent/auth.json`、`~/.phanthy-code/.credentials.json`、`~/.gemini/antigravity`、`%APPDATA%\ChatGLM\Network\Cookies` + 日志 token、TeleAgent 本机账号等）。
- WorkBuddy 国内版/国际版：隔离 profile 无登录态时，自动从 `%LOCALAPPDATA%\CodeBuddyExtension\Data\Public\auth\` 或 `~/.workbuddy-ai/auth/` 复制 `workbuddy-desktop(-ai).info`，免重登。
- Agent 行为约定：`login reused` 的 Provider 不再打扰用户；只有 `need login` 的才说明「哪一项 + 为什么复用不到 + 双击哪个 `Login-*.cmd`」，不替用户扫码/填账号。

## 仓库结构

- `SKILL.md`：Agent 技能入口（触发条件、部署流程、主控机询问、任务搭建、缺省层级、风控边界、Provider 矩阵）。
- `scripts/deploy.mjs`：一键检测 + 安装 + 渲染 + 写 `settings.json` + 校验 + 冒烟测试。
- `scripts/extract-teleagent-key.py`：Windows DPAPI 提取 TeleAgent OSCrypt 密钥。
- `scripts/templates/`：桥接器 / 启动器 / 登录脚本 / 工作流 / 模型分级助手模板（`{{T3_DIR}}` 等占位符由 deploy 渲染）。
- `assets/`：WorkBuddy 双版本产品端点快照。
- `references/`：`architecture.md`（架构与热加载）、`collaboration.md`（多机协作/主控机/任务搭建/降级链/技能机制/纯前端委派/登录态复用）、`provider-protocols.md`（各 Provider 协议细节）、`troubleshooting.md`（故障排查表）。

## 说明与注意

- 仓库不包含任何账号令牌/密钥；所有登录态均在目标机器本地复用或由用户扫码/登录生成。
- Provider 返回 403 / `user disabled` / `suspended`（如小浣熊 `COMMON_USER_DISABLED`、DevEco 华为号封停、DeepSeek 环境变量 Key 失效）属账号级限制，请在对应桌面版换号重登或申诉。
- Antigravity / Grok 需可用外网代理才能登录和推理（支持 `AGY_PROXY_URL` / `GROK_PROXY_URL` 或系统代理，切勿写死过期端口）。
- Phanthy 免费套餐禁止 CLI 调用（`missing_or_expired_plan`），走桌面 UI 桥；SCnet 走本机命名管道但推理按钱包余额计费（0 余额返回 402）；智谱清言走 CDP 桌面 UI 桥（R 类）：桥接器会以 `--remote-debugging-port=9333` 启动桌面端，若你手动开着它请先完全退出。
- 测试项目/线程请用 `t3 project remove <id> --force` 清理，避免污染用户自己的项目。

## 多机任务委派（主控机 `tools/t3-fleet.mjs`）

- **duodao 等主控机任务**：`node tools/t3-fleet.mjs local --project <路径|项目id> --task "..."`，只在本机起线程，不联系被控机。
- **各机本地任务**：`node tools/t3-fleet.mjs status` 看本机+被控机项目/线程；`remote <ee71|zhuanz> --task "..." [--project <被控机项目id>]` 单机委派；`fleet --manifest tasks.json` 并行多机委派并汇总。
- 配置 `<T3_HOME>/userdata/fleet-targets.json`；护栏：remote/fleet 提到 duodao 会拒绝（除非 `--force`）。
