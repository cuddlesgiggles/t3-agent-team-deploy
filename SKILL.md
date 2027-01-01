---
name: t3-agent-team-deploy
description: Deploy, migrate or repair a T3 Code multi-agent team on Windows by wiring locally installed AI agents — ZCode (GLM), 豆包 Doubao, WorkBuddy (国内版), WorkBuddy AI (国际版), TeleAgent (星辰), DeepSeek Harness (dsh), 商汤小浣熊 (Raccoon), Antigravity (Google), PhanthyWork (Phanthy, desktop UI bridge), 智谱清言 (Zhipu, CDP desktop UI bridge), Trae CN (magpie gateway bridge), SCnet (超算互联网), Grok (xAI Build) and DevEco Code — into T3 Code as ACP providers, with bridges/launchers, isolated profiles, login scripts, model-tier durable workflows (tiered-delivery / quick-task), multi-machine collaboration (t3 environment link, master-machine selection, task setup) and readiness verification. Use when asked to set up a T3 Code agent team, 一键部署 T3 多 Agent、把某个 Agent 接入 T3、修复/验证 T3 provider、复刻/迁移本机 T3 多 Agent 协作环境、或规划多机任务委派与任务搭建.
agent_created: true
---

# T3 Code Agent Team One-Click Deploy

把本机已安装的多个 AI Agent 软件接入 T3 Code 作为 ACP Provider，形成可并行、可委派、支持 Git Worktree 隔离的多 Agent 团队；并附带模型分级工作流、跨机协作（environment link）与风控边界规则。

## 产出结构（部署到 `T3_DIR`，默认 `E:\T3Code`）

```
T3_DIR/
├── app/                         T3 Code 桌面端（如已安装）
├── runtime/node.exe             统一 Node 运行时（>=20，各桥接/启动器使用）
├── bin/t3.cmd                   T3 CLI
├── home/                        T3CODE_HOME（settings.json、caches、worktrees、会话数据）
│   └── workflows/               tiered-delivery.ts、quick-task.ts（模型分级 durable workflows）
├── bridges/
│   ├── zcode-acp.mjs            ZCode <-> ACP 桥
│   ├── teleagent-acp.mjs        TeleAgent 内核 <-> ACP 桥（HTTP + SSE + HMAC 签名）
│   ├── scnet-acp.mjs            SCnet「计算服务」命名管道 <-> ACP 桥（流式+模型下拉+自动清场）
│   ├── phanthy-ui-acp.py        PhanthyWork 桌面 UI 桥（Python + uiautomation，输入框 + 工作区识别）
│   ├── zhipu-ui-acp.mjs         智谱清言桌面 UI 桥（Node + CDP 调试端口，驱动 agentmore.chatglm.cn 输入框 + 读回复）
│   ├── traecn-ui-acp.mjs        Trae CN 桌面端 SOLO UI 桥（Node + CDP 调试端口 9334，驱动 Trae CN.exe SOLO 新任务 + 模型下拉 + 读回复）
│   └── codebuddy-edition-login.mjs  WorkBuddy 双版本登录助手
├── providers/
│   ├── codebuddy/codebuddy.exe  WorkBuddy 原生 ACP 二进制
│   ├── codebuddy-edition-launcher.mjs
│   ├── dsh-acp-launcher.mjs     DeepSeek Harness 启动包装器
│   ├── raccoon-acp-launcher.mjs 商汤小浣熊启动包装器
│   ├── phanthy-acp-launcher.mjs PhanthyWork CLI 旧方案（phanthy-codeo.exe acp，回退用）
│   ├── grok-acp-launcher.mjs    Grok Build (`grok agent stdio`) 包装器
│   ├── antigravity-acp-launcher.mjs Antigravity (`agy.exe acp`) 包装器
│   ├── antigravity/agy.exe      Antigravity 官方 ACP 二进制（按需自动下载，不随仓库分发）
│   ├── teleagent/bin/TeleAgent.exe  TeleAgent Go 内核（从桌面版解包）
│   └── profiles/                各 Provider 隔离配置/登录态/产品快照
├── tools/
│   ├── launch-t3-clean.mjs      脱离沙箱环境变量的干净启动器
│   └── t3-model-tier.mjs        模型分级路由助手（show / use / compact / workflow）
├── Login-*.cmd                  各 Agent 登录脚本（用户双击）
├── Start-T3-Clean.cmd           干净启动 T3
└── 多Agent使用说明.txt
```

## 快速开始（一键部署）

前置条件：Windows 10/11 x64、Node.js >= 20（运行部署脚本用）、已安装对应 Agent 桌面端/CLI（未安装的会被检测并跳过；T3 Code 缺失时脚本会尝试自动下载安装）。PhanthyWork 桌面 UI 桥还需要 Python 3 + `uiautomation`（加 `--install-missing` 会自动 `pip install uiautomation`）。

```bash
node "<skill-dir>/scripts/deploy.mjs" --t3-dir "E:\T3Code" --install-missing --launch --verify
```

常用参数：

| 参数 | 作用 |
|---|---|
| `--t3-dir <dir>` | 部署目录，默认 `E:\T3Code`；**未显式指定且默认路径不存在时，会自动在所有固定盘（C..Z）里找 `T3Code` 目录** |
| `--only id1,id2` / `--skip id` | 只部署/跳过指定 Provider（`zcode,doubao,workbuddy,workbuddyai,teleagent,dsh,raccoon,deveco,antigravity,phanthy,scnet,grok,zhipu,traecn,traecnui`） |
| `--install-missing` | 自动 `npm i -g` 补装缺失的 dsh / 豆包 CLI；自动下载 CodeBuddy / Antigravity `agy.exe`；为 Phanthy UI 桥 `pip install uiautomation` |
| `--no-download-agy` | 禁止自动下载 Antigravity `agy.exe`（约 317MB） |
| `--no-download-t3` | 禁止自动下载 T3 Code |
| `--dry-run` | 只打印计划，不写文件 |
| `--launch` | 部署后以干净环境启动 T3 桌面端 |
| `--no-verify` / `--smoke-test` | 跳过状态校验 / 追加真实 T3 线程冒烟测试（自动清理测试项目） |
| `--no-set-env` | 不设置用户环境变量 `T3CODE_HOME` |
| `--enable-traecn` | 启用默认停用的 `traecn` provider（仅当 magpie `trae-cn/*` 上游恢复可用时；默认写 `enabled:false`，上游当前全量 429 U002） |
| `--json` | 输出机器可读摘要 |

部署脚本执行流程：检测/安装 T3 Code → 准备 `runtime/node.exe` → 检测各 Agent 安装路径（**全固定盘扫描，不限定 C/D/E 盘**，含 Python / uiautomation）→ 解包 TeleAgent 内核并提取 OSCrypt 密钥 → **登录态复用检查**（T3 缓存 `ready` 或本机已有凭据即复用；WorkBuddy 隔离 profile 自动复制本机 auth `.info`；复用不到才标「需用户登录」）→ 渲染桥接器/启动器/登录脚本/产品快照/工作流/模型分级助手 → 合并写入 `home/userdata/settings.json` 的 `providerInstances`（补 `workflowsEnabled: true`，并按「缺省层级链」用本机可用 Provider 填/修 `defaultModelSelection`、`fallbackModelSelection`、`textGenerationModelSelection`）→ 生成 `多Agent使用说明.txt`（含第二节登录态复用结果与第八节缺省层级）→ 设置 `T3CODE_HOME` → 启动并校验各 Provider 状态缓存（summary 输出 `login reused:` / `need login:` 两行）。

> **跨盘检测说明**：脚本用 `fixedDrives()` 枚举所有存在的盘符（C..Z），一次性建立「盘根 + 下一层（含 `Program Files`）」的目录索引，再按应用目录名匹配（如 `ZCode`、`teleagent`、`PhanthyWork`、`raccoon-ai`、`商汤小浣熊`、`scnet-client`、`grok`、`antigravity`、`WorkBuddyAI`/`workbuddy`、`chatglm`/`智谱清言`）。所以装在 `F:\Apps\ZCode`、`G:\Program Files\PhanthyWork`、`H:\teleagent`、`D:\ZP\chatglm` 都能识别；仍支持环境变量覆盖（`PHANTHY_ACP_EXE`、`PHANTHY_EXE`、`GROK_ACP_EXE`、`SCNET_APP_EXE`、`ANTIGRAVITY_ACP_EXE`、`ZHIPU_APP_EXE`、`ZHIPU_USER_DATA`、`TRAECN_APP_EXE`、`TRAECN_USER_DATA`、`T3_PYTHON`）和 `where` 兜底。跳过的系统目录：`Windows`、`Users`、`ProgramData`、`$Recycle.Bin`、`System Volume Information`、`node_modules` 等。

## Provider 接入矩阵

| Provider ID | 显示名 | 接入方式 | 登录/账号 | 委派边界 | 备注 |
|---|---|---|---|---|---|
| `zcode` | ZCode (GLM) | `bridges/zcode-acp.mjs` 调用 `ZCode/resources/glm/zcode.cjs` | 复用 ZCode 桌面版登录 | 常规 | 默认模型 `zcode-default`，支持 edit/plan/yolo 模式 |
| `doubao` | 豆包 Doubao | 经 `providers/doubao-acp-proxy.mjs` 代理运行 `doubao.exe acp serve`（剥离 session/new 的 mcpServers，否则 doubao 2.41.1 报 MCP server startup failed） | `Login-Doubao.cmd` 扫码（豆包 App / 飞书 App，不能用微信） | 纯前端（C 端账号） | 原生 ACP；`initialize` 需非空 `clientInfo.name`；技能池 `~/.agents/skills` |
| `workbuddy` | WorkBuddy (国内版) | `codebuddy.exe --acp` + `codebuddy-edition-launcher.mjs cn` | `Login-WorkBuddy.cmd`（workbuddy.cn） | 纯前端（C 端账号） | 注入隔离 `USERPROFILE` 与国内站产品快照，authMethodId `internal` |
| `workbuddyai` | WorkBuddy AI (国际版) | 同上，参数 `ai` | `Login-WorkBuddyAI.cmd`（workbuddy.ai） | 纯前端（C 端账号） | 隔离目录；模型建议显式选 `deepseek-v4.1-flash`；与国内版是两款产品、各自单账号 |
| `teleagent` | TeleAgent (星辰) | `bridges/teleagent-acp.mjs` ↔ Go 内核 HTTP/SSE | 自动解密桌面版本地 token，无需重登 | 常规 | 数据隔离在 `providers/profiles/teleagent`；默认 `chat-pro`，可选 8 个模型 |
| `dsh` | DeepSeek Harness (dsh) | `dsh-acp-launcher.mjs` 包装原生 `dsh acp` | 复用 `DSH_HOME` 登录与配置 | 常规 | 默认自动切 `deepseek-account/deepseek-flash`；技能池 `~/.dsh/skills` |
| `raccoon` | 商汤小浣熊 (Raccoon) | `raccoon-acp-launcher.mjs` 包装官方 `box-agent-acp.exe` | 复用 `.box-agent/config/auth.json` | 纯前端（C 端账号） | 通过 `_meta.llmBinding`（camelCase ACP wire 字段）注入 hosted profile；技能池 `~/.box-agent/skills` |
| `deveco` | DevEco Code (鸿蒙) | 经 `providers/deveco-acp-launcher.mjs` 启动 `deveco.exe acp`（剥掉 `DEEPSEEK_*`/`OPENAI_*` 第三方中转环境变量，只保留华为 ID 官方模型 `deveco/DeepSeek-V4.1-Flash-1214` 并默认选中，避免中转无渠道时线程静默失败；`DEVECO_KEEP_RELAY_ENV=1` 可保留原环境） | `Login-DevEco.cmd` 登录华为 ID | 常规 | 首次接入默认 `enabled:false`；已登录并启用后 `deploy.mjs` 保留启用状态（不会重置为停用）；免费额度约 5 亿 token/天（社区数据，每分钟 50 次请求） |
| `antigravity` | Antigravity (Google) | 官方 `agy.exe acp --process-per-session`（包装器） | `Login-Antigravity.cmd` 或 T3 中「Continue with Google」 | 常规 | 未登录时 T3 显示 `warning` / `unauthenticated`（模型仍列出）；**必须外网代理能通 Google OAuth** |
| `phanthy` | PhanthyWork (Phanthy) | **默认** `bridges/phanthy-ui-acp.py` 桌面 UI 桥（Python + uiautomation：选工作区 → 新建/续开任务 → 输入框填提示词 → 点运行 → 读回复）；无 Python/uiautomation 时回退 `phanthy-codeo.exe acp` 旧方案 | 复用桌面版已登录账号；桌面端需保持运行 | **纯前端（严格受限）** | 官方云拒绝非桌面推理（403），故走界面层；免费号 CLI 会 402；只给任务、读回复，不改配置不并发 |
| `scnet` | SCnet (超算互联网) | 自写 `bridges/scnet-acp.mjs` 直连客户端本地命名管道 RPC | 复用「计算服务」客户端登录态（未运行自动拉起） | 常规 | 31 个模型下拉（`SCNet-Max` 默认）、自动批准操作、退出清理 SCnet 会话；**推理需账户余额**（0 余额返回 402 `model.quota_exceeded`，桥接器自动输出中文充值提示） |
| `grok` | Grok (xAI Build) | `grok agent stdio`（包装器设 `GROK_HOME` 与干净环境） | `Login-Grok.cmd` 登录 xAI 账号 | 纯前端（C 端账号） | 不要用 T3 内置 legacy `grok` 驱动（二进制硬编码禁用）；`grok-4.6`/`grok-4.5` + effort 下拉；**推理需代理能通 `auth.x.ai` 且 OAuth 未过期** |
| `traecn` | Trae CN (magpie) | `bridges/trae-cn-acp.mjs`（动态拉 magpie `trae-cn/*` 全部模型并缓存，直调 `http://127.0.0.1:3425/v1/messages` SSE 流式，不经 zcode CLI；仅在 magpie 暴露 `trae-cn/*` 时接入） | 复用本机 magpie 网关鉴权 | 常规 | **默认停用（`enabled:false`）**：只是模型通道、不是 Trae CN agent（Trae CN 为 VSCode 系 IDE，无 ACP/headless CLI）；上游 `trae-cn/*` 自 2026-12-26 起全量 `429 U002 access_rejected` 必失败，恢复后加 `--enable-traecn` 重新部署或手动改 `enabled=true` |
| `traecnui` | Trae CN (桌面端 SOLO) | `bridges/traecn-ui-acp.mjs` 桌面 UI 桥（Node 22 + CDP：`--remote-debugging-port=9334` 启动官方 `Trae CN.exe` → SOLO 新任务 → 模型下拉选模型（新旧 SOLO UI 兼容：`button.icd-model-select-trigger, button.core-model-select-trigger`；合成 Pointer 事件开下拉/点选，窗口最小化也能切；模型列表动态读取，含「通过服务商添加」的自定义模型；受限模型需会员）→ 输入框填提示词点发送 → 读 `.turn__agent-message .markdown-renderer` 流式回传；跨进程文件锁串行） | 复用本机 Trae CN 桌面端登录态（`%APPDATA%\Trae CN`）；未登录需在 Trae CN 窗口人工登录 | **R 类（单窗口串行、人工在场）** | 走官方桌面端，绕开 magpie `trae-cn/*` 上游 4011 access_rejected（2026-12-26 起）；模型为 SOLO 界面模型（内置 20 个可用，默认 `DeepSeek-V4.1-Flash-1214`；Kimi-K3.1-Pro/GLM-5.4 等受限项需会员）；Trae CN 停在「模型管理/添加模型/通过服务商添加」页面或弹窗时桥接拒绝操作（不点设置页、不干扰供应商选择），回对话界面即可；若 Trae CN 已手动打开（无调试端口）需先完全退出，桥接器会自己带端口拉起 |
| `zhipu` | 智谱清言 (Zhipu) | `bridges/zhipu-ui-acp.mjs` 桌面 UI 桥（Node 22 + CDP：以 `--remote-debugging-port=9333` 启动官方桌面端 → 新建/打开对话 → 选模型 → 输入框填提示词点发送 → 读 markdown 回复流式回传；跨进程文件锁串行） | 复用本机 C 端登录态（`%APPDATA%\ChatGLM\Network\Cookies` + 日志 token）；未登录用 `Login-Zhipu.cmd` 打开桌面端登录 | **纯前端（严格受限）** | 原生 UI 模型 `GLM-5.3-Flash`（默认）/ `GLM-5.3` / `GLM-5.4`（走桌面端界面、R 类串行），另自动拉取 magpie 网关（`http://127.0.0.1:3425/v1/models`，缓存 `home/caches/zhipu-magpie-models.json` + 3 次重试）全部模型（`<provider>/<model>` 形式，如 `auto/glm-5.3-flash`、`autoclaw-cn/zai_glm-5.4`）走 magpie HTTP `/v1/messages` 流式直调，不占 UI 锁；若用户手动开着智谱清言（无调试端口）需先完全退出，桥接器会自己带端口启动；只给任务、读回复，不改配置不并发 |

> 「委派边界」含义见下文「风控与纯前端任务委派边界」。官方直连（API Key/官方 CLI 单账号）可常规委派；标注「纯前端」的账号只允许界面级任务委派。

## 任务委派前：必须先问主控机（硬性流程）

**任何任务（单个或批量）在搭建前，必须先问用户：这个任务由哪台电脑作为主控机？** 不要默认用本机，也不要自行猜测。

1. 先列出候选主控机：本机 + `t3 environment list --base-dir <T3_HOME> --json` 里所有已 link 的环境（`label` / `environmentId` / `status`）。
2. 用表格向用户确认（一个任务一行；批量任务也要逐条确认）：

   | 任务 | 主控机 | 项目路径 | 环境 ID | Provider / 模型档 | 分支 | 合并点 |
   |---|---|---|---|---|---|---|
   | … | 本机 / 远端 label | 主控机上的路径 | 本机留空 | 如 `doubao` M 档 | `task-xxx` | 本机 / 指定 |

3. 主控机是远端时：先确认 `status: "reachable"`。不可达就先让用户在远端启动 T3（打开桌面端，或 `t3 serve --base-dir <远端 T3 home> --tailscale-serve --tailscale-serve-port 10443`），确认 `reachable` 再继续；**不可达不硬派**。
4. 未拿到用户的主控机答复前，不创建项目、线程、工作流或分支。
5. **默认主控机约定**：如果用户已明确约定默认主控机（例如「本机 cuddles 为主控机，手机端也直接向 cuddles 下单」），后续同一环境下的任务可沿用该约定，不必逐条重复询问；更换主控机、跨机任务或用户改口时再确认。手机/平板等移动端只是连到主控机 T3 的远程客户端，下单指令直接进主控机，执行始终在主控机上进行。

## 任务搭建（确认主控机后执行）

1. **主控机准备**：项目已在主控机登记（远端需有该仓库并切到目标分支）；目标 Provider 缓存 `status: "ready"`；受限客户端确认当前是纯前端任务（见下节）。
2. **建任务**（按主控机选）：
   - 本机主控、单线程：`t3 thread start <project> "<任务说明>" --provider <id> --model <slug> [--branch <branch>] --wait --json`（远端主控时在 T3 界面把环境切到该远端再建线程，`project` 填远端机器上的路径）。
   - **远端主控 / 任意主控、Agent Team 路由直选（最省事）**：T3 界面把环境切到目标机器 → 新建线程 → 模型选择器选 **「Agent Team (路由)」**（Provider ID `team`）→ 模型选 `team`（全流程 S 规划 → M 执行 → S 复核 → L 汇总）或 `S`/`M`/`L`（单档路由）。路由在**目标机器本机**解析它的降级链并执行，输出全部落在该线程；远端执行机部署后都有这个 Provider，不用手跑工作流、也不用主控机知道远端装了哪些 Agent。
   - 本机主控、分级交付：`t3 workflow start tiered-delivery --base-dir <T3_HOME> --key <唯一key> --input '{"project":"<主控机项目路径>","task":"<需求>"}' --json`（S 规划 → M 执行 → S 复核 → L 汇总）。
   - 简单问题：`t3 workflow start quick-task --base-dir <T3_HOME> --key <唯一key> --input '{"project":"<主控机项目路径>","task":"<问题>"}' --json`。
3. **分支与回流**：远端在主控机项目里新建分支干活，`git push` 后由本机（或指定合并点）review 合并；**不跨机直接改别人目录**。
4. **验证与清场**：`t3 thread show <id>` / `t3 workflow show <runId>` 读结果；测试项目/线程用 `t3 project remove <id> --force` 清理；不留测试项目与测试线程。
5. **回报**：把 任务 → 主控机 → 线程/运行 ID → 分支 → 结果路径 回报给用户。

## 模型分级与工作流

- 每档是一条**降级链**（缺谁自动换下一个，见下节「缺省 Agent 的应对层级」）；**`claudeAgent` 已退出队伍**（没有 opus 的第三方中转），**magpie 网关模型只在 zcode 内考虑**（`zcode-default` 背后走 magpie，不单列为独立 Provider）：
  - S 档 最强（规划最优先 kimi-k3.1：teleagent → zcode/GLM-5.4 → zcode/group-kimik3 → zcode/doubao-ds → deveco；已移除 scnet）：`teleagent/kimi-k3.1-pro-a`(A) → `zcode/autoclaw-cn/zai_glm-5.4`(A) → `zcode/group/kimik3`(A) → `zcode/doubao/deepseek-v4-1-flash`(A) → `deveco/DeepSeek-V4.1-Flash-1214`(A) → `workbuddyai/kimi-k3.1-pro`(B) → `workbuddyai/minimax-m4`(B) → `workbuddyai/deepseek-v4.1-flash`(B) → `workbuddy/kimi-k3.1-pro`(B) → `workbuddy/minimax-m4`(B) → `workbuddy/deepseek-v4.1-flash`(B) → `doubao/person-kimi-k3-1-pro-261111`(B) → `doubao/person-minimax-m4`(B) → `doubao/person-deepseek-v4-1-flash-261017`(B) → `raccoon/sn-kimi-k3-1-pro`(B) → `raccoon/sn-minimax-m4`(B) → `raccoon/sn-deepseek-v4-1-flash-1214`(B)（前 5 项 A 类官方直连，后 12 项 B 类兜底）
  - 同档重试：team 全流程或单档路由在某个候选断联/报错/返回错误文本（如 scnet 402、TeleAgent 超时、ZCode 执行失败）时，会**换同档下一个候选继续本阶段**（如 S 规划换下一个 S 档候选），不会直接跳到 M 执行；全部候选失败才中断。zcode 通道支持按 magpie 模型指定：`zcode/autoclaw-cn/zai_glm-5.4`、`zcode/group/kimik3`、`zcode/doubao/deepseek-v4-1-flash`（桥接器在隔离目录 `<T3>/home/zcode-t3` 的 provider_config.json 临时写 defaultModelSelection，结束后恢复；不改用户真实 `~/.zcode` 配置；`zcode-default` 跟随桌面默认，缺失时回退 `autoclaw-cn/zai_glm-5.4`）。
  - M 档 中等（执行/日常编码；SCNet-Max 低优先级兜底）：`teleagent/chat-pro`(A) → `deveco/DeepSeek-V4.1-Flash-1214`(A) → `zcode/zcode-default`(A) → `doubao/person-deepseek-v4-1-flash-261017`(B) → `workbuddyai/deepseek-v4.1-flash`(B) → `workbuddy/deepseek-v4.1-flash`(B) → `raccoon/sn-deepseek-v4-1-flash-1214`(B) → `scnet/SCNet-Max`(A, 低优先级) → `zhipu/GLM-5.3-Flash`(R, 需 `--allow-restricted`)
  - L 档 低耗/免费（简单问题/标题等文本生成/压缩上下文；SCNet-Max 低优先级兜底）：`teleagent/chat-nano`(A) → `zcode/minimax-code/MiniMax-M3.1-Flash`(A) → `zcode/zcode-default`(A) → `workbuddyai/hy4flash-free`(B) → `workbuddy/hy4flash-free`(B) → `doubao/seed-lite-7b`(B) → `scnet/SCNet-Max`(A, 低优先级) → `raccoon/sn-sensenova-6-8-flash-lite`(B) → `zhipu/GLM-5.3-Flash`(R, 需 `--allow-restricted`) → `phanthy/Phai-A1`(R, 需 `--allow-restricted`)
- `settings.json` 全局键：`defaultModelSelection`（新线程默认，取 M 档链首选）、`fallbackModelSelection`（兜底，M 档链次选）、`textGenerationModelSelection`（标题等文本生成，取 L 档链首选）、`backgroundCompactionEnabled: true`、`idleCompaction: "onReturn"`、`workflowsEnabled: true`。部署脚本会按本机实际可用 Provider 自动填入；已配置但本机缺失/停用的会自动替换并给出 warning。
- 定义文件：`<T3_HOME>/workflows/tiered-delivery.ts`、`quick-task.ts`（文件名需匹配 `[A-Za-z0-9_][\w.-]*\.(ts|mts|js|mjs)`；注册成功后服务日志 `server.trace.ndjson` 有 `Workflows registered`）。
- 助手脚本：`node <T3_DIR>/tools/t3-model-tier.mjs show | plan | resolve <S|M|L> | use <S|M|L> <threadId> | compact <threadId> [--restore S|M|L] | workflow <name> <project> <task>`；`workflow` 会自动把解析后的档位模型填进 `planModel/executeModel/reviewModel/summaryModel`。
- **模型选择器直选路由（Provider `team`，本机与远端执行机都有）**：`bridges/team-router-acp.mjs` 作为 ACP Provider 接入，T3 新建线程的模型选择器里直接选它即可——`team` = 全流程（S 规划 → M 执行 → S 复核 → L 汇总，四步依次调降级链解析出的本机可用 Provider，流式输出各阶段），`S`/`M`/`L` = 单档路由（解析后代理到对应 Provider 的 ACP 桥接器），`L-restricted` = L 档但允许降级链末尾 `zhipu/GLM-5.3-Flash`、`phanthy/Phai-A1`（R 类）兜底，`phanthy` = 显式走 PhanthyWork 桌面 UI 桥，`zhipu` = 显式走智谱清言桌面 UI 桥（均仅纯前端任务：单账号、不并发、人工在场）。`team` 全流程默认不含受限项；如需 R 类参与兜底，显式设环境变量 `TEAM_ROUTER_ALLOW_RESTRICTED=1`。解析逻辑复用 `t3-model-tier.mjs resolve <档> [--allow-restricted] --json`，不另写一套；路由本身不产生 T3 子线程，全部输出在当前线程里。部署脚本始终渲染并接入 `team`（`entries.team`）。**远端执行机**：`deploy.mjs` 会把 team 一起渲染/接入（`bridges/team-router-acp.mjs` 内路径按该机 `T3_DIR/T3_HOME/NODE_EXE` 渲染）；部署后在主控机 T3 界面切到远端环境 → 新建线程 → 模型选择器选「Agent Team (路由)」，路由在该远端本机解析它自己的降级链并执行。
- 压缩上下文用**线程当前模型**：先 `compact` 把线程切到 L 档，压缩完再 `use` 切回。

## 配额上限（按请求次数）

给每个 Provider 设「请求次数上限」，防止某个 Agent 把额度烧光；**仅在 Agent Team 路由（`team`/`S`/`M`/`L`/`L-restricted`/`phanthy`/`zhipu`）与分级工作流（`tiered-delivery`/`quick-task`）生效**——在模型选择器里直选单个 Provider 的调用不经过守卫。

- 配置：`<T3_HOME>/quota/limits.json`（`daily` / `weekly`（周一起）/ `monthly`，`0` 或缺省 = 不限；`default` 作缺省、`providers.<id>` 单独覆盖）。首次部署由 `deploy.mjs` 自动生成（全部为 0）。
- 账本：`<T3_HOME>/quota/ledger.json`（按天分桶，保留约 400 天，文件锁 + 原子写，路由与工作流可同时写）。
- 命令：`node <T3_DIR>/tools/t3-quota.mjs show | check <provider> | record <provider> | set <provider> --daily N [--weekly N] [--monthly N] | reset [<provider>|all] | path`。
- 行为：
  - 解析档位（`t3-model-tier.mjs resolve` / `plan` / `show` / `use` / `compact` / `workflow`）时**自动跳过已达上限的 Provider**，降级到链上下一个候选（`skipped` 里写明 `已达请求上限（今日 x/y）`）；链外兜底 `pickAnyModel` 同样跳过超限项。
  - 整条链全部超限 → 明确报错（提示调高 `limits.json` 或 `--ignore-quota`），不会静默继续烧额度。
  - `team` 路由每次真正向 Provider 发 `session/prompt` 前记账 1 次（`team` 全流程记 4 次：S/M/S/L 各 1）；`workflow` 子命令在 `t3 workflow start` 成功后按阶段预记（`tiered-delivery` 记 4 次、`quick-task` 记 1 次；启动前用 `pending` 占位避免同档两次解析都选中已满的 Provider）。
  - 超限时单档/显式通道会在当前线程输出 `[xxx 中断] xxx 已达请求上限（今日 x/y）…`，而不是让 JSON-RPC 直接报错；`team` 全流程则在该阶段报 `[无法解析 X 档：…已达请求上限…]` 并中断。
  - 临时绕过：`t3-model-tier.mjs ... --ignore-quota`；路由进程设环境变量 `TEAM_ROUTER_IGNORE_QUOTA=1`。
- 局限：C 端账号（豆包 / WorkBuddy / WorkBuddy AI / 小浣熊 / 智谱清言 等）没有公开的积分余额接口，这里统计的是**请求次数**，不是真实积分；如需按积分控制，按各平台积分规则换算成次数上限即可。工作流记账按「阶段数」预记，不随重试/失败回退。

## 缺省 Agent 的应对层级（缺谁换谁）

不同电脑装的 Agent 不一样，必须按「层级链 + 能力降级」工作，不能假设某个 Provider 一定存在。

**1) 档位解析规则**（`t3-model-tier.mjs plan|resolve`，部署时也按同一规则填 settings）：

- 可用 = `settings.json` 已接入且 `enabled !== false` + `caches/<id>.json` 状态为 `ready`（或 T3 未启动、无缓存时仅按已接入判定）+ 模型列表含该 slug；内置 `codex` **必须有 `ready` 缓存才算可用**；`claudeAgent` 已退役，永远不参与分档（即使有缓存也跳过）。
- 链上从上到下取第一个可用项；全不可用时兜底从任意可用 Provider 取默认模型（`claudeAgent` 与 R 类的 `zhipu`/`phanthy` 永不自动选，后者除非 `--allow-restricted`）。
- **风险顺序**：A 官方直连排在前面；B 受限客户端只作兜底且只接纯前端任务；R 桌面 UI 桥默认禁用自动选中。

**2) 缺失场景的固定安排**：

| 缺失情况 | 工作安排 |
|---|---|
| 缺 `doubao` | M 档仍由 `teleagent/chat-pro` → `scnet` → `deveco` → `zcode` 兜住；L 档 `teleagent/chat-nano` → `scnet/GLM-5.3-Flash` → `zcode` |
| 缺 `teleagent` | M 档降到 `scnet/DeepSeek-V4.1-Flash-261214` → `deveco/DeepSeek-V4.1-Flash-1214` → `zcode/zcode-default` → `doubao/person-deepseek-v4-1-flash-261017` |
| 缺 `scnet` / `zcode` / `raccoon` / `grok` / `antigravity` / `deveco` | 不影响团队，只少一个通道；链会自动跳过 |
| 缺 `phanthy` / `zhipu`（或桌面端未开 / 缺 Python+uiautomation / 调试端口被占用） | 不做纯前端 UI 委派，该能力直接跳过；其余流程照常 |
| 只剩 1 个 Provider | S/M/L 三档全部落到它（用它可用模型挑最强/最省）；若只剩受限客户端，则只接纯前端任务，编码/测试改人工或补接官方通道 |
| 只剩受限客户端（B/R）且任务是编码/测试 | **不硬派**：告知用户需补接官方通道（zcode/teleagent/scnet/dsh）或改人工执行 |
| 某 Provider 临时故障（未登录 / 402 余额不足 / key 过期） | 解析器跳过它；已开线程用 `t3-model-tier.mjs use <档> <threadId>` 切到解析后的可用模型继续 |

**3) 部署后自检**：`node <T3_DIR>/tools/t3-model-tier.mjs show`（三档链上每个候选 ✓/✗ 与本机解析结果），`多Agent使用说明.txt` 第八节会按本机已接入的 Provider 标注 `[本机可用]/[本机缺失]`。

## 技能（Skill）机制

- T3 自身扫描目录（`skills` 模块 `inspectCursorSkills`）：`<HOME>/.cursor/skills`、`<HOME>/.agents/skills`、`<HOME>/.codex/skills`、`<HOME>/.claude/skills`（用户级）+ 项目目录下同名 4 个（project 级）+ `<HOME>/.cursor/skills-cursor`（系统级）；子目录需含 `SKILL.md`（frontmatter：`name` / `description` / `surfaces` / `disable-model-invocation` / `user-invocable`）。
- 输入框三种触发：`$` 插入 `$技能名 `（Provider 原生识别）；`:` 读取该技能 `SKILL.md` 全文直接插进草稿（任何 Provider 通用）；斜杠菜单 `/skill:name` 走 Provider 原生投递（依赖 Provider 上报）。
- 各 Provider 技能池各自独立：doubao≈`~/.agents/skills`、zcode≈`~/.zcode/skills`、dsh≈`~/.dsh/skills`、raccoon≈`~/.box-agent/skills`、phanthy≈`~/.phanthy-code/skills`、workbuddy 用隔离 profile 的内置插件（`~/.claude/skills` 属内置 claudeAgent，已退出队伍、不参与分档）。
- 项目级落点 `.qoder/skills`、`.zcode/skills`、`.workbuddy/skills`、`.dsh/skills`（junction 挂载）不在 T3 扫描列表内，只对各自 CLI 生效；要让 T3 全 Provider 可见，需同时挂到项目 `.claude/skills` 或 `.agents/skills`。

## 风控与纯前端任务委派边界（严格受限客户端）

- **A 官方直连通道**（单账号 + 官方 CLI/官方接口）：zcode、teleagent、dsh、antigravity、scnet、deveco。可常规委派：规划、编码、测试、长任务、并行。
- **B 严格受限客户端**（PhanthyWork / 智谱清言 桌面 UI 桥；以及平台侧风控严格的 C 端账号：doubao、workbuddy、workbuddyai、raccoon、grok）：**只做纯前端任务委派**——仅通过界面输入框 + 工作区识别派任务、读回复；不改其配置/数据库/内部接口/签名；不并发、不多开、不批量、不高频；单账号固定；人工在场；出现风控/验证码/异常提示立即停止并告知用户。智谱清言 UI 桥（CDP）只驱动界面输入框与读回复，不读取/不打印 token，不调用其内部接口。
- **C 第三方中转**（自定义 `ANTHROPIC_BASE_URL` 等）：不当作官方通道；注意 key 失效、限流与数据经第三方的合规问题；不用于敏感数据。`claudeAgent` 已退出队伍（没有 opus 的第三方中转）。
- 铁律：一平台一账号；不批量注册；不逆向签名；不把同一账号分给多机并发；额度优先走官方 API Key / 官方订阅；同一 Provider 多机协作时各机用各自本机登录态。

## 部署后必须做的事

0. **登录态复用优先（先复用，再谈登录）**：部署脚本会先判断哪些 Provider 已经能复用本机登录态——依据是 `T3_HOME/caches/<id>.json` 的 `status: "ready"`（说明本机登录态已被 T3 验证可用）或本机已有凭据文件（见下表）；WorkBuddy 双版本会把本机已有的 `workbuddy-desktop(-ai).info` 复制进隔离 profile，不用重登。summary 里的 `login reused:` 一行就是已复用的 Provider，**这些不要再去让用户扫码/登录**；只有 `need login:` 里的（或 `多Agent使用说明.txt` 第二节标 `[需用户登录/授权]` 的）才需要用户操作，并且先说明原因（未找到本机登录态 / 缓存 status=warning|unauthenticated / 账号 402 余额不足 / 代理不通）再给对应 `Login-*.cmd`。部署/排查时若发现登录态其实可复用（比如本机桌面版已登录），优先复用而不是让用户重新扫码。

| Provider | 复用的本机登录态 / 凭据 |
|---|---|
| `zcode` | ZCode 桌面版登录数据（`%APPDATA%\ZCode`） |
| `doubao` | `%LOCALAPPDATA%\doubao_cli\doubao-cli-pc-login` |
| `workbuddy` / `workbuddyai` | 隔离 profile 的 auth `.info`；缺失时自动从 `%LOCALAPPDATA%\CodeBuddyExtension\Data\Public\auth\workbuddy-desktop(-ai).info` 或 `~/.workbuddy-ai/auth/` 复制 |
| `teleagent` | `~/.local/share/TeleAgent/current-owner.json` + `providers/teleagent/.oscrypt-key`（自动解密） |
| `dsh` | `~/.dsh/.credentials.yaml` / `~/.dsh/.env`（DSH_HOME 共享） |
| `raccoon` | `~/.box-agent/config/auth.json` |
| `grok` | `<grokHome>/auth.json`（`~/.grok/auth.json` 或 `D:\grok\home\auth.json`） |
| `scnet` | `~/.sclaw/agent/auth.json`、`scnet-credentials`、`%APPDATA%\scnet-client\cli\runtime.json` |
| `phanthy` | `~/.phanthy-code/.credentials.json` + PhanthyWork 桌面端已登录（UI 桥复用桌面账号） |
| `zhipu` | `%APPDATA%\ChatGLM\Network\Cookies` + `logs/main.log` 里的登录 token 记录（不读取/不打印 token 内容；UI 桥复用桌面端登录态） |
| `antigravity` | `~/.gemini/antigravity`（需 OAuth 有效且代理能通 Google） |
| `deveco` | 首次接入默认停用（`enabled:false`）；已登录且 `caches/deveco.json` 为 ready 时保持启用，不再强制停用 |

1. **只在复用不到时引导用户登录**：双击 `T3_DIR` 下的 `Login-*.cmd`（由资源管理器/用户本人执行，不要在沙箱终端里直接拉起）。ZCode / TeleAgent / dsh / 小浣熊 / Grok / SCnet / 豆包 / 智谱清言 通常可直接复用本机登录态，无需重登。Phanthy 桌面 UI 桥需要 PhanthyWork 桌面端已登录并保持运行；智谱清言 UI 桥会自动带 `--remote-debugging-port=9333` 启动桌面端（若用户手动开着它且没有调试端口，需先完全退出再重试）。
2. **启动 T3**：双击 `Start-T3-Clean.cmd`（或已打开的 T3 桌面端会热加载 `settings.json`）。等 5–15 秒让 T3 完成各 Provider 探测，读取 `T3_DIR/home/caches/<id>.json`，确认 `status: "ready"` 与模型列表；同时确认 `caches/team.json` 为 `ready` 且模型含 `team, S, M, L`（Agent Team 路由可用）。
3. **验证真实对话**（在 T3 运行前提下）：
   ```bash
   export T3CODE_HOME="E:\T3Code\home"
   "E:\T3Code\bin\t3.cmd" project add "E:\T3Code\providers\profiles\_smoke" --title "DeploySmokeTest"
   "E:\T3Code\bin\t3.cmd" thread start <projectId> "请只回复四个字：接入成功" --provider teleagent --wait --json
   "E:\T3Code\bin\t3.cmd" project remove <projectId> --force
   ```
   测试完成后必须 `t3 project remove <id> --force` 清理测试项目/线程，避免污染用户 T3；不要修改/删除用户自己的项目（如 `duodao`）。
4. **说明模型选择**：把 `多Agent使用说明.txt` 路径与各 Provider 推荐模型告知用户（WorkBuddy AI 选 `deepseek-v4.1-flash`；dsh 避开 `deepseek-official` 分组；小浣熊避开已下架的旧模型）。

## 关键纪律（必须遵守）

- **先问主控机再搭任务**：每个任务必须先让用户确认主控机（本机/远端环境），未确认不建项目、线程、工作流。
- **登录态复用优先**：先查 `caches/<id>.json` 是否 `ready` 与本机凭据文件（见「部署后必须做的事」第 0 条），能复用就复用、不打扰用户；确实复用不到（或缓存显示 `warning`/`unauthenticated`、账号 402/封停、代理不通）才让用户登录，并说清原因和对应 `Login-*.cmd`。不替用户扫码/填账号/密码。
- **干净环境启动 T3**：T3 及所有 Agent 子进程必须由 `Start-T3-Clean.cmd` / `launch-t3-clean.mjs` / 资源管理器启动，不能从带沙箱的 AI 终端直接裸跑，否则会继承 `CODEBUDDY_*`、`HTTP_PROXY`、`NODE_OPTIONS`、`BASH_ENV` 等导致 `Authentication required`、`setProxy instanceof URL` 或探针失败。
- **隔离登录态**：WorkBuddy 双版本必须注入隔离 `USERPROFILE`（`FileAuthenticationStorage` 认 `os.homedir()` 而非 `CODEBUDDY_CONFIG_DIR`）；TeleAgent 内核数据用独立 `XDG_DATA_HOME`；dsh 不改全局 `settings.yaml` 默认模型，只在包装器内自动切模型。
- **受限客户端只做纯前端委派**：见「风控与纯前端任务委派边界」；违反则可能触发平台风控。
- **账号被平台禁用/封停不是本地问题**：若 Provider 返回 403 / suspended / user disabled（如小浣熊 `COMMON_USER_DISABLED`、DevEco 华为号 suspended、DeepSeek 环境变量 Key 失效），先用真/假 token 对比确认是账号级限制，再让用户在对应桌面版换号重登或申诉，不要反复改本地配置。
- **每次测试后清场**：删除临时项目/线程（官方 `t3 project remove --force`）、临时脚本、临时工作目录和自启的子进程树（`taskkill /F /T /PID`）；不要动用户自己的桌面端进程与项目。

## 手动接入与故障排查

- 架构原理、T3 热加载/探测机制、并行 Worktree/委派用法：读 `references/architecture.md`。
- 多机协作（environment link、主控机选择、任务搭建、远端不可达排查）、技能机制、模型分级与纯前端委派清单：读 `references/collaboration.md`。
- 各 Provider 逆向/协议细节（TeleAgent 加密与 HMAC、dsh configOptions、Raccoon llmBinding（camelCase wire 字段）、WorkBuddy 认证存储等）：读 `references/provider-protocols.md`。
- 症状 → 原因 → 修复速查表：读 `references/troubleshooting.md`。
- 需要单独重渲染某个脚本或查看模板占位符：查看 `scripts/templates/`（`{{T3_DIR}}`、`{{HOME}}`、`{{USER}}`、`{{ZCODE_DIR}}`、`{{RACCOON_DIR}}`、`{{BOX_HOME}}`、`{{OFFICE_RACCOON_DIR}}`、`{{DSH_BIN}}`、`{{DSH_HOME}}`、`{{TELEAGENT_DATA_DIR}}`、`{{TELEAGENT_CONFIG_DIR}}`、`{{TELEAGENT_CACHE_DIR}}`、`{{T3_APP_EXE}}`、`{{PHANTHY_APP_EXE_WIN}}`、`{{T3_CLI_EXE_FWD}}`、`{{T3_HOME_FWD}}` 等）。

## 脚本清单

- `scripts/deploy.mjs`：一键检测 + 安装 + 配置 + 校验 + 冒烟测试主程序（全固定盘扫描 Agent 安装目录；按缺省层级链解析并回填默认/兜底/文本生成模型；`多Agent使用说明.txt` 自动生成第八节缺省层级）。
- `scripts/extract-teleagent-key.py`：从 TeleAgent `Local State` 通过 Windows DPAPI 提取 OSCrypt AES 密钥（写 `.oscrypt-key`，不打印密钥/令牌明文）。
- `scripts/templates/`：桥接器与启动器模板（`team-router-acp.mjs`、`zcode-acp.mjs`、`teleagent-acp.mjs`、`scnet-acp.mjs`、`codebuddy-edition-launcher.mjs`、`codebuddy-edition-login.mjs`、`dsh-acp-launcher.mjs`、`raccoon-acp-launcher.mjs`、`raccoon-t3-mcp-proxy.mjs`、`antigravity-acp-launcher.mjs`、`phanthy-acp-launcher.mjs`、`phanthy-ui-acp.py`、`zhipu-ui-acp.mjs`、`traecn-ui-acp.mjs`、`grok-acp-launcher.mjs`、`launch-t3-clean.mjs`、`t3-model-tier.mjs`、`t3-quota.mjs`、`tiered-delivery.ts`、`quick-task.ts`、`Login-*.cmd.tpl`、`Start-T3-Clean.cmd.tpl`）。占位符：`{{ANTIGRAVITY_AGY_EXE}}`、`{{PHANTHY_EXE}}`、`{{PHANTHY_APP_EXE_WIN}}`、`{{PYTHON_EXE}}`、`{{GROK_EXE}}`、`{{GROK_HOME}}`、`{{SCNET_APP_EXE}}`、`{{ZHIPU_APP_EXE_FWD}}`、`{{ZHIPU_APP_EXE_WIN}}`、`{{ZHIPU_USER_DATA_FWD}}`、`{{TRAECN_APP_EXE_FWD}}`、`{{TRAECN_USER_DATA_FWD}}`、`{{APPDATA_FWD}}`、`{{T3_CLI_EXE_FWD}}`、`{{T3_HOME_FWD}}`、`{{NODE_EXE_FWD}}` 及对应 `_WIN` 版本。
- `assets/workbuddy-cn-product.json`、`assets/workbuddy-ai-product.json`：WorkBuddy 双版本产品端点快照，用于锁定站点与模型。

## 多机任务委派（主控机 `tools/t3-fleet.mjs`，两种模式）

- **模式 A「主控机本地任务」**：duodao 等只放主控机的项目，一律用
  `node tools/t3-fleet.mjs local --project <路径|项目id> --task "..." [--title ...] [--provider team --model team]`
  只在本机启动 T3 线程，绝不联系被控机。
- **模式 B「各机本地任务」**：主控机通过 peer-link MCP 指挥被控机完成其本地任务：
  - `node tools/t3-fleet.mjs status`：查看本机项目/线程 + 各被控机项目/线程（确认是否真的调用了被控机）；
  - `node tools/t3-fleet.mjs remote <ee71|zhuanz> --task "..." [--project <被控机项目id>] [--provider workbuddyai|teleagent] [--model <slug>] [--attach a,b] [--archive]`（`--attach` 可上传附件给被控机线程；`--force` 允许 duodao 任务跨机）；
  - `node tools/t3-fleet.mjs fleet --manifest tasks.json [--archive]`：并行下发多机本地任务并汇总（manifest 项可带 `attachments:[...]`）。
- 配置：`<T3_HOME>/userdata/fleet-targets.json`（每台被控机的 url / tokenFile / t3Dir）。
- 护栏：`remote` / `fleet` 的任务文本含 `duodao` 或指向主控机 duodao 项目会被拒绝（除非 `--force`）；duodao 任务必须留在主控机。
- 被控机目前只注册了自动生成的 `No project`（scratch），没有 duodao 仓库；duodao 仓库内已配 `tools/delegate.mjs` + `docs/多机委派规则.md`（主控自主委派只读/附件子任务，EE71→workbuddyai/deepseek-v4.1-flash、ZhuanZ→teleagent/chat-pro）。
