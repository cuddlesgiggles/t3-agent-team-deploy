#!/usr/bin/env node
// T3 Code 模型分级路由助手（S=最强/规划, M=中等/执行, L=低耗/免费/压缩）
// 用法：
//   node t3-model-tier.mjs show                      查看三档降级链与本机可用性
//   node t3-model-tier.mjs plan [--json]             解析本机 S/M/L 三档首选模型
//   node t3-model-tier.mjs resolve <S|M|L> [--json]  解析单个档位
//   node t3-model-tier.mjs use <S|M|L> <threadId> [--provider <id> --model <slug>]
//   node t3-model-tier.mjs compact <threadId> [--restore <S|M|L>]
//   node t3-model-tier.mjs workflow <tiered-delivery|quick-task> <projectPath> <task> [--model <instanceId/model>] [--tier plan|execute|review|summary]
// 说明：
//   - 每档是一条「降级链」：某台电脑缺某个 Agent（或未登录/额度不足/key 过期）时自动换下一个。
//   - 可用性判定 = settings.json 已接入且启用 + caches/<id>.json 状态为 ready + 模型列表含该 slug；
//     T3 未启动（无缓存）时仅按「已接入且启用」判定。
//   - 风险标记：A=官方直连（可常规委派） B=受限客户端（只做纯前端任务委派） R=桌面UI桥（受限+人工在场，如 phanthy / zhipu）。
//   - claudeAgent 已退出队伍（没有 opus 的第三方中转）；magpie 网关模型只在 zcode 内考虑（zcode-default 背后走 magpie）。
//   - 受限项（B/R）排在官方通道之后；R 类（zhipu 智谱清言 / phanthy）需显式加 --allow-restricted 才会被自动选中。
//   - 上下文压缩（含空闲压缩/手动压缩）使用线程当前模型；compact 会先把线程切到 L 档，压缩完成后再恢复。

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const T3_EXE = process.env.T3_EXE || '{{T3_CLI_EXE_FWD}}';
const T3_HOME = process.env.T3_HOME || '{{T3_HOME_FWD}}';
const SETTINGS = path.join(T3_HOME, 'userdata', 'settings.json');
const CACHE_DIR = path.join(T3_HOME, 'caches');
const BUILTIN_PROVIDERS = new Set(['claudeAgent', 'codex']);
// 已退出队伍的 Provider：不再参与分档，即使有缓存也不选
const RETIRED_PROVIDERS = new Set(['claudeAgent']);

export const TIER_CHAINS = {
  S: {
    label: 'S 最强（规划/复杂问题/复核）',
    chain: [
      { instanceId: 'teleagent', model: 'chat-flagship', risk: 'A' },
      { instanceId: 'scnet', model: 'GLM-5.4', risk: 'A' },
      { instanceId: 'zcode', model: 'zcode-default', risk: 'A' },
      { instanceId: 'workbuddyai', model: 'gpt-6.3-astra', risk: 'B' },
      { instanceId: 'doubao', model: 'person-glm-5-4', risk: 'B' },
      { instanceId: 'workbuddy', model: 'glm-5.4', risk: 'B' },
      { instanceId: 'raccoon', model: 'sn-sensenova-6-9-flash', risk: 'B' },
    ],
  },
  M: {
    label: 'M 中等（执行/日常编码）',
    chain: [
      { instanceId: 'teleagent', model: 'chat-pro', risk: 'A' },
      { instanceId: 'scnet', model: 'DeepSeek-V4.1-Flash-261214', risk: 'A' },
      { instanceId: 'zcode', model: 'zcode-default', risk: 'A' },
      { instanceId: 'doubao', model: 'person-deepseek-v4-1-flash-261017', risk: 'B' },
      { instanceId: 'workbuddyai', model: 'deepseek-v4.1-flash', risk: 'B' },
      { instanceId: 'workbuddy', model: 'deepseek-v4.1-flash', risk: 'B' },
      { instanceId: 'raccoon', model: 'sn-deepseek-v4-1-flash-1214', risk: 'B' },
    ],
  },
  L: {
    label: 'L 低耗/免费（简单问题/标题等文本生成/压缩上下文）',
    chain: [
      { instanceId: 'teleagent', model: 'chat-nano', risk: 'A' },
      { instanceId: 'scnet', model: 'GLM-5.3-Flash', risk: 'A' },
      { instanceId: 'zcode', model: 'zcode-default', risk: 'A' },
      { instanceId: 'workbuddyai', model: 'hy4flash-free', risk: 'B' },
      { instanceId: 'workbuddy', model: 'hy4flash-free', risk: 'B' },
      { instanceId: 'doubao', model: 'seed-lite-7b', risk: 'B' },
      { instanceId: 'raccoon', model: 'sn-sensenova-6-8-flash-lite', risk: 'B' },
      { instanceId: 'zhipu', model: 'GLM-5.3-Flash', risk: 'R', restricted: true },
      { instanceId: 'phanthy', model: 'Phai-A1', risk: 'R', restricted: true },
    ],
  },
};
// 兼容旧引用
export const TIERS = TIER_CHAINS;

function parseArgs(argv) {
  const pos = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
      flags[k] = v;
    } else pos.push(a);
  }
  return { pos, flags };
}

function readSettings() {
  try { return JSON.parse(fs.readFileSync(SETTINGS, 'utf8')); } catch { return {}; }
}

// 读取每个 Provider 的可用状态：是否接入/启用、缓存状态、可用模型列表
function loadProviderState() {
  const s = readSettings();
  const inst = s.providerInstances || {};
  const ids = new Set([...Object.keys(inst), ...BUILTIN_PROVIDERS]);
  const state = {};
  for (const id of ids) {
    const entry = inst[id];
    const enabled = BUILTIN_PROVIDERS.has(id) ? (entry ? entry.enabled !== false : true) : Boolean(entry && entry.enabled !== false);
    const st = { id, present: Boolean(entry) || BUILTIN_PROVIDERS.has(id), enabled, status: 'unknown', models: null, defaultModel: null };
    try {
      const j = JSON.parse(fs.readFileSync(path.join(CACHE_DIR, id + '.json'), 'utf8'));
      if (j && j.instanceId === id) {
        st.status = j.status || 'unknown';
        if (Array.isArray(j.models)) {
          st.models = new Map();
          for (const m of j.models) {
            const slug = m && typeof m === 'object' ? m.slug : m;
            if (slug == null) continue;
            const key = String(slug);
            st.models.set(key, Boolean(m && m.isDefault));
            if (m && m.isDefault) st.defaultModel = key;
          }
        }
      }
    } catch {}
    state[id] = st;
  }
  return state;
}

function candidateStatus(c, state) {
  const p = state[c.instanceId];
  if (RETIRED_PROVIDERS.has(c.instanceId)) return { ok: false, reason: '已退出队伍' };
  if (!p) return { ok: false, reason: '未接入' };
  if (!p.enabled) return { ok: false, reason: '已停用' };
  // 内置 Provider（codex）依赖外部中转/登录配置，必须有 ready 缓存才算可用
  if (BUILTIN_PROVIDERS.has(c.instanceId) && (!p.status || p.status === 'unknown')) return { ok: false, reason: '未探测(无缓存)' };
  if (p.status && p.status !== 'unknown' && p.status !== 'ready') return { ok: false, reason: `状态=${p.status}` };
  if (p.models && p.models.size && !p.models.has(c.model)) return { ok: false, reason: '模型列表无此 slug' };
  return { ok: true, reason: p.status && p.status !== 'unknown' ? p.status : '已接入(未探测)' };
}

// 兜底：链上全不可用时，从任意可用 Provider 里挑一个（优先默认模型 / 非数组型 slug）
// 桌面 UI 桥（zhipu、phanthy，R 类）永远不自动选中，除非显式 --allow-restricted。
const RESTRICTED_PROVIDERS = new Set(['zhipu', 'phanthy']);
function pickAnyModel(state, allowRestricted = false, skip = new Set()) {
  for (const p of Object.values(state)) {
    if (!p.enabled || skip.has(p.id) || RETIRED_PROVIDERS.has(p.id)) continue;
    if (!allowRestricted && RESTRICTED_PROVIDERS.has(p.id)) continue;
    if (p.status && p.status !== 'unknown' && p.status !== 'ready') continue;
    const cands = p.models ? [...p.models.keys()].filter((k) => !k.startsWith('[')) : [];
    const model = p.defaultModel && !String(p.defaultModel).startsWith('[') ? p.defaultModel : cands[0];
    if (model) return { instanceId: p.id, model, risk: RESTRICTED_PROVIDERS.has(p.id) ? 'R' : '?', reason: '兜底(链外可用 Provider)', fallback: true };
  }
  return null;
}

export function resolveTier(tier, flags = {}, state = loadProviderState()) {
  if (flags.provider && flags.model) return { instanceId: flags.provider, model: flags.model, risk: '?', reason: '手动指定' };
  const t = TIER_CHAINS[String(tier || '').toUpperCase()];
  if (!t) throw new Error(`未知档位 ${tier}，可选 S / M / L`);
  const skipped = [];
  for (const c of t.chain) {
    if (c.restricted && !flags['allow-restricted']) { skipped.push(`${c.instanceId}:受限项未允许`); continue; }
    const s = candidateStatus(c, state);
    if (s.ok) return { instanceId: c.instanceId, model: c.model, risk: c.risk, reason: s.reason, skipped };
    skipped.push(`${c.instanceId}:${s.reason}`);
  }
  const any = pickAnyModel(state, Boolean(flags['allow-restricted']));
  if (any) return { ...any, skipped };
  throw new Error('本机没有可用模型：请至少接入并登录一个 Provider（或先启动 T3 让缓存刷新）');
}

const fmt = (m) => `${m.instanceId}/${m.model}`;

function runT3(args, { inherit = true } = {}) {
  const res = spawnSync(T3_EXE, args, { encoding: 'utf8', stdio: inherit ? ['ignore', 'inherit', 'inherit'] : ['ignore', 'pipe', 'pipe'], env: { ...process.env, T3CODE_HOME: T3_HOME } });
  if (!inherit && res.status !== 0) {
    throw new Error((res.stderr || res.stdout || `t3 exited ${res.status}`).trim());
  }
  return res;
}

function show() {
  const s = readSettings();
  const state = loadProviderState();
  console.log('T3 Home:', T3_HOME);
  console.log('模型分级（降级链，自上而下取第一个可用项；A=官方直连 B=受限客户端 R=桌面UI桥；zcode-default 背后走 magpie）:');
  for (const [k, t] of Object.entries(TIER_CHAINS)) {
    const res = (() => { try { return resolveTier(k, {}, state); } catch { return null; } })();
    console.log(`  ${k} ${t.label}`);
    for (const c of t.chain) {
      const st = candidateStatus(c, state);
      const mark = st.ok ? '✓' : '✗';
      const note = st.ok ? (res && res.instanceId === c.instanceId && res.model === c.model ? '<= 本机当前解析' : '') : st.reason;
      console.log(`    ${mark} ${c.instanceId}/${c.model}  [${c.risk}${c.restricted ? ',仅 --allow-restricted' : ''}]  ${note}`);
    }
    console.log(`    => 解析结果: ${res ? fmt(res) : '无'}`);
  }
  console.log('\nsettings.json 当前模型相关设置:');
  console.log('  defaultModelSelection      =', JSON.stringify(s.defaultModelSelection ?? null));
  console.log('  fallbackModelSelection     =', JSON.stringify(s.fallbackModelSelection ?? null));
  console.log('  textGenerationModelSelection =', JSON.stringify(s.textGenerationModelSelection ?? null));
  console.log('  idleCompaction             =', JSON.stringify(s.idleCompaction ?? null));
  console.log('  backgroundCompactionEnabled=', JSON.stringify(s.backgroundCompactionEnabled ?? null));
  console.log('  workflowsEnabled           =', JSON.stringify(s.workflowsEnabled ?? null));
  try {
    const teamEntry = (s.providerInstances || {}).team;
    const tc = JSON.parse(fs.readFileSync(path.join(CACHE_DIR, 'team.json'), 'utf8'));
    const ms = (tc.models || []).map((m) => m.slug || m.id).join(', ');
    console.log(`\nAgent Team 路由 Provider (team): ${teamEntry ? (teamEntry.enabled === false ? '已接入但停用' : '已接入') : '未接入'} · 缓存 ${tc.status || 'unknown'} · 模型 ${ms || '无'}`);
    console.log('  用法：T3 新建线程 → 模型选择器选「Agent Team (路由)」→ team(全流程 S→M→S→L) / S / M / L(单档路由) / L-restricted(R 类兜底) / phanthy / zhipu(显式 R 类纯前端)');
  } catch {
    console.log('\nAgent Team 路由 Provider (team): 未探测（启动 T3 后自动生成 caches/team.json；deploy.mjs 会自动渲染并接入）');
  }
  const wfDir = path.join(T3_HOME, 'workflows');
  let files = [];
  try { files = fs.readdirSync(wfDir).filter((f) => /\.(ts|mts|js|mjs)$/.test(f)); } catch {}
  console.log('\n工作流定义文件 (' + wfDir + '):', files.length ? files.join(', ') : '（无）');
  console.log('\n触发分级工作流（自动带入解析后的档位模型）:');
  console.log('  node {{T3_DIR}}/tools/t3-model-tier.mjs workflow tiered-delivery "<projectPath>" "<task>"');
  console.log('  node {{T3_DIR}}/tools/t3-model-tier.mjs workflow quick-task "<projectPath>" "<task>"');
}

function plan(flags) {
  const state = loadProviderState();
  const out = {};
  for (const tier of Object.keys(TIER_CHAINS)) {
    try { out[tier] = resolveTier(tier, flags, state); }
    catch (e) { out[tier] = { error: e.message }; }
  }
  if (flags.json) { console.log(JSON.stringify(out, null, 2)); return; }
  for (const [tier, r] of Object.entries(out)) {
    console.log(`${tier} => ${r.error ? '无可用模型: ' + r.error : `${fmt(r)}  [risk ${r.risk}] (${r.reason})`}`);
  }
}

function resolveCmd(tier, flags) {
  const r = resolveTier(tier, flags);
  if (flags.json) console.log(JSON.stringify(r));
  else console.log(fmt(r));
}

function useTier(tier, threadId, flags) {
  if (!threadId) throw new Error('缺少 threadId');
  const m = resolveTier(tier, flags);
  console.log(`将线程 ${threadId} 切换到 ${fmt(m)} [risk ${m.risk}] (${m.reason})`);
  runT3(['thread', 'configure', threadId, '--base-dir', T3_HOME, '--provider', m.instanceId, '--model', m.model]);
}

function compact(threadId, flags) {
  if (!threadId) throw new Error('缺少 threadId');
  const m = resolveTier('L', flags);
  console.log(`[压缩前] 将线程 ${threadId} 切到低耗档 ${fmt(m)}（压缩将使用此模型）`);
  runT3(['thread', 'configure', threadId, '--base-dir', T3_HOME, '--provider', m.instanceId, '--model', m.model]);
  console.log('现在请在 T3 界面里对这条线程执行「压缩」（或等待空闲压缩完成）。');
  if (flags.restore) {
    const r = resolveTier(flags.restore, {});
    console.log(`压缩完成后执行恢复：node {{T3_DIR}}/tools/t3-model-tier.mjs use ${String(flags.restore).toUpperCase()} ${threadId}`);
    console.log(`（将恢复为 ${fmt(r)}）`);
  }
}

function startWorkflow(workflow, project, task, flags) {
  if (!workflow || !project || !task) throw new Error('用法: workflow <tiered-delivery|quick-task> <projectPath> <task> [--model <instanceId/model>]');
  const input = { project, task };
  if (workflow === 'quick-task') {
    if (flags.model) input.model = flags.model;
    else input.model = fmt(resolveTier('L', flags));
    console.log('quick-task 模型:', input.model);
  } else {
    const assign = (field, tier) => {
      if (flags.model && (!flags.tier || field === tierField(flags.tier))) { input[field] = flags.model; return; }
      input[field] = fmt(resolveTier(tier, flags));
    };
    assign('planModel', 'S');
    assign('executeModel', 'M');
    assign('reviewModel', 'S');
    assign('summaryModel', 'L');
    console.log('tiered-delivery 模型:', JSON.stringify({ plan: input.planModel, execute: input.executeModel, review: input.reviewModel, summary: input.summaryModel }));
  }
  const key = `${workflow}-${Date.now()}`;
  console.log(`启动工作流 ${workflow}（key=${key}）…`);
  runT3(['workflow', 'start', workflow, '--base-dir', T3_HOME, '--key', key, '--input', JSON.stringify(input), '--json']);
}

function tierField(t) {
  return { plan: 'planModel', execute: 'executeModel', review: 'reviewModel', summary: 'summaryModel' }[t] || '';
}

const { pos, flags } = parseArgs(process.argv.slice(2));
const cmd = pos[0] || 'show';
try {
  if (cmd === 'show') show();
  else if (cmd === 'plan') plan(flags);
  else if (cmd === 'resolve') resolveCmd(pos[1], flags);
  else if (cmd === 'use') useTier(pos[1], pos[2], flags);
  else if (cmd === 'compact') compact(pos[1], flags);
  else if (cmd === 'workflow') startWorkflow(pos[1], pos[2], pos[3], flags);
  else { console.log('未知命令:', cmd); show(); }
} catch (e) {
  console.error('错误:', e.message);
  process.exit(1);
}
