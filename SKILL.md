---
name: t3-agent-team-deploy
description: Deploy, migrate or repair a T3 Code multi-agent team on Windows by wiring locally installed AI agents — ZCode (GLM), 豆包 Doubao, WorkBuddy (国内版), WorkBuddy AI (国际版), TeleAgent (星辰), DeepSeek Harness (dsh), 商汤小浣熊 (Raccoon), Antigravity (Google), PhanthyWork (Phanthy), SCnet (超算互联网), Grok (xAI Build) and DevEco Code — into T3 Code as ACP providers, with bridges/launchers, isolated profiles, login scripts, usage docs and readiness verification. Use when asked to set up a T3 Code agent team, 一键部署 T3 多 Agent、把某个 Agent 接入 T3、修复/验证 T3 provider、或复刻/迁移本机 T3 多 Agent 协作环境.
agent_created: true
---

# T3 Code Agent Team One-Click Deploy

把本机已安装的多个 AI Agent 软件接入 T3 Code 作为 ACP Provider，形成可并行、可委派、支持 Git Worktree 隔离的多 Agent 团队。

## 产出结构（部署到 `T3_DIR`，默认 `E:\T3Code`）

```
T3_DIR/
├── app/                         T3 Code 桌面端（如已安装）
├── runtime/node.exe             统一 Node 运行时（>=20，各桥接/启动器使用）
├── bin/t3.cmd                   T3 CLI
├── home/                        T3CODE_HOME（settings.json、caches、worktrees、会话数据）
├── bridges/
│   ├── zcode-acp.mjs            ZCode <-> ACP 桥
│   ├── teleagent-acp.mjs        TeleAgent 内核 <-> ACP 桥（HTTP + SSE + HMAC 签名）
│   ├── scnet-acp.mjs            SCnet「计算服务」命名管道 <-> ACP 桥（流式+模型下拉+自动清场）
│   └── codebuddy-edition-login.mjs  WorkBuddy 双版本登录助手
├── providers/
│   ├── codebuddy/codebuddy.exe  WorkBuddy 原生 ACP 二进制
│   ├── codebuddy-edition-launcher.mjs
│   ├── dsh-acp-launcher.mjs     DeepSeek Harness 启动包装器
│   ├── raccoon-acp-launcher.mjs 商汤小浣熊启动包装器
│   ├── phanthy-acp-launcher.mjs PhanthyWork (`phanthy-codeo.exe acp`) 包装器
│   ├── grok-acp-launcher.mjs    Grok Build (`grok agent stdio`) 包装器
│   ├── antigravity-acp-launcher.mjs Antigravity (`agy.exe acp`) 包装器
│   ├── antigravity/agy.exe      Antigravity 官方 ACP 二进制（按需自动下载，不随仓库分发）
│   ├── teleagent/bin/TeleAgent.exe  TeleAgent Go 内核（从桌面版解包）
│   └── profiles/                各 Provider 隔离配置/登录态/产品快照
├── tools/launch-t3-clean.mjs    脱离沙箱环境变量的干净启动器
├── Login-*.cmd                  各 Agent 登录脚本（用户双击）
├── Start-T3-Clean.cmd           干净启动 T3
└── 多Agent使用说明.txt
```

## 快速开始（一键部署）

前置条件：Windows 10/11 x64、Node.js >= 20（运行部署脚本用）、已安装对应 Agent 桌面端/CLI（未安装的会被检测并跳过；T3 Code 缺失时脚本会尝试自动下载安装）。

```bash
node "<skill-dir>/scripts/deploy.mjs" --t3-dir "E:\T3Code" --install-missing --launch --verify
```

常用参数：

| 参数 | 作用 |
|---|---|
| `--t3-dir <dir>` | 部署目录，默认 `E:\T3Code` |
| `--only id1,id2` / `--skip id` | 只部署/跳过指定 Provider（`zcode,doubao,workbuddy,workbuddyai,teleagent,dsh,raccoon,deveco,antigravity,phanthy,scnet,grok`） |
| `--install-missing` | 自动 `npm i -g` 补装缺失的 dsh / 豆包 CLI；自动下载 CodeBuddy / Antigravity `agy.exe` |
| `--no-download-agy` | 禁止自动下载 Antigravity `agy.exe`（约 317MB） |
| `--no-download-t3` | 禁止自动下载 T3 Code |
| `--dry-run` | 只打印计划，不写文件 |
| `--launch` | 部署后以干净环境启动 T3 桌面端 |
| `--no-verify` / `--smoke-test` | 跳过状态校验 / 追加真实 T3 线程冒烟测试（自动清理测试项目） |
| `--no-set-env` | 不设置用户环境变量 `T3CODE_HOME` |
| `--json` | 输出机器可读摘要 |

部署脚本执行流程：检测/安装 T3 Code → 准备 `runtime/node.exe` → 检测各 Agent 安装路径 → 解包 TeleAgent 内核并提取 OSCrypt 密钥 → 渲染桥接器/启动器/登录脚本/产品快照 → 合并写入 `home/userdata/settings.json` 的 `providerInstances` → 生成 `多Agent使用说明.txt` → 设置 `T3CODE_HOME` → 启动并校验各 Provider 状态缓存。

## Provider 接入矩阵

| Provider ID | 显示名 | 接入方式 | 登录/账号 | 备注 |
|---|---|---|---|---|
| `zcode` | ZCode (GLM) | `bridges/zcode-acp.mjs` 调用 `ZCode/resources/glm/zcode.cjs` | 复用 ZCode 桌面版登录 | 默认模型 `zcode-default`，支持 edit/plan/yolo 模式 |
| `doubao` | 豆包 Doubao | 直接运行 `doubao.exe acp serve` | `Login-Doubao.cmd` 扫码（豆包 App / 飞书 App，不能用微信） | 原生 ACP；`initialize` 需非空 `clientInfo.name` |
| `workbuddy` | WorkBuddy (国内版) | `codebuddy.exe --acp` + `codebuddy-edition-launcher.mjs cn` | `Login-WorkBuddy.cmd`（workbuddy.cn） | 注入隔离 `USERPROFILE` 与国内站产品快照，authMethodId `internal` |
| `workbuddyai` | WorkBuddy AI (国际版) | 同上，参数 `ai` | `Login-WorkBuddyAI.cmd`（workbuddy.ai） | 隔离目录；模型建议显式选 `deepseek-v4.1-flash` |
| `teleagent` | TeleAgent (星辰) | `bridges/teleagent-acp.mjs` ↔ Go 内核 HTTP/SSE | 自动解密桌面版本地 token，无需重登 | 数据隔离在 `providers/profiles/teleagent`；默认 `chat-pro`，可选 8 个模型 |
| `dsh` | DeepSeek Harness (dsh) | `dsh-acp-launcher.mjs` 包装原生 `dsh acp` | 复用 `DSH_HOME` 登录与配置 | 默认自动切 `deepseek-account/deepseek-flash`；T3 下拉含 reasoning effort 与 Magpie 80+ 模型 |
| `raccoon` | 商汤小浣熊 (Raccoon) | `raccoon-acp-launcher.mjs` 包装官方 `box-agent-acp.exe` | 复用 `.box-agent/config/auth.json` | 通过 `_meta.llm_binding` 注入 hosted profile；暴露托管模型下拉并按回合切模型 |
| `deveco` | DevEco Code (鸿蒙) | 直接运行 `deveco.exe acp` | `Login-DevEco.cmd` 登录华为 ID | 部署时默认 `enabled:false`，需要时改 `true` |
| `antigravity` | Antigravity (Google) | 官方 `agy.exe acp --process-per-session`（包装器） | `Login-Antigravity.cmd` 或 T3 中「Continue with Google」 | 未登录时 T3 显示 `warning` / `unauthenticated`（模型仍列出）；**必须外网代理能通 Google OAuth** |
| `phanthy` | PhanthyWork (Phanthy) | 原生 `phanthy-codeo.exe acp`（包装器） | 复用桌面版账号；免费档不支持 CLI | 暴露 21 个模型下拉；**免费账号发消息返回 402 `missing_or_expired_plan`，需付费套餐**。不走桌面 sidecar 伪造签名 |
| `scnet` | SCnet (超算互联网) | 自写 `bridges/scnet-acp.mjs` 直连客户端本地命名管道 RPC | 复用「计算服务」客户端登录态（未运行自动拉起） | 31 个模型下拉（`SCNet-Max` 默认）、自动批准操作、退出清理 SCnet 会话；**推理需账户余额**（0 余额返回 402 `model.quota_exceeded`，桥接器自动输出中文充值提示） |
| `grok` | Grok (xAI Build) | `grok agent stdio`（包装器设 `GROK_HOME` 与干净环境） | `Login-Grok.cmd` 登录 xAI 账号 | 不要用 T3 内置 legacy `grok` 驱动（二进制硬编码禁用）；`grok-4.6`/`grok-4.5` + effort 下拉；**推理需代理能通 `auth.x.ai` 且 OAuth 未过期** |

## 部署后必须做的事

1. **引导用户完成需要登录的 Provider**：双击 `T3_DIR` 下的 `Login-*.cmd`（由资源管理器/用户本人执行，不要在沙箱终端里直接拉起）。ZCode / TeleAgent / dsh / 小浣熊 通常复用现有登录态，无需重登。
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

- **干净环境启动 T3**：T3 及所有 Agent 子进程必须由 `Start-T3-Clean.cmd` / `launch-t3-clean.mjs` / 资源管理器启动，不能从带沙箱的 AI 终端直接裸跑，否则会继承 `CODEBUDDY_*`、`HTTP_PROXY`、`NODE_OPTIONS`、`BASH_ENV` 等导致 `Authentication required`、`setProxy instanceof URL` 或探针失败。
- **隔离登录态**：WorkBuddy 双版本必须注入隔离 `USERPROFILE`（`FileAuthenticationStorage` 认 `os.homedir()` 而非 `CODEBUDDY_CONFIG_DIR`）；TeleAgent 内核数据用独立 `XDG_DATA_HOME`；dsh 不改全局 `settings.yaml` 默认模型，只在包装器内自动切模型。
- **账号被平台禁用/封停不是本地问题**：若 Provider 返回 403 / suspended / user disabled（如小浣熊 `COMMON_USER_DISABLED`、DevEco 华为号 suspended、DeepSeek 环境变量 Key 失效），先用真/假 token 对比确认是账号级限制，再让用户在对应桌面版换号重登或申诉，不要反复改本地配置。
- **每次测试后清场**：删除临时项目/线程（官方 `t3 project remove --force`）、临时脚本、临时工作目录和自启的子进程树（`taskkill /F /T /PID`）；不要动用户自己的桌面端进程与项目。

## 手动接入与故障排查

- 架构原理、T3 热加载/探测机制、并行 Worktree/委派用法：读 `references/architecture.md`。
- 各 Provider 逆向/协议细节（TeleAgent 加密与 HMAC、dsh configOptions、Raccoon llm_binding、WorkBuddy 认证存储等）：读 `references/provider-protocols.md`。
- 症状 → 原因 → 修复速查表：读 `references/troubleshooting.md`。
- 需要单独重渲染某个脚本或查看模板占位符：查看 `scripts/templates/`（`{{T3_DIR}}`、`{{HOME}}`、`{{USER}}`、`{{ZCODE_DIR}}`、`{{RACCOON_DIR}}`、`{{BOX_HOME}}`、`{{OFFICE_RACCOON_DIR}}`、`{{DSH_BIN}}`、`{{DSH_HOME}}`、`{{TELEAGENT_DATA_DIR}}`、`{{TELEAGENT_CONFIG_DIR}}`、`{{TELEAGENT_CACHE_DIR}}`、`{{T3_APP_EXE}}` 等）。

## 脚本清单

- `scripts/deploy.mjs`：一键检测 + 安装 + 配置 + 校验 + 冒烟测试主程序。
- `scripts/extract-teleagent-key.py`：从 TeleAgent `Local State` 通过 Windows DPAPI 提取 OSCrypt AES 密钥（写 `.oscrypt-key`，不打印密钥/令牌明文）。
- `scripts/templates/`：桥接器与启动器模板（`zcode-acp.mjs`、`teleagent-acp.mjs`、`scnet-acp.mjs`、`codebuddy-edition-launcher.mjs`、`codebuddy-edition-login.mjs`、`dsh-acp-launcher.mjs`、`raccoon-acp-launcher.mjs`、`antigravity-acp-launcher.mjs`、`phanthy-acp-launcher.mjs`、`grok-acp-launcher.mjs`、`launch-t3-clean.mjs`、`Login-*.cmd.tpl`、`Start-T3-Clean.cmd.tpl`）。新增占位符：`{{ANTIGRAVITY_AGY_EXE}}`、`{{PHANTHY_EXE}}`、`{{GROK_EXE}}`、`{{GROK_HOME}}`、`{{SCNET_APP_EXE}}`、`{{APPDATA_FWD}}` 及对应 `_WIN` 版本。
- `assets/workbuddy-cn-product.json`、`assets/workbuddy-ai-product.json`：WorkBuddy 双版本产品端点快照，用于锁定站点与模型。
