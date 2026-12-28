#!/usr/bin/env node
// Agent Team Router <-> ACP v1 stdio bridge for T3 Code
// 作用：让 T3 的「模型选择器」里直接出现一个 Agent Team 路由 Provider（id: team）。
//   - team        : 多 Agent 全流程（S 规划 -> M 执行 -> S 复核 -> L 汇总），四步依次调用降级链解析出的本机可用模型
//   - S/M/L       : 单档路由，按降级链解析后直接代理到对应 Provider 的 ACP 桥接器
//   - L-restricted: L 档但允许受限兜底（降级链末尾 zhipu/GLM-5.3-Flash、phanthy/Phai-A1 可被选中）
//   - phanthy     : 显式指定 phanthy（R 类桌面 UI 桥，仅纯前端任务：单账号/不并发/人工在场）
//   - zhipu       : 显式指定智谱清言（R 类桌面 UI 桥，CDP 驱动官方桌面端，仅纯前端任务）
// 显式开关：环境变量 TEAM_ROUTER_ALLOW_RESTRICTED=1 时，team 全流程各阶段解析也允许 R 类兜底（默认关闭）。
// 配额守卫：每次调用前用 tools/t3-quota.mjs 检查该 Provider 的请求次数上限，调用前记账；超限则报错/由链自动降级；
//           TEAM_ROUTER_IGNORE_QUOTA=1 可临时绕过。解析阶段由 t3-model-tier.mjs resolve 自动跳过超限 Provider。
// 依赖：<T3_HOME>/userdata/settings.json 里的 providerInstances、<T3_DIR>/tools/t3-model-tier.mjs resolve、<T3_DIR>/tools/t3-quota.mjs。
// 只写 JSON-RPC 到 stdout；诊断信息一律写 stderr。
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const T3_HOME = process.env.T3CODE_HOME || '{{T3_HOME_FWD}}';
const T3_DIR = '{{T3_DIR}}';
const NODE_EXE = process.env.TEAM_ROUTER_NODE || '{{NODE_EXE_FWD}}';
const SETTINGS_PATH = path.join(T3_HOME, 'userdata', 'settings.json');
const TIER_HELPER = path.join(T3_DIR, 'tools', 't3-model-tier.mjs');
const QUOTA_HELPER = path.join(T3_DIR, 'tools', 't3-quota.mjs');
let quotaMod = null;
try { quotaMod = await import(pathToFileURL(QUOTA_HELPER).href); } catch { quotaMod = null; }
const IGNORE_QUOTA_ENV = process.env.TEAM_ROUTER_IGNORE_QUOTA === '1';
const STAGE_TIMEOUT_MS = Number(process.env.TEAM_ROUTER_STAGE_TIMEOUT_MS || 20 * 60 * 1000);
const INIT_TIMEOUT_MS = Number(process.env.TEAM_ROUTER_INIT_TIMEOUT_MS || 45000);
const ALLOW_RESTRICTED_ENV = process.env.TEAM_ROUTER_ALLOW_RESTRICTED === '1';
const PHANTHY_MODEL = 'Phai-A1';
const ZHIPU_MODEL = 'GLM-5.3-Flash';

const MODELS = [
  { modelId: 'team', name: 'Agent Team 全流程 (S→M→S→L)', description: 'S 规划 → M 执行 → S 复核 → L 汇总，自动按降级链选模型' },
  { modelId: 'S', name: 'Agent Team · S 档 (规划/复核)', description: '按降级链解析到本机可用的最强模型' },
  { modelId: 'M', name: 'Agent Team · M 档 (执行/编码)', description: '按降级链解析到本机可用的中等模型' },
  { modelId: 'L', name: 'Agent Team · L 档 (低耗/压缩)', description: '按降级链解析到本机可用的低耗模型' },
  { modelId: 'L-restricted', name: 'Agent Team · L 档 + 受限兜底', description: 'L 档降级链末尾允许 zhipu / phanthy（R 类，仅纯前端，单账号不并发）' },
  { modelId: 'phanthy', name: 'Agent Team · phanthy (R 类纯前端)', description: '显式走 PhanthyWork 桌面 UI 桥 (Phai-A1)：只做纯前端任务，人工在场，不并发' },
  { modelId: 'zhipu', name: 'Agent Team · 智谱清言 (R 类纯前端)', description: '显式走智谱清言桌面 UI 桥 (GLM-5.3-Flash，CDP 驱动官方桌面端)：只做纯前端任务，人工在场，不并发' },
];
const MODEL_IDS = new Set(MODELS.map((m) => m.modelId));
const MODEL_BY_LOWER = new Map(MODELS.map((m) => [m.modelId.toLowerCase(), m.modelId]));

function logErr(...args) {
  try { process.stderr.write('[team-router-acp] ' + args.map(String).join(' ') + '\n'); } catch {}
}

function writeMsg(obj) {
  try { process.stdout.write(JSON.stringify(obj) + '\n'); } catch {}
}
function reply(id, result) {
  writeMsg({ jsonrpc: '2.0', id, result });
}
function replyError(id, code, message) {
  writeMsg({ jsonrpc: '2.0', id, error: { code, message } });
}
function notifySessionUpdate(sessionId, update) {
  writeMsg({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update } });
}
function sendTextChunk(sessionId, text) {
  if (!text) return;
  notifySessionUpdate(sessionId, {
    sessionUpdate: 'agent_message_chunk',
    content: { type: 'text', text },
  });
}

function extractPromptText(prompt) {
  if (!Array.isArray(prompt)) return String(prompt ?? '');
  const parts = [];
  for (const block of prompt) {
    if (block?.type === 'text' && typeof block.text === 'string') parts.push(block.text);
    else if (block?.type === 'resource' && block.resource?.text) parts.push(block.resource.text);
  }
  return parts.join('\n\n').trim();
}

function readSettings() {
  try { return JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8')); } catch { return {}; }
}

// 通过 t3-model-tier.mjs resolve 解析某档位在本机的可用 Provider/模型（单一事实来源）
// allowRestricted=true 时给 resolve 加 --allow-restricted，允许 R 类 phanthy 作为兜底
function resolveTier(tier, allowRestricted = false) {
  const args = [TIER_HELPER, 'resolve', tier, '--json'];
  if (allowRestricted) args.push('--allow-restricted');
  const res = spawnSync(NODE_EXE, args, {
    encoding: 'utf8',
    timeout: 30000,
    env: { ...process.env, T3CODE_HOME: T3_HOME, T3_HOME },
    windowsHide: true,
  });
  const out = (res.stdout || '').trim();
  if (res.status !== 0 || !out) {
    throw new Error((res.stderr || out || `resolve ${tier} 失败`).trim());
  }
  const line = out.split(/\r?\n/).filter(Boolean).pop();
  const j = JSON.parse(line);
  if (!j.instanceId || !j.model) throw new Error(`resolve ${tier} 返回无效: ${line}`);
  return j;
}

// 解析某档位全部可用候选（按降级链顺序），供同档失败时换下一个候选继续本阶段
function listTierCandidates(tier, allowRestricted = false) {
  const args = [TIER_HELPER, 'resolve', tier, '--json', '--all'];
  if (allowRestricted) args.push('--allow-restricted');
  const res = spawnSync(NODE_EXE, args, {
    encoding: 'utf8',
    timeout: 30000,
    env: { ...process.env, T3CODE_HOME: T3_HOME, T3_HOME },
    windowsHide: true,
  });
  const out = (res.stdout || '').trim();
  if (res.status === 0 && out) {
    try {
      const line = out.split(/\r?\n/).filter(Boolean).pop();
      const j = JSON.parse(line);
      const list = Array.isArray(j) ? j : (Array.isArray(j?.candidates) ? j.candidates : []);
      if (list.length) return list;
    } catch {}
  }
  // 兼容旧版 t3-model-tier（不支持 --all）：退化为单一解析
  return [resolveTier(tier, allowRestricted)];
}

// 启动某个已接入 Provider 的 ACP 桥接器（按其 settings.json 的 commandPath/commandArgs）
function spawnProvider(instanceId) {
  const settings = readSettings();
  const inst = (settings.providerInstances || {})[instanceId];
  if (!inst) throw new Error(`Provider ${instanceId} 未接入`);
  if (inst.enabled === false) throw new Error(`Provider ${instanceId} 已停用`);
  const cfg = inst.config || {};
  const commandPath = cfg.commandPath;
  const commandArgs = Array.isArray(cfg.commandArgs) ? cfg.commandArgs : [];
  if (!commandPath) throw new Error(`Provider ${instanceId} 缺少 commandPath`);
  const child = spawn(commandPath, commandArgs, {
    cwd: process.cwd(),
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    env: { ...process.env, T3CODE_HOME: T3_HOME, T3_HOME },
  });
  return child;
}

// 最小 ACP 客户端：与某个 Provider 桥接器对话（JSON-RPC over stdio）
function createAcpClient(child, onChunk) {
  let buf = '';
  let nextId = 1;
  const pending = new Map();
  let stderrTail = '';

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    buf += d;
    let idx;
    while ((idx = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (msg.id !== undefined && (msg.result !== undefined || msg.error !== undefined)) {
        const p = pending.get(msg.id);
        if (!p) continue;
        pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else p.resolve(msg.result);
      } else if (msg.method === 'session/update') {
        const u = msg.params?.update;
        if (u?.sessionUpdate === 'agent_message_chunk' && u.content?.type === 'text' && u.content.text) {
          onChunk(u.content.text);
        }
      }
    }
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (d) => { stderrTail = (stderrTail + d).slice(-4000); });
  child.on('error', (err) => {
    for (const p of pending.values()) p.reject(err);
    pending.clear();
  });
  child.on('exit', (code, signal) => {
    for (const p of pending.values()) p.reject(new Error(`Provider 进程退出 code=${code} signal=${signal || ''} ${stderrTail.trim().slice(-300)}`));
    pending.clear();
  });

  function request(method, params) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      try {
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      } catch (e) {
        pending.delete(id);
        reject(e);
      }
    });
  }
  return { request, stderr: () => stderrTail };
}

// 展示用：deveco 的 modelId 自带 deveco/ 前缀，避免出现 deveco/deveco/...
const dispModel = (id, m) => (String(m).startsWith(id + "/") ? m : id + "/" + m);

function withTimeout(promise, ms, label) {
  let timer;
  const t = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} 超时（${Math.round(ms / 1000)}s）`)), ms);
  });
  return Promise.race([promise, t]).finally(() => clearTimeout(timer));
}

function killChild(child) {
  if (!child || child.exitCode !== null) return;
  try { child.kill(); } catch {}
  try {
    if (process.platform === 'win32' && child.pid) {
      spawn('taskkill', ['/F', '/T', '/PID', String(child.pid)], { stdio: 'ignore', windowsHide: true });
    }
  } catch {}
}

// 在某个档位对应的 Provider 上跑一轮对话，流式回调文本
// explicitResolved 可跳过降级链解析（例如显式指定 phanthy）
async function runOnTier({ tier, text, cwd, onChunk, session, allowRestricted = false, explicitResolved = null }) {
  const resolved = explicitResolved || resolveTier(tier, allowRestricted);
  const { instanceId, model } = resolved;
  if (quotaMod && !IGNORE_QUOTA_ENV) {
    try {
      const q = quotaMod.checkQuota(instanceId);
      if (!q.allowed) {
        throw new Error(`${instanceId} ${q.reason}；查看 t3-quota.mjs show，或调高 <T3_HOME>/quota/limits.json`);
      }
    } catch (e) {
      if (String(e.message).includes('已达请求上限')) throw e;
      logErr('quota check skipped:', e.message);
    }
  }
  logErr(`tier ${tier} -> ${dispModel(instanceId, model)}${resolved.risk === 'R' ? ' (R restricted)' : ''}`);
  const child = spawnProvider(instanceId);
  session.child = child;
  const client = createAcpClient(child, onChunk);
  try {
    await withTimeout(
      client.request('initialize', {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: 'T3 Agent Team Router', version: '1.0.0' },
      }),
      INIT_TIMEOUT_MS,
      `${instanceId} initialize`
    );
    const s = await withTimeout(
      client.request('session/new', { cwd, mcpServers: [] }),
      INIT_TIMEOUT_MS,
      `${instanceId} session/new`
    );
    const sid = s?.sessionId;
    if (!sid) throw new Error(`${instanceId} session/new 未返回 sessionId`);
    if (model) {
      try { await withTimeout(client.request('session/set_model', { sessionId: sid, modelId: model }), 15000, 'set_model'); } catch {}
    }
    if (session.aborted) return { cancelled: true, instanceId, model };
    if (quotaMod && !IGNORE_QUOTA_ENV) {
      try { quotaMod.recordRequest(instanceId, { model, tier, source: 'team-router' }); }
      catch (e) { logErr('quota record failed:', e.message); }
    }
    const res = await withTimeout(
      client.request('session/prompt', { sessionId: sid, prompt: [{ type: 'text', text }] }),
      STAGE_TIMEOUT_MS,
      `${dispModel(instanceId, model)} 执行`
    );
    return { cancelled: session.aborted || res?.stopReason === 'cancelled', instanceId, model, stopReason: res?.stopReason };
  } finally {
    if (session.child === child) session.child = null;
    killChild(child);
  }
}

const PLAN_BRIEF = (task) => [
  '你是本次任务的架构规划专家。请只做规划与设计，不要直接修改代码。',
  '',
  '## 用户需求',
  task,
  '',
  '## 输出要求（中文，Markdown）',
  '1. 目标与范围（含明确的非目标）',
  '2. 现状核查：需要先读哪些文件/目录，关键结论',
  '3. 分步实施计划：每步改什么文件、为什么、预期结果',
  '4. 风险与回滚方案',
  '5. 验收标准（可验证的检查项/命令）',
  '',
  '计划要具体到文件与函数级别，便于中等强度模型直接照做。',
].join('\n');

const EXEC_BRIEF = (task, plan) => [
  '你是执行工程师。请严格按照下面的规划完成实现，不要擅自扩大范围。',
  '',
  '## 原始需求',
  task,
  '',
  '## 规划（来自规划专家）',
  plan,
  '',
  '## 执行要求',
  '- 按规划逐步修改代码/文件，完成后自测（构建、类型检查或相关测试）。',
  '- 若规划与现实冲突，做最小必要调整并在汇报中说明原因。',
  '- 最后输出：改动文件清单、关键改动说明、验证结果、遗留问题。',
].join('\n');

const REVIEW_BRIEF = (task, plan, exec) => [
  '你是严格的代码审查与验收专家。请复核执行结果是否真正满足需求与规划，不要重写全部实现。',
  '',
  '## 原始需求',
  task,
  '',
  '## 规划',
  plan,
  '',
  '## 执行汇报',
  exec,
  '',
  '## 复核要求',
  '1. 逐条对照规划与验收标准给出通过/不通过结论。',
  '2. 指出真实缺陷、遗漏或风险（附文件与行号）；没有就明确说没有。',
  '3. 如发现必须修复的问题，直接做最小修复并重新验证；否则不要改动。',
  '4. 输出：结论（通过/需修复）、问题清单、已做的修复、验证结果。',
].join('\n');

const SUMMARY_BRIEF = (task, plan, exec, review) => [
  '请用简洁中文输出本次交付的最终摘要，面向用户，不超过 12 行。',
  '',
  '## 需求',
  task,
  '',
  '## 规划要点',
  plan,
  '',
  '## 执行汇报',
  exec,
  '',
  '## 复核结论',
  review,
  '',
  '输出格式：完成内容 / 改动文件 / 验证结果 / 遗留问题（没有就写无）。',
].join('\n');

const sessions = new Map();

// 单档/显式通道失败（含配额超限）时，把原因以文本形式回给当前线程，而不是让 JSON-RPC 直接报错
function failStage(session, label, e) {
  if (session.aborted || String(e?.message) === 'cancelled') {
    sendTextChunk(session.id, '\n\n[已取消]\n');
    return 'cancelled';
  }
  sendTextChunk(session.id, `\n\n[${label} 中断] ${e?.message || String(e)}\n`);
  return 'end_turn';
}

// 识别「桥接器把错误当正常文本返回」的软失败（如 scnet 402 余额不足、TeleAgent 超时、ZCode 执行失败等），
// 否则 team 流程会把错误文本当成规划结果继续进入 M 执行
function detectSoftError(text) {
  const t = String(text || '').trim();
  if (!t) return '模型返回空内容';
  if (/^\[[^\]\n]{0,60}(失败|错误|超时|异常|中断|不可用|未登录|未授权)[^\]\n]*\]/m.test(t)) return '桥接器返回错误文本：' + (t.match(/^\[[^\]\n]{0,60}\]/m) || [''])[0];
  if (t.length < 1200 && /SCNet 账户余额不足|Insufficient Balance|模型调用失败|请求超时|Authentication required|您的积分已耗尽|quota_exceeded|rate_limit_error|模型接口原始返回/i.test(t)) {
    return '桥接器返回错误文本：' + t.split(/\r?\n/).find((l) => l.trim()).slice(0, 120);
  }
  return null;
}

// 在某一档位上按候选链依次尝试：某个候选断联/报错/返回空内容时，换同档下一个候选继续本阶段；全部失败才抛出
async function runTierWithFallback({ label, tier, text, cwd, session, allowRestricted = false, headerPrefix = '\n\n' }) {
  if (session.aborted) throw new Error('cancelled');
  let candidates;
  try {
    candidates = listTierCandidates(tier, allowRestricted);
  } catch (e) {
    sendTextChunk(session.id, `${headerPrefix}── ${label} ──\n[无法解析 ${tier} 档：${e.message}]\n`);
    throw e;
  }
  if (!candidates.length) {
    const err = new Error(`没有可用的 ${tier} 档候选`);
    sendTextChunk(session.id, `${headerPrefix}── ${label} ──\n[${err.message}]\n`);
    throw err;
  }
  const failures = [];
  for (let i = 0; i < candidates.length; i++) {
    if (session.aborted) throw new Error('cancelled');
    const c = candidates[i];
    const name = dispModel(c.instanceId, c.model);
    const restrictedNote = c.risk === 'R' ? ' · R 类仅纯前端' : '';
    const retryNote = i === 0 ? '' : `（第 ${i + 1}/${candidates.length} 候选，同档重试）`;
    sendTextChunk(session.id, `${headerPrefix}── ${label} · ${name}${restrictedNote}${retryNote} ──\n`);
    let out = '';
    try {
      const r = await runOnTier({
        tier,
        text,
        cwd,
        onChunk: (chunk) => { out += chunk; sendTextChunk(session.id, chunk); },
        session,
        allowRestricted,
        explicitResolved: c,
      });
      if (r.cancelled) throw new Error('cancelled');
      const softErr = detectSoftError(out);
      if (softErr) throw new Error(softErr);
      if (i > 0) sendTextChunk(session.id, `\n[${label} 已由同档候选 ${name} 接续完成]\n`);
      return out.trim();
    } catch (e) {
      if (session.aborted || String(e?.message) === 'cancelled') throw new Error('cancelled');
      const msg = e?.message || String(e);
      failures.push(`${name}: ${msg}`);
      logErr(`${label} candidate ${name} failed: ${msg}`);
      const next = candidates[i + 1];
      if (next) {
        sendTextChunk(session.id, `\n\n[${label} · ${name} 断联/失败] ${msg}\n[换同档下一个候选：${dispModel(next.instanceId, next.model)} 继续 ${label}]\n`);
      } else {
        sendTextChunk(session.id, `\n\n[${label} · ${name} 断联/失败] ${msg}\n`);
      }
    }
  }
  throw new Error(`${tier} 档全部 ${candidates.length} 个候选均失败：${failures.join('；')}`);
}

async function handlePrompt(session, text) {
  const cwd = session.cwd || process.cwd();
  const modelId = session.modelId || 'team';
  session.aborted = false;

  // 显式指定 phanthy（R 类桌面 UI 桥，仅纯前端任务）
  if (modelId === 'phanthy') {
    sendTextChunk(session.id, `\n── phanthy · PhanthyWork 桌面 UI 桥 (${PHANTHY_MODEL}) · R 类仅纯前端 ──\n`);
    try {
      const r = await runOnTier({
        tier: 'phanthy',
        text,
        cwd,
        onChunk: (c) => sendTextChunk(session.id, c),
        session,
        explicitResolved: { instanceId: 'phanthy', model: PHANTHY_MODEL, risk: 'R' },
      });
      return r.cancelled ? 'cancelled' : 'end_turn';
    } catch (e) {
      return failStage(session, 'phanthy', e);
    }
  }

  // 显式指定智谱清言（R 类桌面 UI 桥，CDP 驱动官方桌面端，仅纯前端任务）
  if (modelId === 'zhipu') {
    sendTextChunk(session.id, `\n── zhipu · 智谱清言桌面 UI 桥 (${ZHIPU_MODEL}) · R 类仅纯前端 ──\n`);
    try {
      const r = await runOnTier({
        tier: 'zhipu',
        text,
        cwd,
        onChunk: (c) => sendTextChunk(session.id, c),
        session,
        explicitResolved: { instanceId: 'zhipu', model: ZHIPU_MODEL, risk: 'R' },
      });
      return r.cancelled ? 'cancelled' : 'end_turn';
    } catch (e) {
      return failStage(session, 'zhipu', e);
    }
  }

  if (modelId !== 'team') {
    // L-restricted：L 档允许受限兜底；S/M/L：不允许受限
    const tier = modelId === 'L-restricted' ? 'L' : String(modelId).toUpperCase();
    const allowRestricted = modelId === 'L-restricted';
    if (allowRestricted) {
      sendTextChunk(session.id, '\n[L-restricted：允许降级链末尾 zhipu/GLM-5.3-Flash、phanthy/Phai-A1（R 类，仅纯前端，单账号不并发，人工在场）]\n');
    }
    try {
      await runTierWithFallback({
        label: `${tier} 档`,
        tier,
        text,
        cwd,
        session,
        allowRestricted,
        headerPrefix: '\n',
      });
      return session.aborted ? 'cancelled' : 'end_turn';
    } catch (e) {
      return failStage(session, `${tier} 档路由`, e);
    }
  }

  // 多 Agent 全流程：S 规划 -> M 执行 -> S 复核 -> L 汇总
  const allowRestricted = ALLOW_RESTRICTED_ENV;
  if (allowRestricted) {
    sendTextChunk(session.id, '[TEAM_ROUTER_ALLOW_RESTRICTED=1：全流程各阶段允许 R 类（zhipu/phanthy）作为降级链末尾兜底（仅纯前端）]\n');
  }
  const stages = [];
  const runStage = async (label, tier, brief) => runTierWithFallback({
    label,
    tier,
    text: brief,
    cwd,
    session,
    allowRestricted,
    headerPrefix: '\n\n',
  });

  try {
    const plan = await runStage('1/4 S 规划', 'S', PLAN_BRIEF(text));
    stages.push(['plan', plan]);
    const exec = await runStage('2/4 M 执行', 'M', EXEC_BRIEF(text, plan));
    stages.push(['execute', exec]);
    const review = await runStage('3/4 S 复核', 'S', REVIEW_BRIEF(text, plan, exec));
    stages.push(['review', review]);
    const summary = await runStage('4/4 L 汇总', 'L', SUMMARY_BRIEF(text, plan, exec, review));
    stages.push(['summary', summary]);
    sendTextChunk(session.id, '\n\n[Agent Team 全流程完成]\n');
    return 'end_turn';
  } catch (e) {
    if (session.aborted || String(e.message) === 'cancelled') {
      sendTextChunk(session.id, '\n\n[已取消]\n');
      return 'cancelled';
    }
    sendTextChunk(session.id, `\n\n[Agent Team 全流程中断] ${e.message}\n`);
    return 'end_turn';
  }
}

async function handleRequest(msg) {
  const { id, method, params } = msg;
  try {
    switch (method) {
      case 'initialize':
        reply(id, {
          protocolVersion: 1,
          agentInfo: { name: 'Agent Team Router', version: '1.0.0' },
          agentCapabilities: {
            loadSession: false,
            promptCapabilities: { text: true, image: false, audio: false, embeddedContext: true },
            mcpCapabilities: { http: false, sse: false },
          },
          authMethods: [],
        });
        break;

      case 'session/new': {
        const sessionId = 'team-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
        const session = {
          id: sessionId,
          cwd: params?.cwd || process.cwd(),
          modelId: 'team',
          aborted: false,
          child: null,
        };
        sessions.set(sessionId, session);
        reply(id, {
          sessionId,
          models: { currentModelId: 'team', availableModels: MODELS },
          modes: { currentModeId: 'auto', availableModes: [{ id: 'auto', name: 'Auto (路由)' }] },
        });
        break;
      }

      case 'session/set_model':
      case 'session/setModel': {
        const s = sessions.get(params?.sessionId);
        if (!s) { replyError(id, -32602, 'Unknown sessionId'); break; }
        const raw = String(params?.modelId || params?.model || 'team');
        const norm = raw.includes('/') ? raw.split('/').pop() : raw;
        s.modelId = MODEL_IDS.has(norm) ? norm : (MODEL_BY_LOWER.get(norm.toLowerCase()) || 'team');
        reply(id, {});
        break;
      }

      case 'session/set_mode':
      case 'session/setMode': {
        reply(id, {});
        break;
      }

      case 'session/set_config_option': {
        reply(id, {});
        break;
      }

      case 'session/prompt': {
        const s = sessions.get(params?.sessionId);
        if (!s) { replyError(id, -32602, 'Unknown sessionId'); break; }
        const text = extractPromptText(params?.prompt);
        if (!text) { replyError(id, -32602, 'Empty prompt'); break; }
        if (s.busy) { replyError(id, -32600, 'Session is busy'); break; }
        s.busy = true;
        try {
          const stopReason = await handlePrompt(s, text);
          reply(id, { stopReason });
        } finally {
          s.busy = false;
        }
        break;
      }

      case 'session/close':
      case 'session/delete': {
        const s = sessions.get(params?.sessionId);
        if (s) {
          s.aborted = true;
          killChild(s.child);
          sessions.delete(s.id);
        }
        reply(id, {});
        break;
      }

      default:
        replyError(id, -32601, `Method not found: ${method}`);
    }
  } catch (err) {
    logErr('request error', method, err?.stack || err?.message || String(err));
    replyError(id, -32603, err?.message || String(err));
  }
}

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  let idx;
  while ((idx = buffer.indexOf('\n')) !== -1) {
    const line = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    if (msg.method === 'session/cancel') {
      const sid = msg.params?.sessionId;
      const s = sid && sessions.get(sid);
      if (s) {
        s.aborted = true;
        killChild(s.child);
      }
      continue;
    }
    if (msg.id !== undefined && msg.method) handleRequest(msg);
  }
});

process.on('uncaughtException', (e) => logErr('uncaught', e?.stack || String(e)));
process.on('unhandledRejection', (e) => logErr('unhandled', e?.stack || String(e)));
