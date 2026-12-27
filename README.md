# t3-agent-team-deploy

把本机已安装的多个 AI Agent 软件接入 **T3 Code** 作为 ACP Provider，一键搭建可并行、可委派、支持 Git Worktree 隔离的多 Agent 团队。

> 本仓库同时是一个 **WorkBuddy Skill**（根目录含 `SKILL.md`）。克隆到 `%USERPROFILE%\.workbuddy-ai\skills\t3-agent-team-deploy` 后，WorkBuddy / 其他 Agent 可通过技能名 `t3-agent-team-deploy` 直接调用。

## 支持接入的 Agent

| Provider ID | 显示名 | 接入方式 | 登录说明 |
|---|---|---|---|
| `zcode` | ZCode (GLM) | 桥接 `zcode.cjs` | 复用 ZCode 桌面版登录 |
| `doubao` | 豆包 Doubao | 原生 `doubao.exe acp serve` | `Login-Doubao.cmd` 用豆包/飞书 App 扫码 |
| `workbuddy` | WorkBuddy (国内版) | `codebuddy.exe --acp` + 隔离启动器 | `Login-WorkBuddy.cmd`（workbuddy.cn） |
| `workbuddyai` | WorkBuddy AI (国际版) | 同上（`ai` 参数） | `Login-WorkBuddyAI.cmd`（workbuddy.ai） |
| `teleagent` | TeleAgent (星辰) | 自写 ACP ↔ Go 内核 HTTP/SSE 桥 | 自动解密桌面版 token，无需重登 |
| `dsh` | DeepSeek Harness (dsh) | 包装原生 `dsh acp` | 复用 `DSH_HOME` 登录；自动切可用默认模型 |
| `raccoon` | 商汤小浣熊 (Raccoon) | 包装官方 `box-agent-acp.exe` | 复用 `.box-agent` 登录态 |
| `deveco` | DevEco Code (鸿蒙) | 原生 `deveco.exe acp` | `Login-DevEco.cmd` 登录华为 ID（默认停用） |
| `antigravity` | Antigravity (Google) | 官方 `agy.exe acp --process-per-session`（自动下载+SHA256校验） | `Login-Antigravity.cmd`（需外网代理能通 Google OAuth） |
| `phanthy` | PhanthyWork (Phanthy) | **桌面 UI 桥** `phanthy-ui-acp.py`（Python + uiautomation：选工作区 → 输入框 → 运行 → 读回复）；无 Python 时回退 `phanthy-codeo.exe acp` | 复用桌面账号并保持桌面端运行；**免费档 CLI 会 402**；属于受限客户端，只做纯前端任务委派 |
| `scnet` | SCnet (超算互联网) | 自写 ACP ↔ 客户端本地命名管道桥（31 模型下拉） | 复用「计算服务」客户端登录态；**推理需账户余额**（0 余额会提示 402 充值） |
| `grok` | Grok (xAI Build) | 原生 `grok agent stdio`（acpRegistry local） | `Login-Grok.cmd`；**推理需代理能通 auth.x.ai 且 OAuth 未过期** |

## 在别的电脑上一键部署

前置条件：Windows 10/11 x64、Node.js >= 20、已安装对应 Agent 桌面端/CLI（缺失的会被跳过；T3 Code 缺失时脚本会尝试自动下载安装）。

### 方式 1：克隆为 Skill 后运行（推荐）

```bat
git clone https://github.com/cuddlesgiggles/t3-agent-team-deploy.git "%USERPROFILE%\.workbuddy-ai\skills\t3-agent-team-deploy"
node "%USERPROFILE%\.workbuddy-ai\skills\t3-agent-team-deploy\scripts\deploy.mjs" --t3-dir "E:\T3Code" --install-missing --launch --verify
```

### 方式 2：直接下载 zip 解压后运行

从 GitHub Releases 下载 `t3-agent-team-deploy.zip` 解压到任意目录，然后执行：

```bat
node "<解压目录>\scripts\deploy.mjs" --t3-dir "E:\T3Code" --install-missing --launch --verify
```

### 常用参数

| 参数 | 作用 |
|---|---|
| `--t3-dir <dir>` | 部署目录，默认 `E:\T3Code` |
| `--only zcode,doubao,...` / `--skip id` | 只部署/跳过指定 Provider |
| `--install-missing` | 自动 `npm i -g` 补装 dsh / 豆包 CLI；自动下载 CodeBuddy 二进制与 Antigravity `agy.exe` |
| `--no-download-agy` | 禁止自动下载 Antigravity `agy.exe`（约 317MB） |
| `--dry-run` | 只预演检测与计划，不写文件 |
| `--no-download-t3` | 禁止自动下载 T3 Code |
| `--launch` | 部署后以干净环境启动 T3 桌面端 |
| `--no-verify` / `--smoke-test` | 跳过状态校验 / 追加真实 T3 线程冒烟测试（自动清理） |
| `--no-set-env` | 不设置用户环境变量 `T3CODE_HOME` |
| `--json` | 输出机器可读摘要 |

## 除接入外的三件配套能力

1. **模型分级 durable workflows**：部署时写入 `home/workflows/tiered-delivery.ts`（S 规划 → M 执行 → S 复核 → L 汇总）与 `quick-task.ts`（L 档单步），并生成 `tools/t3-model-tier.mjs`（`show / use / compact / workflow`）。建议在 `settings.json` 配 `defaultModelSelection`（M 档）、`fallbackModelSelection`、`textGenerationModelSelection`（L 档）、`backgroundCompactionEnabled`、`idleCompaction: "onReturn"`、`workflowsEnabled: true`。
2. **多机协作（t3 environment link）**：`t3 environment list --json` 查看已绑定远端环境；**每次任务搭建前必须先问用户「这个任务由哪台电脑作为主控机」**（本机 / 远端环境），远端不可达先启动远端 T3，再按主控机建线程/工作流；远端成果走 Git 分支 push 回本机合并。
3. **风控与纯前端任务委派边界**：官方直连通道（zcode/teleagent/dsh/antigravity/scnet/deveco）可常规委派；严格受限客户端（PhanthyWork 桌面 UI 桥，以及 doubao/workbuddy/workbuddyai/raccoon/grok 等 C 端账号）只做纯前端任务委派——仅经界面输入框 + 工作区识别派任务、读回复；不并发、不多开、不批量、不高频、单账号、人工在场。

详见 `SKILL.md` 与 `references/collaboration.md`。

## 部署后

1. 需要登录的 Agent：双击 `T3_DIR` 下对应 `Login-*.cmd` 完成登录（不要在沙箱 AI 终端里直接拉起）。
2. 双击 `Start-T3-Clean.cmd` 启动 T3（**必须用干净环境启动**，避免沙箱 `CODEBUDDY_*` / `HTTP_PROXY` / `NODE_OPTIONS` 污染）。
3. 等 T3 自动探测完成，查看 `T3_DIR/home/caches/<provider>.json` 中 `status: "ready"` 与模型列表。
4. 命令行并行示例（在 cmd / 终端中执行）：

```bat
set T3CODE_HOME=E:\T3Code\home
t3 project add "D:\your-repo"
t3 thread start "D:\your-repo" "任务说明" --provider teleagent --model chat-pro --worktree main --branch task-ta --wait
t3 thread start "D:\your-repo" "任务说明" --provider dsh --model '["deepseek-account","deepseek-flash"]' --worktree main --branch task-dsh --wait
t3 thread start "D:\your-repo" "任务说明" --provider raccoon --model sn-sensenova-6-9-flash --worktree main --branch task-rcc --wait
```

## 目录说明

- `SKILL.md`：Agent 技能入口（触发条件、部署流程、主控机询问、任务搭建、风控边界、Provider 矩阵）。
- `scripts/deploy.mjs`：一键检测 + 安装 + 渲染 + 写入 `settings.json` + 校验 + 冒烟测试。
- `scripts/extract-teleagent-key.py`：Windows DPAPI 提取 TeleAgent OSCrypt 密钥。
- `scripts/templates/`：桥接器/启动器/登录脚本/工作流/模型分级助手模板（`{{T3_DIR}}` 等占位符由 deploy 渲染），含 `phanthy-ui-acp.py`、`tiered-delivery.ts`、`quick-task.ts`、`t3-model-tier.mjs`。
- `assets/`：WorkBuddy 双版本产品端点快照。
- `references/`：`architecture.md`（架构）、`collaboration.md`（多机协作/主控机/任务搭建/技能机制/纯前端委派）、`provider-protocols.md`（各 Provider 协议细节）、`troubleshooting.md`（故障排查表）。

## 说明与注意

- 仓库不包含任何账号令牌/密钥；所有登录态均在目标机器本地复用或由用户扫码/登录生成。
- 若 Provider 返回 403 / `user disabled` / `suspended`（如小浣熊 `COMMON_USER_DISABLED`、DevEco 华为号封停、DeepSeek 环境变量 Key 失效），属于对应账号被平台限制，请在对应桌面版换号重登或申诉。
- Antigravity / Grok 在国内网络下必须有可用外网代理才能登录和推理（启动器支持 `AGY_PROXY_URL` / `GROK_PROXY_URL` 环境变量，或系统代理；切勿把过期端口写死）。
- Phanthy 免费套餐官方禁止 CLI 调用（`missing_or_expired_plan`），升级付费套餐即可在 T3 中直接使用。
- SCnet 连接与桥接不要求外网代理（走本机命名管道），但模型推理按 SCnet 钱包余额计费，余额为 0 时模型接口返回 402，需先在 SCnet 充值/领额度。
- 测试项目/线程请用 `t3 project remove <id> --force` 清理，避免污染用户自己的项目。
