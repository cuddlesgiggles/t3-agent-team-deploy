---
name: t3-agent-team-deploy
description: Deploy, migrate or repair a T3 Code multi-agent team on Windows by wiring locally installed AI agents — ZCode (GLM), 豆包 Doubao, WorkBuddy (国内版), WorkBuddy AI (国际版), TeleAgent (星辰), DeepSeek Harness (dsh), 商汤小浣熊 (Raccoon), Antigravity (Google), PhanthyWork (Phanthy, desktop UI bridge), SCnet (超算互联网), Grok (xAI Build) and DevEco Code — into T3 Code as ACP providers, with bridges/launchers, isolated profiles, login scripts, model-tier durable workflows (tiered-delivery / quick-task), multi-machine collaboration (t3 environment link, master-machine selection, task setup) and readiness verification. Use when asked to set up a T3 Code agent team, 一键部署 T3 多 Agent、把某个 Agent 接入 T3、修复/验证 T3 provider、复刻/迁移本机 T3 多 Agent 协作环境、或规划多机任务委派与任务搭建.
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
| `--t3-dir <dir>` | 部署目录，默认 `E:\T3Code` |
| `--only id1,id2` / `--skip id` | 只部署/跳过指定 Provider（`zcode,doubao,workbuddy,workbuddyai,teleagent,dsh,raccoon,deveco,antigravity,phanthy,scnet,grok`） |
| `--install-missing` | 自动 `npm i -g` 补装缺失的 dsh / 豆包 CLI；自动下载 CodeBuddy / Antigravity `agy.exe`；为 Phanthy UI 桥 `pip install uiautomation` |
| `--no-download-agy` | 禁止自动下载 Antigravity `agy.exe`（约 317MB） |
| `--no-download-t3` | 禁止自动下载 T3 Code |
| `--dry-run` | 只打印计划，不写文件 |
| `--launch` | 部署后以干净环境启动 T3 桌面端 |
| `--no-verify` / `--smoke-test` | 跳过状态校验 / 追加真实 T3 线程冒烟测试（自动清理测试项目） |
| `--no-set-env` | 不设置用户环境变量 `T3CODE_HOME` |
| `--json` | 输出机器可读摘要 |

部署脚本执行流程：检测/安装 T3 Code → 准备 `runtime/node.exe` → 检测各 Agent 安装路径（含 Python / uiautomation）→ 解包 TeleAgent 内核并提取 OSCrypt 密钥 → 渲染桥接器/启动器/登录脚本/产品快照/工作流/模型分级助手 → 合并写入 `home/userdata/settings.json` 的 `providerInstances`（并补 `workflowsEnabled: true`）→ 生成 `多Agent使用说明.txt` → 设置 `T3CODE_HOME` → 启动并校验各 Provider 状态缓存。

## Provider 接入矩阵

| Provider ID | 显示名 | 接入方式 | 登录/账号 | 委派边界 | 备注 |
|---|---|---|---|---|---|
| `zcode` | ZCode (GLM) | `bridges/zcode-acp.mjs` 调用 `ZCode/resources/glm/zcode.cjs` | 复用 ZCode 桌面版登录 | 常规 | 默认模型 `zcode-default`，支持 edit/plan/yolo 模式 |
| `doubao` | 豆包 Doubao | 直接运行 `doubao.exe acp serve` | `Login-Doubao.cmd` 扫码（豆包 App / 飞书 App，不能用微信） | 纯前端（C 端账号） | 原生 ACP；`initialize` 需非空 `clientInfo.name`；技能池 `~/.agents/skills` |
| `workbuddy` | WorkBuddy (国内版) | `codebuddy.exe --acp` + `codebuddy-edition-launcher.mjs cn` | `Login-WorkBuddy.cmd`（workbuddy.cn） | 纯前端（C 端账号） | 注入隔离 `USERPROFILE` 与国内站产品快照，authMethodId `internal` |
| `workbuddyai` | WorkBuddy AI (国际版) | 同上，参数 `ai` | `Login-WorkBuddyAI.cmd`（workbuddy.ai） | 纯前端（C 端账号） | 隔离目录；模型建议显式选 `deepseek-v4.1-flash`；与国内版是两款产品、各自单账号 |
| `teleagent` | TeleAgent (星辰) | `bridges/teleagent-acp.mjs` ↔ Go 内核 HTTP/SSE | 自动解密桌面版本地 token，无需重登 | 常规 | 数据隔离在 `providers/profiles/teleagent`；默认 `chat-pro`，可选 8 个模型 |
| `dsh` | DeepSeek Harness (dsh) | `dsh-acp-launcher.mjs` 包装原生 `dsh acp` | 复用 `DSH_HOME` 登录与配置 | 常规 | 默认自动切 `deepseek-account/deepseek-flash`；技能池 `~/.dsh/skills` |
| `raccoon` | 商汤小浣熊 (Raccoon) | `raccoon-acp-launcher.mjs` 包装官方 `box-agent-acp.exe` | 复用 `.box-agent/config/auth.json` | 纯前端（C 端账号） | 通过 `_meta.llm_binding` 注入 hosted profile；技能池 `~/.box-agent/skills` |
| `deveco` | DevEco Code (鸿蒙) | 直接运行 `deveco.exe acp` | `Login-DevEco.cmd` 登录华为 ID | 常规 | 部署时默认 `enabled:false`，需要时改 `true` |
| `antigravity` | Antigravity (Google) | 官方 `agy.exe acp --process-per-session`（包装器） | `Login-Antigravity.cmd` 或 T3 中「Continue with Google」 | 常规 | 未登录时 T3 显示 `warning` / `unauthenticated`（模型仍列出）；**必须外网代理能通 Google OAuth** |
| `phanthy` | PhanthyWork (Phanthy) | **默认** `bridges/phanthy-ui-acp.py` 桌面 UI 桥（Python + uiautomation：选工作区 → 新建/续开任务 → 输入框填提示词 → 点运行 → 读回复）；无 Python/uiautomation 时回退 `phanthy-codeo.exe acp` 旧方案 | 复用桌面版已登录账号；桌面端需保持运行 | **纯前端（严格受限）** | 官方云拒绝非桌面推理（403），故走界面层；免费号 CLI 会 402；只给任务、读回复，不改配置不并发 |
| `scnet` | SCnet (超算互联网) | 自写 `bridges/scnet-acp.mjs` 直连客户端本地命名管道 RPC | 复用「计算服务」客户端登录态（未运行自动拉起） | 常规 | 31 个模型下拉（`SCNet-Max` 默认）、自动批准操作、退出清理 SCnet 会话；**推理需账户余额**（0 余额返回 402 `model.quota_exceeded`，桥接器自动输出中文充值提示） |
| `grok` | Grok (xAI Build) | `grok agent stdio`（包装器设 `GROK_HOME` 与干净环境） | `Login-Grok.cmd` 登录 xAI 账号 | 纯前端（C 端账号） | 不要用 T3 内置 legacy `grok` 驱动（二进制硬编码禁用）；`grok-4.6`/`grok-4.5` + effort 下拉；**推理需代理能通 `auth.x.ai` 且 OAuth 未过期** |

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
2. **建任务**（三选一，按主控机选）：
   - 本机主控、单线程：`t3 thread start <project> "<任务说明>" --provider <id> --model <slug> [--branch <branch>] --wait --json`（远端主控时在 T3 界面把环境切到该远端再建线程，`project` 填远端机器上的路径）。
   - 本机主控、分级交付：`t3 workflow start tiered-delivery --base-dir <T3_HOME> --key <唯一key> --input '{"project":"<主控机项目路径>","task":"<需求>"}' --json`（S 规划 → M 执行 → S 复核 → L 汇总）。
   - 简单问题：`t3 workflow start quick-task --base-dir <T3_HOME> --key <唯一key> --input '{"project":"<主控机项目路径>","task":"<问题>"}' --json`。
3. **分支与回流**：远端在主控机项目里新建分支干活，`git push` 后由本机（或指定合并点）review 合并；**不跨机直接改别人目录**。
4. **验证与清场**：`t3 thread show <id>` / `t3 workflow show <runId>` 读结果；测试项目/线程用 `t3 project remove <id> --force` 清理；不留测试项目与测试线程。
5. **回报**：把 任务 → 主控机 → 线程/运行 ID → 分支 → 结果路径 回报给用户。

## 模型分级与工作流

- 分级（本机 2026-12 实测，模型 slug 因账号/版本而异，先用 `t3-model-tier.mjs show` 核对）：
  - S 档 最强（规划/复杂/复核）：`claudeAgent/claude-opus-5-6`（备选 `workbuddyai/gpt-6.3-astra`、`doubao/person-glm-5-4`）
  - M 档 中等（执行/日常编码）：`doubao/person-deepseek-v4-1-flash-261017`（备选 `teleagent/chat-pro`、`workbuddyai/deepseek-v4.1-flash`）
  - L 档 低耗/免费（简单问题/标题等文本生成/压缩上下文）：`doubao/seed-lite-7b`（备选 `teleagent/chat-nano`、`workbuddyai/hy4flash-free`、`phanthy/Phai-A1`）
- `settings.json` 全局键：`defaultModelSelection`（新线程默认，建议 M 档）、`fallbackModelSelection`（兜底）、`textGenerationModelSelection`（标题等文本生成，建议 L 档）、`backgroundCompactionEnabled: true`、`idleCompaction: "onReturn"`、`workflowsEnabled: true`。
- 定义文件：`<T3_HOME>/workflows/tiered-delivery.ts`、`quick-task.ts`（文件名需匹配 `[A-Za-z0-9_][\w.-]*\.(ts|mts|js|mjs)`；注册成功后服务日志 `server.trace.ndjson` 有 `Workflows registered`）。
- 助手脚本：`node <T3_DIR>/tools/t3-model-tier.mjs show | use <S|M|L> <threadId> | compact <threadId> [--restore S|M|L] | workflow <name> <project> <task>`。
- 压缩上下文用**线程当前模型**：先 `compact` 把线程切到 L 档，压缩完再 `use` 切回。

## 技能（Skill）机制

- T3 自身扫描目录（`skills` 模块 `inspectCursorSkills`）：`<HOME>/.cursor/skills`、`<HOME>/.agents/skills`、`<HOME>/.codex/skills`、`<HOME>/.claude/skills`（用户级）+ 项目目录下同名 4 个（project 级）+ `<HOME>/.cursor/skills-cursor`（系统级）；子目录需含 `SKILL.md`（frontmatter：`name` / `description` / `surfaces` / `disable-model-invocation` / `user-invocable`）。
- 输入框三种触发：`$` 插入 `$技能名 `（Provider 原生识别）；`:` 读取该技能 `SKILL.md` 全文直接插进草稿（任何 Provider 通用）；斜杠菜单 `/skill:name` 走 Provider 原生投递（依赖 Provider 上报）。
- 各 Provider 技能池各自独立：claudeAgent≈`~/.claude/skills`、doubao≈`~/.agents/skills`、zcode≈`~/.zcode/skills`、dsh≈`~/.dsh/skills`、raccoon≈`~/.box-agent/skills`、phanthy≈`~/.phanthy-code/skills`、workbuddy 用隔离 profile 的内置插件。
- 项目级落点 `.qoder/skills`、`.zcode/skills`、`.workbuddy/skills`、`.dsh/skills`（junction 挂载）不在 T3 扫描列表内，只对各自 CLI 生效；要让 T3 全 Provider 可见，需同时挂到项目 `.claude/skills` 或 `.agents/skills`。

## 风控与纯前端任务委派边界（严格受限客户端）

- **A 官方直连通道**（单账号 + 官方 CLI/官方接口）：zcode、teleagent、dsh、antigravity、scnet、deveco。可常规委派：规划、编码、测试、长任务、并行。
- **B 严格受限客户端**（PhanthyWork 桌面 UI 桥；以及平台侧风控严格的 C 端账号：doubao、workbuddy、workbuddyai、raccoon、grok）：**只做纯前端任务委派**——仅通过界面输入框 + 工作区识别派任务、读回复；不改其配置/数据库/内部接口/签名；不并发、不多开、不批量、不高频；单账号固定；人工在场；出现风控/验证码/异常提示立即停止并告知用户。
- **C 第三方中转**（如 claudeAgent 走自定义 `ANTHROPIC_BASE_URL`）：不当作官方通道；注意 key 失效、限流与数据经第三方的合规问题；不用于敏感数据。
- 铁律：一平台一账号；不批量注册；不逆向签名；不把同一账号分给多机并发；额度优先走官方 API Key / 官方订阅；同一 Provider 多机协作时各机用各自本机登录态。

## 部署后必须做的事

1. **引导用户完成需要登录的 Provider**：双击 `T3_DIR` 下的 `Login-*.cmd`（由资源管理器/用户本人执行，不要在沙箱终端里直接拉起）。ZCode / TeleAgent / dsh / 小浣熊 通常复用现有登录态，无需重登。Phanthy 桌面 UI 桥需要 PhanthyWork 桌面端已登录并保持运行。
2. **启动 T3**：双击 `Start-T3-Clean.cmd`（或已打开的 T3 桌面端会热加载 `settings.json`）。等 5–15 秒让 T3 完成各 Provider 探测，读取 `T3_DIR/home/caches/<id>.json`，确认 `status: "ready"` 与模型列表。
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
- **干净环境启动 T3**：T3 及所有 Agent 子进程必须由 `Start-T3-Clean.cmd` / `launch-t3-clean.mjs` / 资源管理器启动，不能从带沙箱的 AI 终端直接裸跑，否则会继承 `CODEBUDDY_*`、`HTTP_PROXY`、`NODE_OPTIONS`、`BASH_ENV` 等导致 `Authentication required`、`setProxy instanceof URL` 或探针失败。
- **隔离登录态**：WorkBuddy 双版本必须注入隔离 `USERPROFILE`（`FileAuthenticationStorage` 认 `os.homedir()` 而非 `CODEBUDDY_CONFIG_DIR`）；TeleAgent 内核数据用独立 `XDG_DATA_HOME`；dsh 不改全局 `settings.yaml` 默认模型，只在包装器内自动切模型。
- **受限客户端只做纯前端委派**：见「风控与纯前端任务委派边界」；违反则可能触发平台风控。
- **账号被平台禁用/封停不是本地问题**：若 Provider 返回 403 / suspended / user disabled（如小浣熊 `COMMON_USER_DISABLED`、DevEco 华为号 suspended、DeepSeek 环境变量 Key 失效），先用真/假 token 对比确认是账号级限制，再让用户在对应桌面版换号重登或申诉，不要反复改本地配置。
- **每次测试后清场**：删除临时项目/线程（官方 `t3 project remove --force`）、临时脚本、临时工作目录和自启的子进程树（`taskkill /F /T /PID`）；不要动用户自己的桌面端进程与项目。

## 手动接入与故障排查

- 架构原理、T3 热加载/探测机制、并行 Worktree/委派用法：读 `references/architecture.md`。
- 多机协作（environment link、主控机选择、任务搭建、远端不可达排查）、技能机制、模型分级与纯前端委派清单：读 `references/collaboration.md`。
- 各 Provider 逆向/协议细节（TeleAgent 加密与 HMAC、dsh configOptions、Raccoon llm_binding、WorkBuddy 认证存储等）：读 `references/provider-protocols.md`。
- 症状 → 原因 → 修复速查表：读 `references/troubleshooting.md`。
- 需要单独重渲染某个脚本或查看模板占位符：查看 `scripts/templates/`（`{{T3_DIR}}`、`{{HOME}}`、`{{USER}}`、`{{ZCODE_DIR}}`、`{{RACCOON_DIR}}`、`{{BOX_HOME}}`、`{{OFFICE_RACCOON_DIR}}`、`{{DSH_BIN}}`、`{{DSH_HOME}}`、`{{TELEAGENT_DATA_DIR}}`、`{{TELEAGENT_CONFIG_DIR}}`、`{{TELEAGENT_CACHE_DIR}}`、`{{T3_APP_EXE}}`、`{{PHANTHY_APP_EXE_WIN}}`、`{{T3_CLI_EXE_FWD}}`、`{{T3_HOME_FWD}}` 等）。

## 脚本清单

- `scripts/deploy.mjs`：一键检测 + 安装 + 配置 + 校验 + 冒烟测试主程序。
- `scripts/extract-teleagent-key.py`：从 TeleAgent `Local State` 通过 Windows DPAPI 提取 OSCrypt AES 密钥（写 `.oscrypt-key`，不打印密钥/令牌明文）。
- `scripts/templates/`：桥接器与启动器模板（`zcode-acp.mjs`、`teleagent-acp.mjs`、`scnet-acp.mjs`、`codebuddy-edition-launcher.mjs`、`codebuddy-edition-login.mjs`、`dsh-acp-launcher.mjs`、`raccoon-acp-launcher.mjs`、`antigravity-acp-launcher.mjs`、`phanthy-acp-launcher.mjs`、`phanthy-ui-acp.py`、`grok-acp-launcher.mjs`、`launch-t3-clean.mjs`、`t3-model-tier.mjs`、`tiered-delivery.ts`、`quick-task.ts`、`Login-*.cmd.tpl`、`Start-T3-Clean.cmd.tpl`）。新增占位符：`{{ANTIGRAVITY_AGY_EXE}}`、`{{PHANTHY_EXE}}`、`{{PHANTHY_APP_EXE_WIN}}`、`{{PYTHON_EXE}}`、`{{GROK_EXE}}`、`{{GROK_HOME}}`、`{{SCNET_APP_EXE}}`、`{{APPDATA_FWD}}`、`{{T3_CLI_EXE_FWD}}`、`{{T3_HOME_FWD}}` 及对应 `_WIN` 版本。
- `assets/workbuddy-cn-product.json`、`assets/workbuddy-ai-product.json`：WorkBuddy 双版本产品端点快照，用于锁定站点与模型。
