#!/usr/bin/env node
// T3 多 Agent 配额守卫（按请求次数）
// 作用：给每个 Provider 设置「请求次数上限」（日 / 周 / 月），并记录每次调用；
//       Agent Team 路由（team/S/M/L/L-restricted/phanthy/zhipu）与分级工作流在解析档位时
//       会自动跳过已达上限的 Provider，降级到链上下一个候选；全链超限时明确报错。
//
// 配置：<T3_HOME>/quota/limits.json（daily / weekly / monthly，0 或缺省 = 不限）
// 账本：<T3_HOME>/quota/ledger.json（按天分桶，保留约 400 天）
//
// 用法：
//   node t3-quota.mjs show [--json]                    查看各 Provider 今日/本周/本月用量与上限
//   node t3-quota.mjs check <provider> [--json]        检查某 Provider 是否还能调用（exit 0 可 / 1 不可）
//   node t3-quota.mjs record <provider> [--model m] [--tier S|M|L] [--source s]
//   node t3-quota.mjs set <provider> [--daily N] [--weekly N] [--monthly N]
//   node t3-quota.mjs reset [<provider>|all]           清零账本（不带参数或 all = 全部清零）
//   node t3-quota.mjs path                             打印 limits.json / ledger.json 路径
//
// 说明：仅覆盖 Agent Team 路由与工作流；在模型选择器里直接选单个 Provider 的调用不经过本守卫。
//       日/周（周一起）/月 均按本机本地时间计算。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_HOME = '{{T3_HOME_FWD}}';

export const PROVIDERS = [
  'zcode', 'doubao', 'workbuddy', 'workbuddyai', 'teleagent', 'dsh', 'raccoon', 'deveco',
  'antigravity', 'phanthy', 'scnet', 'grok', 'zhipu',
];

export function t3Home() {
  return process.env.T3_HOME || process.env.T3CODE_HOME || DEFAULT_HOME;
}
export function quotaDir() {
  return path.join(t3Home(), 'quota');
}
export function limitsPath() {
  return path.join(quotaDir(), 'limits.json');
}
export function ledgerPath() {
  return path.join(quotaDir(), 'ledger.json');
}

// ---------- 日期工具（本地时间） ----------
function pad2(n) { return String(n).padStart(2, '0'); }
function ymd(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function parseYmd(key) {
  const [y, m, d] = String(key).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}
// 本周一（周一为一周开始）
function weekStartKey(d = new Date()) {
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const offset = (t.getDay() + 6) % 7;
  t.setDate(t.getDate() - offset);
  return ymd(t);
}
function monthKey(d = new Date()) {
  return ymd(d).slice(0, 7);
}

// ---------- 读写 ----------
export function readLimits() {
  try {
    const j = JSON.parse(fs.readFileSync(limitsPath(), 'utf8'));
    if (j && typeof j === 'object') return j;
  } catch {}
  return { default: {}, providers: {} };
}

export function readLedger() {
  try {
    const j = JSON.parse(fs.readFileSync(ledgerPath(), 'utf8'));
    if (j && typeof j === 'object') {
      if (!j.days || typeof j.days !== 'object') j.days = {};
      return j;
    }
  } catch {}
  return { version: 1, days: {} };
}

function sleepMs(ms) {
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch {}
}

// 加锁读-改-写账本（跨进程：team 路由、工作流启动器可能同时写）
function withLedger(mutator) {
  fs.mkdirSync(quotaDir(), { recursive: true });
  const lock = path.join(quotaDir(), 'ledger.lock');
  let fd = null;
  const start = Date.now();
  while (Date.now() - start < 4000) {
    try {
      fd = fs.openSync(lock, 'wx');
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try {
        const st = fs.statSync(lock);
        if (Date.now() - st.mtimeMs > 10000) { fs.unlinkSync(lock); continue; }
      } catch {}
      sleepMs(25);
    }
  }
  if (fd === null) throw new Error('配额账本被占用（ledger.lock 超时）');
  try {
    const ledger = readLedger();
    const next = mutator(ledger) || ledger;
    const tmp = path.join(quotaDir(), `ledger.json.${process.pid}.tmp`);
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
    fs.renameSync(tmp, ledgerPath());
    return next;
  } finally {
    try { fs.closeSync(fd); } catch {}
    try { fs.unlinkSync(lock); } catch {}
  }
}

// ---------- 上限 ----------
function toLimitNumber(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export function getLimit(provider, limits = readLimits()) {
  const d = limits.default || {};
  const p = (limits.providers || {})[provider] || {};
  return {
    daily: toLimitNumber(p.daily !== undefined ? p.daily : d.daily),
    weekly: toLimitNumber(p.weekly !== undefined ? p.weekly : d.weekly),
    monthly: toLimitNumber(p.monthly !== undefined ? p.monthly : d.monthly),
  };
}

// ---------- 用量 ----------
export function usageOf(provider, ledger = readLedger(), now = new Date()) {
  const days = (ledger && ledger.days) || {};
  const today = ymd(now);
  const wk = weekStartKey(now);
  const mo = monthKey(now);
  let todayCount = 0;
  let weekCount = 0;
  let monthCount = 0;
  let lastAt = null;
  let lastModel = null;
  for (const [k, bucket] of Object.entries(days)) {
    const c = bucket && bucket[provider];
    if (!c || !c.count) continue;
    const n = Number(c.count) || 0;
    if (k === today) todayCount += n;
    if (k >= wk && k <= today) weekCount += n;
    if (String(k).startsWith(mo)) monthCount += n;
    if (c.lastAt && (!lastAt || c.lastAt > lastAt)) {
      lastAt = c.lastAt;
      lastModel = c.lastModel || null;
    }
  }
  return { today: todayCount, week: weekCount, month: monthCount, lastAt, lastModel };
}

// 检查某 Provider 是否还能再调用一次
// extra：同一批计划里已占用但尚未记账的次数（例如工作流的多个阶段）
export function checkQuota(provider, opts = {}) {
  const limits = readLimits();
  const limit = getLimit(provider, limits);
  const used = usageOf(provider);
  const extra = Number(opts.extra) > 0 ? Math.floor(Number(opts.extra)) : 0;
  const over = [];
  if (limit.daily > 0 && used.today + extra >= limit.daily) over.push(`今日 ${used.today + extra}/${limit.daily}`);
  if (limit.weekly > 0 && used.week + extra >= limit.weekly) over.push(`本周 ${used.week + extra}/${limit.weekly}`);
  if (limit.monthly > 0 && used.month + extra >= limit.monthly) over.push(`本月 ${used.month + extra}/${limit.monthly}`);
  const limited = limit.daily > 0 || limit.weekly > 0 || limit.monthly > 0;
  return {
    provider,
    allowed: over.length === 0,
    limited,
    reason: over.length
      ? `已达请求上限（${over.join('，')}）`
      : (limited ? '配额内' : '未设上限'),
    used: { today: used.today + extra, week: used.week + extra, month: used.month + extra },
    limit,
    remaining: {
      daily: limit.daily > 0 ? Math.max(0, limit.daily - used.today - extra) : null,
      weekly: limit.weekly > 0 ? Math.max(0, limit.weekly - used.week - extra) : null,
      monthly: limit.monthly > 0 ? Math.max(0, limit.monthly - used.month - extra) : null,
    },
  };
}

// 记一次调用（当天桶 +1）
export function recordRequest(provider, meta = {}) {
  const now = new Date();
  const day = ymd(now);
  const cutoff = ymd(new Date(now.getTime() - 400 * 86400 * 1000));
  withLedger((ledger) => {
    ledger.version = ledger.version || 1;
    ledger.days = ledger.days || {};
    const bucket = ledger.days[day] || (ledger.days[day] = {});
    const cur = bucket[provider] || (bucket[provider] = { count: 0 });
    cur.count = (Number(cur.count) || 0) + 1;
    cur.lastAt = now.toISOString();
    if (meta.model) cur.lastModel = String(meta.model);
    if (meta.tier) cur.lastTier = String(meta.tier);
    if (meta.source) cur.lastSource = String(meta.source);
    for (const k of Object.keys(ledger.days)) {
      if (k < cutoff) delete ledger.days[k];
    }
    return ledger;
  });
  return usageOf(provider);
}

export function setLimit(provider, patch = {}) {
  fs.mkdirSync(quotaDir(), { recursive: true });
  const limits = readLimits();
  limits.providers = limits.providers || {};
  const cur = { ...(limits.providers[provider] || {}) };
  for (const k of ['daily', 'weekly', 'monthly']) {
    if (patch[k] !== undefined) {
      const n = Number(patch[k]);
      if (!Number.isFinite(n) || n < 0) throw new Error(`无效上限 ${k}=${patch[k]}（应为 >= 0 的整数，0=不限）`);
      cur[k] = Math.floor(n);
    }
  }
  limits.providers[provider] = cur;
  fs.writeFileSync(limitsPath(), JSON.stringify(limits, null, 2), 'utf8');
  return cur;
}

export function resetQuota(provider) {
  return withLedger((ledger) => {
    ledger.days = ledger.days || {};
    if (!provider || provider === 'all') {
      ledger.days = {};
      return ledger;
    }
    for (const k of Object.keys(ledger.days)) {
      if (ledger.days[k] && ledger.days[k][provider]) delete ledger.days[k][provider];
    }
    return ledger;
  });
}

// 首次部署时生成 limits.json（已存在则不动）
export function ensureLimitsFile(providerIds = PROVIDERS) {
  fs.mkdirSync(quotaDir(), { recursive: true });
  if (fs.existsSync(limitsPath())) return false;
  const providers = {};
  for (const id of providerIds) providers[id] = { daily: 0, weekly: 0, monthly: 0 };
  const doc = {
    _readme: '按请求次数限制每个 Provider 的调用：daily=每日、weekly=每周(周一起)、monthly=每月上限；0 表示不限。仅 Agent Team 路由与工作流生效（模型选择器直选单个 Provider 不经过守卫）。改完即时生效。',
    default: { daily: 0, weekly: 0, monthly: 0 },
    providers,
  };
  fs.writeFileSync(limitsPath(), JSON.stringify(doc, null, 2), 'utf8');
  return true;
}

// 汇总行（供 show / 其它脚本展示）
export function listUsage() {
  const limits = readLimits();
  const ledger = readLedger();
  const ids = new Set([...PROVIDERS, ...Object.keys(limits.providers || {})]);
  for (const bucket of Object.values(ledger.days || {})) {
    for (const id of Object.keys(bucket || {})) ids.add(id);
  }
  const rows = [];
  for (const id of [...ids].sort()) {
    const limit = getLimit(id, limits);
    const used = usageOf(id, ledger);
    const limited = limit.daily > 0 || limit.weekly > 0 || limit.monthly > 0;
    const over = [];
    if (limit.daily > 0 && used.today >= limit.daily) over.push('日');
    if (limit.weekly > 0 && used.week >= limit.weekly) over.push('周');
    if (limit.monthly > 0 && used.month >= limit.monthly) over.push('月');
    rows.push({
      provider: id,
      today: used.today,
      week: used.week,
      month: used.month,
      limit,
      limited,
      allowed: over.length === 0,
      status: over.length ? `已达上限(${over.join('/')})` : (limited ? '配额内' : '未设上限'),
      lastAt: used.lastAt,
      lastModel: used.lastModel,
    });
  }
  return rows;
}

// ---------- CLI ----------
function parseArgv(argv) {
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

function cell(used, limit) {
  return limit > 0 ? `${used}/${limit}` : `${used}/-`;
}

function cliShow(flags) {
  const rows = listUsage();
  if (flags.json) { console.log(JSON.stringify(rows, null, 2)); return; }
  console.log('配额（按请求次数；0 或 - 表示不限；仅 Agent Team 路由 + 工作流生效）');
  console.log('limits:', limitsPath());
  console.log('ledger:', ledgerPath());
  console.log('');
  const head = ['Provider', '今日', '本周', '本月', '状态', '最近调用'];
  const widths = [12, 12, 12, 12, 16, 20];
  const fmtRow = (cols) => '  ' + cols.map((c, i) => String(c).padEnd(widths[i])).join('');
  console.log(fmtRow(head));
  console.log('  ' + widths.map((w) => '-'.repeat(w - 1)).join(' '));
  for (const r of rows) {
    const last = r.lastAt ? String(r.lastAt).replace('T', ' ').slice(0, 16) : '-';
    console.log(fmtRow([
      r.provider,
      cell(r.today, r.limit.daily),
      cell(r.week, r.limit.weekly),
      cell(r.month, r.limit.monthly),
      r.status,
      last,
    ]));
  }
}

function cliCheck(provider, flags) {
  if (!provider) throw new Error('用法: check <provider>');
  const q = checkQuota(provider);
  if (flags.json) console.log(JSON.stringify(q));
  else console.log(`${provider}: ${q.allowed ? '可调用' : '已拦截'} · ${q.reason} · 今日 ${cell(q.used.today, q.limit.daily)} 本周 ${cell(q.used.week, q.limit.weekly)} 本月 ${cell(q.used.month, q.limit.monthly)}`);
  if (!q.allowed) process.exitCode = 1;
}

function cliRecord(provider, flags) {
  if (!provider) throw new Error('用法: record <provider> [--model m] [--tier S|M|L] [--source s]');
  recordRequest(provider, { model: flags.model, tier: flags.tier, source: flags.source });
  const q = checkQuota(provider);
  if (flags.json) console.log(JSON.stringify(q));
  else console.log(`${provider}: 已记录 +1 · 今日 ${cell(q.used.today, q.limit.daily)} 本周 ${cell(q.used.week, q.limit.weekly)} 本月 ${cell(q.used.month, q.limit.monthly)}`);
}

function cliSet(provider, flags) {
  if (!provider) throw new Error('用法: set <provider> [--daily N] [--weekly N] [--monthly N]');
  const patch = {};
  for (const k of ['daily', 'weekly', 'monthly']) if (flags[k] !== undefined) patch[k] = flags[k];
  if (!Object.keys(patch).length) throw new Error('至少指定 --daily / --weekly / --monthly 之一（0=不限）');
  const cur = setLimit(provider, patch);
  console.log(`${provider} 上限已更新:`, JSON.stringify(cur));
}

function cliReset(provider) {
  resetQuota(provider || 'all');
  console.log(provider && provider !== 'all' ? `${provider} 的配额账本已清零` : '全部配额账本已清零');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (isMain) {
  try {
    const { pos, flags } = parseArgv(process.argv.slice(2));
    const cmd = pos[0] || 'show';
    if (cmd === 'show') cliShow(flags);
    else if (cmd === 'check') cliCheck(pos[1], flags);
    else if (cmd === 'record') cliRecord(pos[1], flags);
    else if (cmd === 'set') cliSet(pos[1], flags);
    else if (cmd === 'reset') cliReset(pos[1]);
    else if (cmd === 'path') { console.log('limits:', limitsPath()); console.log('ledger:', ledgerPath()); }
    else if (cmd === 'init') console.log(ensureLimitsFile() ? '已创建 ' + limitsPath() : '已存在 ' + limitsPath());
    else { console.log('未知命令:', cmd); cliShow(flags); }
  } catch (e) {
    console.error('错误:', e.message);
    process.exit(1);
  }
}
