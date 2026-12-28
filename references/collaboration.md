# 多机协作 · 主控机选择 · 任务搭建 · 技能机制 · 风控边界

本文件补充 `SKILL.md` 未展开的操作细节，全部基于 2026-12 本机实测（T3 Code 0.1.17，Windows）。

## 1. 多机协作（t3 environment link）

### 1.1 架构

- 每台机器各跑一个 T3 服务（桌面端或 `t3 serve`，默认 `127.0.0.1:3773`），各自有独立 `T3CODE_HOME`、项目、Provider 登录态。
- 跨机用 Tailscale + `t3 environment link`：被控机通过 `tailscale serve --bg 10443 http://127.0.0.1:3773` 暴露到 tailnet，主控机 `t3 environment link` 建立绑定（有效期默认 30 天）。
- 绑定后，本机 T3 界面可以把**环境**切到远端：在远端环境新建线程/发消息/审批，agent 在远端机器上跑（用它自己的项目路径、Provider 和账号）。
- 本机侧的远端项目路径与远端机器上的路径无关；工作流里 `project` 必须填**主控机上的真实路径**。

### 1.2 常用命令

```bash
export T3CODE_HOME="E:\T3Code\home"
T3="E:\T3Code\bin\t3.cmd"

"$T3" environment list --base-dir E:/T3Code/home --json     # 看已 link 的环境与 status
"$T3" environment link <url-or-token> --base-dir E:/T3Code/home
"$T3" environment unlink <environmentId> --base-dir E:/T3Code/home
```

`environment list` 字段：`environmentId`、`label`、`urls`、`access`、`linkedAt`、`expiresAt`、`lastReachedAt`、`status`（`reachable` / `unreachable`）。

### 1.3 远端不可达排查（`status: unreachable`）

1. `tailscale status`：确认该机器在线（`active`）。
2. 本机 `curl -m 6 -o /dev/null -w "%{http_code}" http://<远端 tailnet 域名>:10443/`：
   - `502` = 远端 `tailscale serve` 规则还在，但它本机 `127.0.0.1:3773` 没在监听 → **远端 T3 服务没启动**。
   - 超时 = Tailscale 不通或 serve 规则丢失。
3. 让用户在远端：打开 T3 Code 桌面端，或运行
   `t3 serve --base-dir <远端 T3 home> --tailscale-serve --tailscale-serve-port 10443`
   并保持登录、不休眠；确认远端 `tailscale serve status` 显示 `10443 → 127.0.0.1:3773`。
4. 回到本机重新 `t3 environment list`，`status` 变 `reachable` 才可派活。

### 1.4 远端参与工作的方式

- **被本机派活（主）**：本机 T3 新建线程/工作流时把环境切到远端（或工作流步骤指定远端环境）。
- **远端 Agent Team 路由（推荐）**：远端执行机同样跑过 `deploy.mjs`，`settings.json` 里也有 Provider `team` 与 `bridges/team-router-acp.mjs`。主控机在 T3 界面把环境切到远端 → 新建线程 → 模型选择器选「Agent Team (路由)」→ 模型选 `team`（全流程 S→M→S→L）或 `S`/`M`/`L`（单档）。路由在**远端本机**解析远端自己的降级链（远端装了哪些 Agent、哪些 ready 就用哪些），主控机不需要知道远端的 Provider 细节；输出全部落在该远端线程里。
- **远端独立干活**：直接登录远端 T3 在它自己的项目里开线程；本机也能看到。
- **Git 回流**：远端在分支上开发 → `git push` → 本机（或指定合并点）review + 合并。**不跨机直改别人目录**。

## 2. 主控机选择（每次任务必问）

在搭建任何任务前，先向用户确认：**这个任务由哪台电脑作为主控机？**

- 候选：本机 + `environment list` 里所有 `status=reachable` 的远端环境。
- 批量任务逐条确认，输出表：

| 任务 | 主控机 | 项目路径 | 环境 ID | Provider / 模型档 | 分支 | 合并点 |
|---|---|---|---|---|---|---|
| T1 | 本机 | `G:\...\duodao` | （本机留空） | `doubao` M 档 | `task-t1` | 本机 |
| T2 | `ZhuanZ` | 远端 `duodao` 路径 | `e4e6...` | 远端 `zcode` | `task-t2` | 本机 |

- 规则：未确认主控机 → 不建项目/线程/工作流/分支；主控机不可达 → 不硬派，先恢复连通；受限客户端任务只派纯前端任务（见第 5 节）。
- 默认主控机约定：用户明确约定后（如「本机 cuddles 为主控机，手机端也直接给 cuddles 下单」）可沿用，不必每次重复询问；换主控机或用户改口时再确认。手机/平板只是连到主控机 T3 的远程客户端（Tailscale → `tailscale serve` 10443 → 主控机 `127.0.0.1:3773`），执行始终在主控机上。

## 3. 任务搭建（确认主控机后）

```bash
export T3CODE_HOME="E:\T3Code\home"
T3="E:\T3Code\bin\t3.cmd"

# 0) 主控机项目（远端需在远端机器上登记；本机示例）
"$T3" project add "G:\bigAgentTeamWork\GameTeam\duodao" --title duodao

# 1) 单线程（可带 worktree/分支隔离）
"$T3" thread start "G:\bigAgentTeamWork\GameTeam\duodao" "<任务说明>" \
  --provider doubao --model person-deepseek-v4-1-flash-261017 \
  --worktree main --branch task-xxx --wait --json

# 2) 分级工作流（S 规划 → M 执行 → S 复核 → L 汇总）
"$T3" workflow start tiered-delivery --base-dir E:/T3Code/home --key tiered-<时间戳> \
  --input '{"project":"G:\\bigAgentTeamWork\\GameTeam\\duodao","task":"<需求>"}' --json

# 3) 轻量工作流（L 档单步）
"$T3" workflow start quick-task --base-dir E:/T3Code/home --key quick-<时间戳> \
  --input '{"project":"G:\\bigAgentTeamWork\\GameTeam\\duodao","task":"<问题>"}' --json

# 4) 查看与清理
"$T3" thread show <threadId> --base-dir E:/T3Code/home --json
"$T3" workflow list --base-dir E:/T3Code/home --json
"$T3" workflow show <runId> --base-dir E:/T3Code/home --json
"$T3" project remove <projectId> --force     # 测试项目清场
```

- 远端主控：在 T3 界面切环境后建线程/运行工作流（`project` 填远端路径）；CLI 的 `thread start` 目前没有 `--environment` 参数。
- 工作流定义文件位于 `<T3_HOME>/workflows/*.ts`，服务热加载；注册成功可在 `userdata/logs/server.trace.ndjson` 搜 `Workflows registered` 核对。
- 当前 `tiered-delivery.ts` / `quick-task.ts` 的步骤默认在本机执行，未带 `environment` 字段；要跨机跑，优先用界面切环境或后续给工作流加环境参数并实测。

## 4. 模型分级、缺省降级链与压缩

每档是一条**降级链**（从上到下取第一个本机可用项；风险标记 A=官方直连 B=受限客户端 R=桌面UI桥；`claudeAgent` 已退出队伍、没有 opus 第三方中转；magpie 网关模型只在 `zcode` 内考虑，`zcode-default` 背后走 magpie）：

| 档 | 用途 | 降级链（→ 顺序） |
|---|---|---|
| S | 规划、复杂问题、复核 | `teleagent/kimi-k3.1-pro-a`(A) → `zcode/auto/kimi-k3.1-pro`(A) → `zcode/trae-cn/minimax-m4-max`(A) → `zcode/trae-cn/deepseek-v4.1-flash-1214`(A) → `deveco/DeepSeek-V4.1-Flash-1214`(A) → `workbuddyai/kimi-k3.1-pro`(B) → `workbuddyai/minimax-m4`(B) → `workbuddyai/deepseek-v4.1-flash`(B) → `workbuddy/kimi-k3.1-pro`(B) → `workbuddy/minimax-m4`(B) → `workbuddy/deepseek-v4.1-flash`(B) → `doubao/person-kimi-k3-1-pro-261111`(B) → `doubao/person-minimax-m4`(B) → `doubao/person-deepseek-v4-1-flash-261017`(B) → `raccoon/sn-kimi-k3-1-pro`(B) → `raccoon/sn-minimax-m4`(B) → `raccoon/sn-deepseek-v4-1-flash-1214`(B)（规划最优先 kimi-k3.1；已移除 scnet；前 5 项 A 类，后 12 项 B 类） |
| M | 执行、日常编码 | `teleagent/chat-pro`(A) → `deveco/DeepSeek-V4.1-Flash-1214`(A) → `zcode/zcode-default`(A) → `doubao/person-deepseek-v4-1-flash-261017`(B) → `workbuddyai/deepseek-v4.1-flash`(B) → `workbuddy/deepseek-v4.1-flash`(B) → `raccoon/sn-deepseek-v4-1-flash-1214`(B) → `scnet/SCNet-Max`(A, 低优先级) → `zhipu/GLM-5.3-Flash`(R, 需 `--allow-restricted`) |
| L | 简单问题、标题等文本生成、压缩上下文 | `teleagent/chat-nano`(A) → `zcode/minimax-code/MiniMax-M3.1-Flash`(A) → `zcode/zcode-default`(A) → `workbuddyai/hy4flash-free`(B) → `workbuddy/hy4flash-free`(B) → `doubao/seed-lite-7b`(B) → `scnet/SCNet-Max`(A, 低优先级) → `raccoon/sn-sensenova-6-8-flash-lite`(B) → `zhipu/GLM-5.3-Flash`(R, 需 `--allow-restricted`) → `phanthy/Phai-A1`(R, 需 `--allow-restricted`) |

### 4.1 解析规则（`t3-model-tier.mjs plan|resolve|show`）

- 可用 = `settings.json` 已接入且 `enabled !== false` + `caches/<id>.json` 的 `status` 为 `ready`（或 T3 未启动无缓存时按已接入判定）+ 该 Provider 的 `models[].slug` 含候选模型；内置 `codex` **必须有 `ready` 缓存才算可用**；`claudeAgent` 已退役（`RETIRED_PROVIDERS`），永不参与分档。
- 链上全不可用 → 兜底从任意可用 Provider 取默认模型（跳过 `claudeAgent`）；`zhipu`、`phanthy`（R 类桌面 UI 桥）永远不自动选，除非显式 `--allow-restricted`。
- 风险顺序即链顺序：有 A 类官方通道时 S/M 档不会落到 B 类；B 类只做兜底且只接纯前端任务。
- 部署脚本 `deploy.mjs` 用同一套链解析并写入/修正 `settings.json` 的 `defaultModelSelection`（M 首选）、`fallbackModelSelection`（M 次选）、`textGenerationModelSelection`（L 首选）；本机缺失的已配置 Provider 会被替换并 warning。

### 4.2 缺省场景的固定安排

| 缺失情况 | 工作安排 |
|---|---|
| 缺 `doubao` | M 档由 `teleagent/chat-pro` → `scnet` → `deveco` → `zcode` 兜住；L 档 `teleagent/chat-nano` → `scnet/GLM-5.3-Flash` → `zcode` |
| 缺 `teleagent` | M 档降 `scnet/DeepSeek-V4.1-Flash-261214` → `deveco/DeepSeek-V4.1-Flash-1214` → `zcode/zcode-default` → `doubao/person-deepseek-v4-1-flash-261017` |
| 缺 `scnet` / `zcode` / `raccoon` / `grok` / `antigravity` / `deveco` | 不影响团队，只少一个通道，链自动跳过 |
| 缺 `phanthy` / `zhipu`（或桌面端未开 / 缺 Python+uiautomation / 调试端口被占用） | 不做纯前端 UI 委派，该能力直接跳过；其余流程照常 |
| 只剩 1 个 Provider | S/M/L 三档全落到它（用它可用模型挑最强/最省）；只剩受限客户端时只接纯前端任务，编码/测试改人工或补接官方通道 |
| 某 Provider 临时故障（未登录 / 402 / key 过期） | 解析器跳过；已开线程 `t3-model-tier.mjs use <档> <threadId>` 切到解析后的可用模型继续 |
| 新机器/换盘安装 | `deploy.mjs` 全盘扫描检测（任意盘符，含 `<盘>:\Program Files\...`），检测到谁就按谁填链 |

### 4.3 命令

```bash
node <T3_DIR>/tools/t3-model-tier.mjs show          # 三档链每个候选 ✓/✗ + 本机解析结果 + 当前 settings
node <T3_DIR>/tools/t3-model-tier.mjs plan          # 三档解析结果（--json 机器可读）
node <T3_DIR>/tools/t3-model-tier.mjs resolve M     # 单档解析（输出 instanceId/model）
node <T3_DIR>/tools/t3-model-tier.mjs use M <threadId>
node <T3_DIR>/tools/t3-model-tier.mjs compact <threadId> [--restore S|M|L]
node <T3_DIR>/tools/t3-model-tier.mjs workflow tiered-delivery "<project>" "<task>"   # 自动带入解析后的 S/M/S/L 模型
node <T3_DIR>/tools/t3-model-tier.mjs workflow quick-task "<project>" "<task>"         # 自动带入 L 档模型
```

- `settings.json` 键：`defaultModelSelection`、`fallbackModelSelection`、`textGenerationModelSelection`、`backgroundCompactionEnabled`、`idleCompaction`、`workflowsEnabled`。
- 压缩上下文使用线程当前模型：`compact` 先把线程切到 L 档，压缩后再 `use` 切回。
- 模型 slug 随账号/版本变化，先 `show` 核对；工作流内 `TIERS` 可改；解析结果可作 `--input` 里的 `planModel/executeModel/reviewModel/summaryModel` 覆盖值。
- 配额：解析档位时会跳过已达请求上限（按请求次数）的 Provider 并降级到链上下一个，详见第 8 节；临时绕过加 `--ignore-quota`。

### 4.4 模型选择器直选路由（Provider `team`）

- 部署脚本会渲染 `bridges/team-router-acp.mjs` 并在 `settings.json` 写入 Provider `team`（显示名「Agent Team (路由)」）。
- 在 T3 新建线程的**模型选择器**里直接选：
  - `team`：多 Agent 全流程（1/4 S 规划 → 2/4 M 执行 → 3/4 S 复核 → 4/4 L 汇总），每步实时流式输出阶段标题与模型；
  - `S` / `M` / `L`：单档路由，按降级链解析本机可用 Provider 后代理到其 ACP 桥接器（不含受限项）；
  - `L-restricted`：L 档，但给 `t3-model-tier.mjs resolve L` 加 `--allow-restricted`，降级链末尾的 `zhipu/GLM-5.3-Flash`、`phanthy/Phai-A1`（R 类）可被兜底选中；
  - `phanthy`：显式指定 phanthy（R 类桌面 UI 桥，`Phai-A1`），仅纯前端任务：单账号、不并发、不多开、人工在场、出现风控立即停；
  - `zhipu`：显式指定智谱清言（R 类桌面 UI 桥，`GLM-5.3-Flash`，CDP 驱动官方桌面端），仅纯前端任务：单账号、不并发、不多开、人工在场、出现风控立即停；
  - 全流程的显式开关：环境变量 `TEAM_ROUTER_ALLOW_RESTRICTED=1` 时，`team` 的每个阶段解析都允许 R 类（`zhipu`/`phanthy`）兜底（默认关闭，只走 A/B 类）。
  - 配额：每次路由阶段调用记 1 次请求（`team` 全流程 = 4 次）；超限的 Provider 自动降级，全链超限则本阶段输出 `[… 中断] 本机可用 Provider 均已达到请求上限…`；`TEAM_ROUTER_IGNORE_QUOTA=1` 可临时忽略配额（详见第 8 节）。
- 路由桥内部调用 `t3-model-tier.mjs resolve <档> --json` 解析模型，再按 `settings.json` 的 `providerInstances[实例].config.commandPath/commandArgs` 启动对应 Provider 桥；不新建 T3 子线程，全部输出落在当前线程。
- **远端执行机**：`deploy.mjs` 无条件渲染 `bridges/team-router-acp.mjs` 并写入 `entries.team`（模板里 `{{T3_DIR}}`/`{{T3_HOME_FWD}}`/`{{NODE_EXE_FWD}}` 按该机路径渲染），所以远端跑完部署/更新后模型选择器同样有「Agent Team (路由)」。远端任务直接在主控机 T3 界面切环境后选它即可；远端也可在 `多Agent使用说明.txt` / `t3-model-tier.mjs show` 里核对 `caches/team.json` 为 ready 且模型含 `team, S, M, L`。
- 前置条件：T3 服务运行中；首次写入后 T3 会自动探测并生成 `caches/team.json`（status=ready，models: team, S, M, L, L-restricted, phanthy, zhipu）；若模型选择器没出现，重开新建线程对话框或重启 T3。

## 5. 风控与纯前端任务委派边界

### 5.1 分级

| 等级 | Provider | 允许的委派 |
|---|---|---|
| A 官方直连（官方 CLI/接口、单账号） | zcode、teleagent、dsh、antigravity、scnet、deveco | 常规委派：规划、编码、测试、长任务、并行 |
| B 严格受限客户端（桌面 UI 自动化或 C 端强风控账号） | phanthy（UI 桥）、zhipu（智谱清言 CDP UI 桥）、doubao、workbuddy、workbuddyai、raccoon、grok | **只做纯前端任务委派**：只经界面输入框 + 工作区识别派任务、读回复；不改配置/数据库/内部接口/签名；不并发、不多开、不批量、不高频；单账号；人工在场；出现风控/验证码立即停 |
| C 第三方中转（自定义 `ANTHROPIC_BASE_URL` 等） | 不作为团队分档来源 | 不当官方通道；注意 key 失效、限流与数据经第三方；不用于敏感数据。`claudeAgent` 已退出队伍（没有 opus 第三方中转） |

### 5.2 纯前端任务委派清单（B 级）

- 只做：在客户端界面新建/打开任务 → 选工作区 → 输入框粘贴任务 → 点运行 → 等完成 → 复制回复。
- 不做：改客户端配置/数据库/本地存储、抓包重放、伪造签名、调用内部接口、批量并发、多账号切换、绕过验证码。
- 节奏：单账号、低频、串行；一个任务完成后确认回复再发下一个；异常/限流/验证码立即停并告知用户。
- 多机协作时：同一平台账号不要在多台机器同时并发；各机用各自本机登录态。

### 5.3 PhanthyWork UI 桥（`bridges/phanthy-ui-acp.py`）

- 依赖：Python 3 + `uiautomation`、`comtypes`（`python -m pip install uiautomation`）；PhanthyWork 桌面端已登录并保持运行。
- 环境变量：`PHANTHY_EXE`（桌面端路径，默认按检测结果写入）、`PHANTHY_UI_POLL_SEC`（1.5）、`PHANTHY_UI_MAX_TURN_SEC`（1800）、`PHANTHY_UI_START_TIMEOUT`（90）、`PHANTHY_UI_READY_TIMEOUT`（25）。
- 流程：EnumWindows 找标题 `PhanthyWork` 窗口 → `Chrome_RenderWidgetHostHWND` → UI Automation 树 → 按中文控件名（`新建任务`、`选择项目...`、`打开本地文件夹`、`运行`、`已完成`、`Copy reply`）操作 → 取回复文本 → 以 ACP `agent_message_chunk` 回流。
- 故障：界面未就绪/树为空 → 确认桌面端已打开并登录；「本地服务暂未恢复 / 会话列表加载失败」→ 重启 PhanthyWork 桌面端；回复带「已完成 N 秒」→ 检查回复提取的几何过滤。
- 每个 ACP session 对应一个会话标题，后续轮次按标题重新打开以延续上下文。

### 5.4 智谱清言 UI 桥（`bridges/zhipu-ui-acp.mjs`）

- 依赖：Node 22（内置 WebSocket，用 `runtime/node.exe` 即可）；智谱清言桌面端（Electron 壳加载 `https://agentmore.chatglm.cn/`）；本机已登录的 C 端账号。
- 启动：桥接器先查 `http://127.0.0.1:9333/json/version`；连不上就以 `--remote-debugging-port=9333` 启动桌面端（清理 `ELECTRON_RUN_AS_NODE`、`NODE_OPTIONS`、`CODEBUDDY_*`、代理变量）。**若桌面端已由用户手动打开（无调试端口），需先完全退出再重试**。
- 环境变量：`ZHIPU_APP_EXE`（桌面端路径，默认按检测结果写入）、`ZHIPU_USER_DATA`（默认 `%APPDATA%\ChatGLM`）、`ZHIPU_CDP_PORT`（9333）、`ZHIPU_STAGE_TIMEOUT_MS`（30 分钟）、`ZHIPU_APP_WAIT_MS`（40s）、`ZHIPU_LOCK_WAIT_MS`（15 分钟）。
- 模型：`GLM-5.3-Flash`（默认）/ `GLM-5.3` / `GLM-5.4`；`session/set_model` 后在下一次 prompt 前通过界面模型菜单（`.think-mode-button` → `.sender-think-menu__row--model`）切换。
- 流程：关闭积分弹窗 → 确认「对话」模式 → 新会话点 `新对话`（或已有 `convId` 时导航到 `/chat/general/<id>` 续聊）→ 输入框（`textarea.el-textarea__inner`，原生 setter + `input` 事件）→ 点 `.send-button` → 轮询最后一条 `.assistant-message-item` 里 `.markdown-body` 文本（排除 `.is-full-width` / `task-process-*` 思考块）→ 增量 `agent_message_chunk`；结束条件 = 发送键不再带 `--stop` 且文本稳定 2 次。
- 串行：桌面端只有一个窗口，用跨进程文件锁 `%APPDATA%\ChatGLM\.t3-zhipu-bridge.lock`（10 分钟过期）+ 进程内队列，同一时间只跑一个任务。
- 故障：`无法连接智谱清言调试端口` → 先完全退出桌面端再试；`未登录` → 双击 `Login-Zhipu.cmd` 登录；`未捕获到回复` / 12s 无输出 → 看桌面端窗口是否有积分不足/验证/限流提示；模型切换失败只记 stderr，不影响当前对话。

## 6. 技能（Skill）机制速查

- T3 扫描：`<HOME>/.cursor/skills`、`<HOME>/.agents/skills`、`<HOME>/.codex/skills`、`<HOME>/.claude/skills`（用户级）+ 项目下同名 4 个 + `<HOME>/.cursor/skills-cursor`（系统级）；子目录需 `SKILL.md`。
- 触发：`$` 原生提及（插入 `$name `）；`:` 读取 `SKILL.md` 全文插入草稿（全 Provider 通用）；`/skill:name` 走 Provider 原生投递。
- 各 Provider 原生技能目录：`~/.agents/skills`（doubao）、`~/.zcode/skills`（zcode）、`~/.dsh/skills`（dsh）、`~/.box-agent/skills`（raccoon）、`~/.phanthy-code/skills`（phanthy）；WorkBuddy 走隔离 profile 内置插件（`~/.claude/skills` 属内置 claudeAgent，已退出队伍、不参与分档）。
- 项目级落点 `.qoder/skills`、`.zcode/skills`、`.workbuddy/skills`、`.dsh/skills` 只对各自 CLI 生效；T3 全 Provider 可见需 `.claude/skills` 或 `.agents/skills`。

## 7. 登录态复用（先复用本机登录态，复用不到再让用户登录）

### 7.1 判定顺序（`deploy.mjs` 的 3.5 步，summary 输出 `login reused:` / `need login:`）

1. `T3_HOME/caches/<id>.json` 的 `status === "ready"` → **已复用**（T3 已验证本机登录态可用）。
2. `status` 为 `warning` / `unauthenticated` / `error` → **需用户处理**（说明原因：登录态过期 / 未授权 / 余额不足 / 代理不通）。
3. 无缓存（T3 未跑过）→ 查本机凭据文件，存在即 **已复用（待 T3 启动确认）**，不存在才 **需用户登录**。

### 7.2 各 Provider 复用来源

| Provider | 复用来源（只读本机，不打印内容） | 说明 |
|---|---|---|
| `zcode` | `%APPDATA%\ZCode`（桌面版登录） | 桥接器直接调 `zcode.cjs`，沿用桌面版登录 |
| `doubao` | `%LOCALAPPDATA%\doubao_cli\doubao-cli-pc-login` | 豆包 CLI 本机登录目录；失效再 `Login-Doubao.cmd` |
| `workbuddy` / `workbuddyai` | 隔离 profile `providers/profiles/workbuddy-{cn,ai}-home/AppData/Local/CodeBuddyExtension/Data/Public/auth/workbuddy-desktop(-ai).info` | 缺失时 `deploy.mjs` 自动从 `%LOCALAPPDATA%\CodeBuddyExtension\Data\Public\auth\` 或 `~/.workbuddy-ai/auth/` 复制，实现免重登复用 |
| `teleagent` | `~/.local/share/TeleAgent/current-owner.json` + `providers/teleagent/.oscrypt-key` | 自动 DPAPI 解密桌面版 token |
| `dsh` | `~/.dsh/.credentials.yaml`、`~/.dsh/.env` | `DSH_HOME` 共享本机登录与配置 |
| `raccoon` | `~/.box-agent/config/auth.json` | 复用桌面版登录态 |
| `grok` | `<grokHome>/auth.json`（`~/.grok/auth.json` 或 `D:\grok\home\auth.json`） | OAuth 过期才需 `Login-Grok.cmd`（需代理通 `auth.x.ai`） |
| `scnet` | `~/.sclaw/agent/auth.json`、`scnet-credentials`、`%APPDATA%\scnet-client\cli\runtime.json` | 复用「计算服务」客户端登录；推理另需账户余额（0 余额 402） |
| `phanthy` | `~/.phanthy-code/.credentials.json` + PhanthyWork 桌面端已登录 | UI 桥直接用桌面端账号，桌面端保持运行即可 |
| `zhipu` | `%APPDATA%\ChatGLM\Network\Cookies` + `logs/main.log` 的登录 token 记录 | UI 桥以调试端口启动桌面端，沿用 C 端登录态；只读判定，不打印 token |
| `antigravity` | `~/.gemini/antigravity` | 需 OAuth 有效且代理通 Google；缓存 `warning` 即需用户授权 |
| `deveco` | 首次接入默认停用（`enabled:false`）；已登录（`caches/deveco.json` ready）后保持启用 | 需要时 `Login-DevEco.cmd` 登录华为 ID 并改 `enabled:true` |

### 7.3 对 Agent 的行为要求

- 先读 `多Agent使用说明.txt` 第二节或 summary 的 `login reused:` / `need login:`，**`login reused` 的 Provider 不要再去让用户扫码/登录**。
- 只有 `need login` 的才引导用户：说明「哪一项 + 为什么复用不到 + 双击哪个 `Login-*.cmd`」，不替用户扫码、不填账号密码。
- 登录后让用户重启 T3（或等热探测）再核对 `caches/<id>.json` 的 `status`；仍失败先查代理/余额/账号状态，不要反复让用户重登。
- 换机器/迁移时同样先复用：把本机已有登录态当默认前提，禁止一上来就要求全量重新登录。

## 8. 配额上限（按请求次数，仅 Agent Team 路由 + 工作流生效）

### 8.1 口径与边界

- **按请求次数**统计（不是 token / 积分）：每次「路由阶段调用」或「工作流阶段启动」记 1 次；`team` 全流程一次 = 4 次（S 规划、M 执行、S 复核、L 汇总各 1 次）。
- **只拦截**：`team` 路由 Provider 的 7 个模型（`team` / `S` / `M` / `L` / `L-restricted` / `phanthy` / `zhipu`）与 `t3-model-tier.mjs workflow ...` 启动的工作流（含 `--model` 手填）。
- **不拦截**：在 T3 模型选择器里直选单个 Provider（teleagent / scnet / zcode …）的对话；这些不记账、不拦截（T3 本身无配额能力，只有 `usageAccess` 展示）。
- 时间窗口按**本机本地时间**：日 = 自然日，周 = 周一起算，月 = 自然月。

### 8.2 配置与账本

| 文件 | 作用 |
|---|---|
| `<T3_HOME>/quota/limits.json` | `default` + `providers.<id>` 各 `{daily, weekly, monthly}`，`0` = 不限。`getLimit` 取 `providers.<id>.<k>`，缺省才回落到 `default.<k>` —— **注意 `providers.<id>` 里的 `0` 会覆盖 `default`**，想用 `default` 统一设限就不要在 `providers` 里留 `0` |
| `<T3_HOME>/quota/ledger.json` | `{version:1, days:{"YYYY-MM-DD":{provider:{count,lastAt,lastModel,lastTier,lastSource}}}}`，保留约 400 天；跨进程锁 `ledger.lock`（`wx` 独占 + 25ms 轮询 ≤4s + 10s 过期强删）+ tmp→rename 原子写 |

### 8.3 命令

```bash
node <T3_DIR>/tools/t3-quota.mjs show [--json]                  # 全部 Provider 今日/本周/本月用量与状态
node <T3_DIR>/tools/t3-quota.mjs check <provider> [--json]      # 单 Provider 校验；超限 exit 1
node <T3_DIR>/tools/t3-quota.mjs set <provider> --daily N [--weekly N] [--monthly N]
node <T3_DIR>/tools/t3-quota.mjs reset [<provider>|all]         # 清空账本（不改 limits）
node <T3_DIR>/tools/t3-quota.mjs record <provider> [--model m] [--tier S|M|L] [--source s]
node <T3_DIR>/tools/t3-quota.mjs path | init
```

### 8.4 超限时的行为

- **档位解析自动降级**：`t3-model-tier.mjs resolve/plan/use/compact/workflow` 与 `team-router-acp.mjs` 解析档位时，链上超限的 Provider 记 `⛔` 并跳到链上下一个；`resolve --json` 的 `skipped` 里带 `teleagent:已达请求上限（今日 2/2）`。
- **一次工作流内占位（pending）**：`tiered-delivery` 四步在启动前统一解析，`planModel`/`reviewModel` 同为 S 档，靠 `flags.__pending` 累计占位，避免同一 Provider 被选中 3 次却只有 2 次额度；启动失败不记账。
- **全链超限**：`resolve` exit 1，报「本机可用 Provider 均已达到请求上限…」；`team` 路由输出 `[S 档路由 中断] …` 并正常结束（`end_turn`），不会拉起子桥。
- **记账时机**：路由侧在 `session/new` + `set_model` 成功后、`session/prompt` 前记账；工作流侧在 `t3 workflow start` 退出码 0 后按解析结果逐条记账（`source: 'workflow:<name>'`）。
- **临时绕过**：`t3-model-tier.mjs ... --ignore-quota`（或 `--no-quota`）；路由侧环境变量 `TEAM_ROUTER_IGNORE_QUOTA=1`。
- **`t3-model-tier.mjs show`** 会多出一段「配额（按请求次数，仅路由+工作流生效）」，列出有上限或有调用的 Provider，未设任何上限时显示「尚未设置任何上限（全部不限）」。

### 8.5 局限

- 直选单 Provider 的对话、子 Agent 在 T3 内自发派生（若有）不经过路由/工作流，不计账不拦截。
- 账本是本机文件，不跨机同步（`DESKTOP-EE71UU7` / `ZhuanZ` 各自独立 `limits.json` / `ledger.json`）。
- 记账发生在调用发起前，若上游随后报错（余额不足/限流/网络）仍计 1 次；如需修正用 `reset` 或手动改 `ledger.json`。

## 多机任务委派（t3-fleet.mjs）

- `local`：主控机本地任务（duodao 一律走这里，只在本机 `t3 thread start`，不联系被控机）。
- `remote <host>` / `fleet --manifest <json>`：通过 peer-link MCP（`t3_thread_launch` → `t3_thread_wait` → `t3_thread_read` → 可选 `archive`）在被控机本地起线程；配置在 `<T3_HOME>/userdata/fleet-targets.json`。
- `status`：本机项目/线程（statev2.sqlite 只读）+ 各被控机 `t3_project_list` / `t3_thread_list`，用于核对是否真的调用了被控机。
- 护栏：`remote`/`fleet` 任务文本含 duodao 或指向主控机 duodao 项目会被拒绝（除非 `--force`）。
