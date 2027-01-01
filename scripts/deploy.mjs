#!/usr/bin/env node
// T3 Code Agent Team one-click deployer.
// Detects T3 Code + locally installed AI agent apps, installs bridges/launchers,
// writes T3 providerInstances settings and login scripts, and verifies readiness.
//
// Usage:
//   node deploy.mjs [--t3-dir E:\T3Code] [--only zcode,doubao,workbuddy,workbuddyai,teleagent,dsh,raccoon,deveco,antigravity,phanthy,scnet,grok,zhipu,traecnui]
//                   [--skip id,id] [--home C:\Users\you] [--dry-run] [--no-download-t3] [--no-download-agy]
//                   [--install-missing] [--no-set-env] [--launch] [--no-verify] [--smoke-test] [--json]
//                   [--enable-traecn]
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = path.resolve(__dirname, '..');
const TEMPLATE_DIR = path.join(__dirname, 'templates');
const ASSET_DIR = path.join(SKILL_ROOT, 'assets');

const ALL_PROVIDERS = [
  'zcode', 'doubao', 'workbuddy', 'workbuddyai', 'teleagent', 'dsh', 'raccoon', 'deveco',
  'antigravity', 'phanthy', 'scnet', 'grok', 'zhipu', 'traecn', 'traecnui',
];
const DISPLAY_NAMES = {
  zcode: 'ZCode (GLM)',
  doubao: '豆包 Doubao',
  workbuddy: 'WorkBuddy (国内版)',
  workbuddyai: 'WorkBuddy AI (国际版)',
  teleagent: 'TeleAgent (星辰)',
  dsh: 'DeepSeek Harness (dsh)',
  raccoon: '商汤小浣熊 (Raccoon)',
  deveco: 'DevEco Code (鸿蒙)',
  antigravity: 'Antigravity (Google)',
  phanthy: 'PhanthyWork (Phanthy)',
  scnet: 'SCnet (超算互联网)',
  grok: 'Grok (xAI Build)',
  zhipu: '智谱清言 (Zhipu)',
  traecn: 'Trae CN (magpie)',
  traecnui: 'Trae CN (桌面端 SOLO)',
  team: 'Agent Team (路由)',
};

// ---- 缺省 Agent 层级（降级链）：某台电脑缺某个 Agent 时，按链自动换下一个 ----
// risk: A=官方直连(可常规委派)  B=受限客户端(仅纯前端任务委派)  R=桌面UI桥(受限+人工在场)
// 说明：claudeAgent 已退出队伍（没有 opus 的第三方中转）；magpie 网关模型只在 zcode 里考虑（zcode-default 背后走 magpie）。
const TIER_CHAINS = {
  S: {
    label: 'S 档 最强（规划最优先 kimi-k3.1：teleagent → zcode/GLM-5.4 → zcode/group-kimik3 → zcode/doubao-ds → deveco；已移除 scnet）',
    chain: [
      { instanceId: 'teleagent', model: 'kimi-k3.1-pro-a', risk: 'A' },
      { instanceId: 'zcode', model: 'autoclaw-cn/zai_glm-5.4', risk: 'A' },
      { instanceId: 'zcode', model: 'group/kimik3', risk: 'A' },
      { instanceId: 'zcode', model: 'doubao/deepseek-v4-1-flash', risk: 'A' },
      { instanceId: 'deveco', model: 'deveco/DeepSeek-V4.1-Flash-1214', risk: 'A' },
      { instanceId: 'workbuddyai', model: 'kimi-k3.1-pro', risk: 'B' },
      { instanceId: 'workbuddyai', model: 'minimax-m4', risk: 'B' },
      { instanceId: 'workbuddyai', model: 'deepseek-v4.1-flash', risk: 'B' },
      { instanceId: 'workbuddy', model: 'kimi-k3.1-pro', risk: 'B' },
      { instanceId: 'workbuddy', model: 'minimax-m4', risk: 'B' },
      { instanceId: 'workbuddy', model: 'deepseek-v4.1-flash', risk: 'B' },
      { instanceId: 'doubao', model: 'person-kimi-k3-1-pro-261111', risk: 'B' },
      { instanceId: 'doubao', model: 'person-minimax-m4', risk: 'B' },
      { instanceId: 'doubao', model: 'person-deepseek-v4-1-flash-261017', risk: 'B' },
      { instanceId: 'raccoon', model: 'sn-kimi-k3-1-pro', risk: 'B' },
      { instanceId: 'raccoon', model: 'sn-minimax-m4', risk: 'B' },
      { instanceId: 'raccoon', model: 'sn-deepseek-v4-1-flash-1214', risk: 'B' },
    ],
  },
  M: {
    label: 'M 档 中等（执行 / 日常编码；SCNet-Max 低优先级兜底）',
    chain: [
      { instanceId: 'teleagent', model: 'chat-pro', risk: 'A' },
      { instanceId: 'deveco', model: 'deveco/DeepSeek-V4.1-Flash-1214', risk: 'A' },
      { instanceId: 'zcode', model: 'zcode-default', risk: 'A' },
      { instanceId: 'doubao', model: 'person-deepseek-v4-1-flash-261017', risk: 'B' },
      { instanceId: 'workbuddyai', model: 'deepseek-v4.1-flash', risk: 'B' },
      { instanceId: 'workbuddy', model: 'deepseek-v4.1-flash', risk: 'B' },
      { instanceId: 'raccoon', model: 'sn-deepseek-v4-1-flash-1214', risk: 'B' },
      { instanceId: 'scnet', model: 'SCNet-Max', risk: 'A' },
      { instanceId: 'zhipu', model: 'GLM-5.3-Flash', risk: 'R', restricted: true },
    ],
  },
  L: {
    label: 'L 档 低耗 / 免费（简单问题 / 标题等文本生成 / 压缩上下文；含 zcode magpie MiniMax-M3.1-Flash；SCNet-Max 低优先级兜底）',
    chain: [
      { instanceId: 'teleagent', model: 'chat-nano', risk: 'A' },
      { instanceId: 'zcode', model: 'minimax-code/MiniMax-M3.1-Flash', risk: 'A' },
      { instanceId: 'zcode', model: 'zcode-default', risk: 'A' },
      { instanceId: 'workbuddyai', model: 'hy4flash-free', risk: 'B' },
      { instanceId: 'workbuddy', model: 'hy4flash-free', risk: 'B' },
      { instanceId: 'doubao', model: 'seed-lite-7b', risk: 'B' },
      { instanceId: 'scnet', model: 'SCNet-Max', risk: 'A' },
      { instanceId: 'raccoon', model: 'sn-sensenova-6-8-flash-lite', risk: 'B' },
      { instanceId: 'zhipu', model: 'GLM-5.3-Flash', risk: 'R', restricted: true },
      { instanceId: 'phanthy', model: 'Phai-A1', risk: 'R', restricted: true },
    ],
  },
};
const BUILTIN_PROVIDERS = new Set(['claudeAgent', 'codex']);
// 已退出队伍的 Provider：不再参与分档，即使有缓存也不选
const RETIRED_PROVIDERS = new Set(['claudeAgent']);
// Pick the first chain entry whose provider is available on this machine (restricted entries skipped).
// 内置 Provider（codex）必须有 T3 探测缓存 status=ready 才算可用（与 t3-model-tier.mjs 规则一致）。
function chainAvailable(id, have) {
  if (RETIRED_PROVIDERS.has(id)) return false;
  if (have.has(id)) return true;
  if (BUILTIN_PROVIDERS.has(id)) {
    const st = readCacheStatus(id);
    return Boolean(st && st.status === 'ready');
  }
  return false;
}
function resolveChain(chain, have) {
  for (const c of chain) {
    if (c.restricted) continue;
    if (chainAvailable(c.instanceId, have)) return c;
  }
  return null;
}
function parseArgs(argv) {
  const a = {
    t3Dir: process.env.T3CODE_DEPLOY_DIR || 'E:\\T3Code',
    t3DirExplicit: Boolean(process.env.T3CODE_DEPLOY_DIR),
    only: null,
    skip: [],
    home: process.env.USERPROFILE || os.homedir(),
    dryRun: false,
    downloadT3: true,
    downloadAgy: true,
    installMissing: false,
    setEnv: true,
    launch: false,
    verify: true,
    smokeTest: false,
    enableTraecn: false,
    json: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => argv[++i];
    if (arg === '--t3-dir') { a.t3Dir = next(); a.t3DirExplicit = true; }
    else if (arg === '--only') a.only = next().split(',').map((s) => s.trim()).filter(Boolean);
    else if (arg === '--skip') a.skip = next().split(',').map((s) => s.trim()).filter(Boolean);
    else if (arg === '--home') a.home = next();
    else if (arg === '--dry-run') a.dryRun = true;
    else if (arg === '--no-download-t3') a.downloadT3 = false;
    else if (arg === '--no-download-agy') a.downloadAgy = false;
    else if (arg === '--install-missing') a.installMissing = true;
    else if (arg === '--no-set-env') a.setEnv = false;
    else if (arg === '--launch') a.launch = true;
    else if (arg === '--no-verify') a.verify = false;
    else if (arg === '--smoke-test') a.smokeTest = true;
    else if (arg === '--enable-traecn') a.enableTraecn = true;
    else if (arg === '--json') a.json = true;
    else if (arg === '--help' || arg === '-h') {
      console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 11).join('\n'));
      process.exit(0);
    } else {
      console.error('Unknown argument:', arg);
      process.exit(2);
    }
  }
  return a;
}

const args = parseArgs(process.argv.slice(2));
const HOME = path.resolve(args.home);
let T3_DIR = path.resolve(args.t3Dir);
let T3_HOME = path.join(T3_DIR, 'home');
const APPDATA = process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming');
const LOCALAPPDATA = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
const USER = process.env.USERNAME || path.basename(HOME) || 'user';

const toFwd = (p) => String(p).replace(/\\/g, '/');
const toWin = (p) => String(p).replace(/\//g, '\\');
const exists = (p) => { try { return fs.existsSync(p); } catch { return false; } };
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

// ---- all fixed drives (agents may be installed on any drive, e.g. F:\) ----
const DRIVE_SCAN_SKIP = new Set([
  'windows', 'programdata', 'users', '$recycle.bin',
  'system volume information', 'perflogs', 'recovery', 'config.msi', 'documents and settings',
  'msocache', 'boot', 'efi', 'intel', 'amd', 'nvidia', 'drivers', 'onedrive', '$windows.~bt',
  '$windows.~ws', '$sysreset', 'windows.old', 'node_modules', '.git', 'temp', 'tmp',
]);
let _fixedDrivesCache = null;
function fixedDrives() {
  if (process.platform !== 'win32') return ['/'];
  if (_fixedDrivesCache) return _fixedDrivesCache;
  const out = [];
  for (let c = 67; c <= 90; c++) { // C..Z
    const root = String.fromCharCode(c) + ':\\';
    try { if (fs.existsSync(root)) out.push(root); } catch {}
  }
  _fixedDrivesCache = out.length ? out : ['C:\\'];
  return _fixedDrivesCache;
}
function driveJoin(...rel) {
  const out = [];
  for (const d of fixedDrives()) out.push(path.join(d, ...rel));
  return out;
}
function safeReaddir(dir) {
  try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
}
// Scan every fixed drive's root (depth-limited, skips system dirs) for entries whose name matches.
function scanDrivesFor(nameRegex, { maxDepth = 2 } = {}) {
  const hits = [];
  const seen = new Set();
  const walk = (dir, depth) => {
    for (const e of safeReaddir(dir)) {
      const full = path.join(dir, e.name);
      if (nameRegex.test(e.name) && !seen.has(full)) { seen.add(full); hits.push(full); }
      if (depth < maxDepth && e.isDirectory() && !DRIVE_SCAN_SKIP.has(e.name.toLowerCase())) walk(full, depth + 1);
    }
  };
  for (const d of fixedDrives()) walk(d, 0);
  return hits;
}
// Cached index of candidate install dirs on every fixed drive (drive root + one level down,
// including "<drive>\Program Files\<app>"): built once, so each detect*() is just a filter.
let _driveDirIndex = null;
function driveDirIndex() {
  if (_driveDirIndex) return _driveDirIndex;
  const idx = [];
  for (const d of fixedDrives()) {
    for (const e of safeReaddir(d)) {
      if (!e.isDirectory()) continue;
      const full = path.join(d, e.name);
      idx.push(full);
      if (DRIVE_SCAN_SKIP.has(e.name.toLowerCase())) continue;
      for (const c of safeReaddir(full)) {
        if (c.isDirectory()) idx.push(path.join(full, c.name));
      }
    }
  }
  _driveDirIndex = idx;
  return idx;
}
const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// All dirs on any fixed drive whose folder name matches one of `names` (case-insensitive),
// plus explicit `extra` dirs (LOCALAPPDATA / Program Files locations).
function driveDirsFor(names, { extra = [] } = {}) {
  const re = new RegExp('^(?:' + names.map(escapeRe).join('|') + ')$', 'i');
  const out = [];
  const seen = new Set();
  const add = (p) => {
    if (!p) return;
    const k = String(p).toLowerCase();
    if (!seen.has(k)) { seen.add(k); out.push(p); }
  };
  for (const p of extra) add(p);
  for (const p of driveDirIndex()) if (re.test(path.basename(p))) add(p);
  return out;
}
// If --t3-dir wasn't given explicitly and the default doesn't exist, look for a T3Code dir on any fixed drive.
if (!args.t3DirExplicit && !exists(T3_DIR)) {
  const hit = driveDirsFor(['t3code', 'T3Code', 'T3 Code']).find((p) => isDir(p));
  if (hit) {
    T3_DIR = path.resolve(hit);
    T3_HOME = path.join(T3_DIR, 'home');
  }
}
const ensureDir = (p) => fs.mkdirSync(p, { recursive: true });
const log = (...a) => { if (!args.json) console.log(...a); };
const warn = (...a) => { if (!args.json) console.warn(...a); };

const summary = {
  t3Dir: T3_DIR,
  t3Home: T3_HOME,
  nodeExe: null,
  t3AppExe: null,
  providers: {},
  written: [],
  warnings: [],
};

function addWarning(msg) {
  summary.warnings.push(msg);
  warn('[warn] ' + msg);
}

function runCapture(cmd, cmdArgs, opts = {}) {
  try {
    const r = spawnSync(cmd, cmdArgs, { encoding: 'utf8', windowsHide: true, timeout: 180000, ...opts });
    return { ok: r.status === 0, status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
  } catch (e) {
    return { ok: false, status: -1, stdout: '', stderr: String(e.message || e) };
  }
}

function whereExe(name) {
  const r = runCapture('where.exe', [name]);
  if (!r.ok) return null;
  const first = r.stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
  return first || null;
}

async function downloadFile(url, dest, headers = {}) {
  ensureDir(path.dirname(dest));
  const res = await fetch(url, { headers, redirect: 'follow', signal: AbortSignal.timeout(30 * 60 * 1000) });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} for ${url}`);
  const tmp = dest + '.part';
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
  fs.renameSync(tmp, dest);
  return dest;
}

function extractArchive(archive, destDir) {
  ensureDir(destDir);
  const tarExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  const r = runCapture(tarExe, ['-xf', archive, '-C', destDir]);
  if (r.ok) return true;
  const ps = runCapture('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `Expand-Archive -LiteralPath '${archive.replace(/'/g, "''")}' -DestinationPath '${destDir.replace(/'/g, "''")}' -Force`]);
  return ps.ok;
}

function findExecutableRecursive(dir, matcher, maxDepth = 2) {
  if (!exists(dir)) return null;
  const walk = (d, depth) => {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return null; }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isFile() && matcher(e.name, full)) return full;
    }
    if (depth <= 0) return null;
    for (const e of entries) {
      if (e.isDirectory()) {
        const hit = walk(path.join(d, e.name), depth - 1);
        if (hit) return hit;
      }
    }
    return null;
  };
  return walk(dir, maxDepth);
}

// ---------------- T3 Code detection / installation ----------------

function detectT3App() {
  const candidates = [
    path.join(T3_DIR, 'app'),
    path.join(LOCALAPPDATA, 'Programs', 'T3 Code (Beta)'),
    path.join(LOCALAPPDATA, 'Programs', 't3-code'),
    path.join(LOCALAPPDATA, 'Programs', 'T3 Code'),
  ];
  for (const dir of candidates) {
    const exe = findExecutableRecursive(dir, (name) => /^T3.*\.exe$/i.test(name) && !/uninstall/i.test(name), 1);
    if (exe) return exe;
  }
  return null;
}

function detectT3Cli() {
  const versionsDir = path.join(T3_HOME, 'runtime', 'versions');
  if (exists(versionsDir)) {
    const vers = fs.readdirSync(versionsDir)
      .filter((v) => isFile(path.join(versionsDir, v, 't3.exe')))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    if (vers.length) return path.join(versionsDir, vers[0], 't3.exe');
  }
  const shim = path.join(T3_DIR, 'bin', 't3.cmd');
  if (isFile(shim)) {
    const txt = fs.readFileSync(shim, 'utf8');
    const m = txt.match(/"([^"]*t3\.exe)"/i);
    if (m && isFile(m[1])) return m[1];
  }
  const w = whereExe('t3');
  if (w && isFile(w)) return w;
  return null;
}

async function downloadT3() {
  log('[T3] Downloading latest T3 Code release from GitHub...');
  const apiRes = await fetch('https://api.github.com/repos/pingdotgg/t3code/releases/latest', {
    headers: { 'User-Agent': 't3-agent-team-deploy', Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(30000),
  });
  if (!apiRes.ok) throw new Error(`GitHub API HTTP ${apiRes.status}`);
  const release = await apiRes.json();
  const version = String(release.tag_name || '').replace(/^v/, '');
  const assets = release.assets || [];
  const downloadsDir = path.join(T3_DIR, 'downloads');
  ensureDir(downloadsDir);

  // 1) CLI zip -> home/runtime/versions/<version>/t3.exe
  if (!detectT3Cli()) {
    const cliAsset = assets.find((a) => /^t3-.*win32-x64\.zip$/i.test(a.name));
    if (cliAsset) {
      const zipPath = path.join(downloadsDir, cliAsset.name);
      if (!isFile(zipPath)) await downloadFile(cliAsset.browser_download_url, zipPath, { 'User-Agent': 't3-agent-team-deploy' });
      const targetDir = path.join(T3_HOME, 'runtime', 'versions', version);
      const staging = path.join(downloadsDir, 't3-cli-staging-' + Date.now());
      ensureDir(staging);
      if (extractArchive(zipPath, staging)) {
        const t3exe = findExecutableRecursive(staging, (n) => /^t3\.exe$/i.test(n), 2);
        if (t3exe) {
          ensureDir(targetDir);
          const srcRoot = path.dirname(t3exe);
          fs.cpSync(srcRoot, targetDir, { recursive: true, force: true });
          ensureDir(path.join(T3_DIR, 'bin'));
          fs.writeFileSync(path.join(T3_DIR, 'bin', 't3.cmd'),
            `@echo off\r\n"${toWin(path.join(targetDir, 't3.exe'))}" %*\r\n`, 'utf8');
          log(`[T3] CLI installed: ${path.join(targetDir, 't3.exe')}`);
        }
      }
      try { fs.rmSync(staging, { recursive: true, force: true }); } catch {}
    }
  }

  // 2) Desktop installer -> install to T3_DIR/app
  if (!detectT3App()) {
    const desktopAsset = assets.find((a) => /^T3-Code-.*(x64|win32-x64).*\.exe$/i.test(a.name))
      || assets.find((a) => /^T3-Code-.*\.exe$/i.test(a.name));
    if (desktopAsset) {
      const instPath = path.join(downloadsDir, desktopAsset.name);
      if (!isFile(instPath)) {
        log('[T3] Downloading desktop installer (large, please wait): ' + desktopAsset.name);
        await downloadFile(desktopAsset.browser_download_url, instPath, { 'User-Agent': 't3-agent-team-deploy' });
      }
      log('[T3] Running desktop installer silently...');
      const appDir = path.join(T3_DIR, 'app');
      const r = spawnSync(instPath, ['/S', `/D=${appDir}`], { stdio: 'ignore', windowsHide: true, timeout: 15 * 60 * 1000 });
      if (!detectT3App()) {
        addWarning(`T3 桌面端静默安装未完成（exit=${r.status}）。请手动运行安装包安装到 ${appDir}：${instPath}`);
      } else {
        log('[T3] Desktop installed: ' + detectT3App());
      }
    } else {
      addWarning('未在 GitHub release 中找到 T3 桌面安装包，请手动安装 T3 Code 后重跑本脚本。');
    }
  }
}

function ensureRuntimeNode() {
  const target = path.join(T3_DIR, 'runtime', 'node.exe');
  if (isFile(target)) { summary.nodeExe = target; return target; }
  // Copy current node executable (must be node >= 20)
  const cur = process.execPath;
  const ver = process.versions.node || '0';
  if (cur && isFile(cur) && /node\.exe$/i.test(cur) && parseInt(ver.split('.')[0], 10) >= 20) {
    ensureDir(path.dirname(target));
    fs.copyFileSync(cur, target);
    summary.nodeExe = target;
    return target;
  }
  throw new Error('需要 Node.js >= 20 来创建 runtime/node.exe，请先用 node >= 20 运行本脚本。');
}

// ---------------- Agent detection ----------------

function detectZCode() {
  const dirs = driveDirsFor(['ZCode'], {
    extra: [
      path.join(LOCALAPPDATA, 'Programs', 'ZCode'), path.join(LOCALAPPDATA, 'ZCode'),
      'C:\\Program Files\\ZCode', 'C:\\Program Files (x86)\\ZCode',
    ],
  });
  for (const d of dirs) {
    if (isFile(path.join(d, 'resources', 'glm', 'zcode.cjs'))) return d;
  }
  for (const d of dirs) {
    const hit = findExecutableRecursive(d, (n) => n.toLowerCase() === 'zcode.cjs', 3);
    if (hit) return path.dirname(path.dirname(path.dirname(hit)));
  }
  return null;
}

function detectDoubao() {
  const candidates = [
    path.join(LOCALAPPDATA, 'doubao_cli', 'app', 'current', 'doubao.exe'),
    path.join(LOCALAPPDATA, 'doubao_cli', 'app', 'doubao.exe'),
  ];
  for (const d of driveDirsFor(['doubao_cli', 'doubao-cli'])) {
    candidates.push(path.join(d, 'app', 'current', 'doubao.exe'), path.join(d, 'app', 'doubao.exe'), path.join(d, 'doubao.exe'));
  }
  for (const c of candidates) if (isFile(c)) return c;
  const w = whereExe('doubao');
  return w && /\.exe$/i.test(w) ? w : null;
}

function detectWorkBuddy(variant) {
  const exeName = variant === 'ai' ? 'WorkBuddyAI.exe' : 'WorkBuddy.exe';
  const roots = driveDirsFor(variant === 'ai' ? ['WorkBuddyAI'] : ['workbuddy'], {
    extra: variant === 'ai'
      ? [path.join(LOCALAPPDATA, 'Programs', 'WorkBuddyAI'), 'C:\\Program Files\\WorkBuddyAI', 'C:\\Program Files (x86)\\WorkBuddyAI']
      : [path.join(LOCALAPPDATA, 'Programs', 'WorkBuddy'), 'C:\\Program Files\\WorkBuddy', 'C:\\Program Files (x86)\\WorkBuddy'],
  });
  for (const root of roots) {
    if (isFile(path.join(root, exeName))) return { root, exe: path.join(root, exeName) };
    const nested = findExecutableRecursive(root, (n) => n.toLowerCase() === exeName.toLowerCase(), 2);
    if (nested) return { root, exe: nested };
  }
  const w = whereExe(exeName.replace(/\.exe$/i, ''));
  return w && isFile(w) ? { root: path.dirname(w), exe: w } : null;
}

function detectCodeBuddyExe() {
  const candidates = [
    path.join(T3_DIR, 'providers', 'codebuddy', 'codebuddy.exe'),
    path.join(HOME, '.local', 'bin', 'codebuddy.exe'),
  ];
  for (const c of candidates) if (isFile(c)) return c;
  const w = whereExe('codebuddy');
  return w && isFile(w) ? w : null;
}

async function downloadCodeBuddy() {
  const repo = 'https://acc-1258344699.cos.accelerate.myqcloud.com/@tencent-ai/codebuddy-code/releases';
  const latestRes = await fetch(`${repo}/latest`, { signal: AbortSignal.timeout(30000) });
  if (!latestRes.ok) throw new Error(`codebuddy latest HTTP ${latestRes.status}`);
  const latest = (await latestRes.text()).trim();
  const zipName = 'codebuddy-code_Windows_x86_64.zip';
  const zipUrl = `${repo}/download/${latest}/${zipName}`;
  const downloadsDir = path.join(T3_DIR, 'downloads');
  const zipPath = path.join(downloadsDir, zipName);
  log(`[CodeBuddy] Downloading ${latest} ...`);
  await downloadFile(zipUrl, zipPath);
  // verify checksum when available
  try {
    const csRes = await fetch(`${repo}/download/${latest}/checksums.txt`, { signal: AbortSignal.timeout(20000) });
    if (csRes.ok) {
      const txt = await csRes.text();
      const line = txt.split(/\r?\n/).find((l) => l.trim().endsWith(zipName));
      const expected = line ? line.trim().split(/\s+/)[0] : null;
      if (expected) {
        const actual = crypto.createHash('sha256').update(fs.readFileSync(zipPath)).digest('hex');
        if (actual !== expected) throw new Error('checksum mismatch');
        log('[CodeBuddy] checksum OK');
      }
    }
  } catch (e) { addWarning('CodeBuddy checksum verify skipped/failed: ' + e.message); }
  const destDir = path.join(T3_DIR, 'providers', 'codebuddy');
  ensureDir(destDir);
  if (!extractArchive(zipPath, destDir)) throw new Error('failed to extract codebuddy zip');
  const exe = findExecutableRecursive(destDir, (n) => /^codebuddy\.exe$/i.test(n), 2);
  if (!exe) throw new Error('codebuddy.exe not found after extraction');
  if (path.dirname(exe) !== destDir) fs.copyFileSync(exe, path.join(destDir, 'codebuddy.exe'));
  return path.join(destDir, 'codebuddy.exe');
}

function detectTeleAgent() {
  const appDirs = driveDirsFor(['teleagent', 'TeleAgent'], {
    extra: ['C:\\Program Files\\TeleAgent', path.join(LOCALAPPDATA, 'Programs', 'TeleAgent')],
  });
  let appDir = null;
  for (const d of appDirs) {
    if (isFile(path.join(d, 'resources', 'super-agent-code-win32-x64.tar.gz')) || isFile(path.join(d, 'TeleAgent.exe'))) { appDir = d; break; }
  }
  const dataDir = path.join(HOME, '.local', 'share', 'TeleAgent');
  const configDir = path.join(HOME, '.config', 'TeleAgent');
  const cacheDir = path.join(HOME, '.cache', 'TeleAgent');
  if (!appDir && !isFile(path.join(dataDir, 'current-owner.json'))) return null;
  return { appDir, dataDir, configDir, cacheDir };
}

function detectDsh() {
  const candidates = [
    path.join(APPDATA, 'npm', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'),
    path.join(LOCALAPPDATA, 'npm', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'),
    'C:\\Program Files\\nodejs\\node_modules\\@deepseek-ai\\dsh\\lib\\bin.js',
  ];
  for (const d of driveDirsFor(['nodejs', 'node', 'npm'])) {
    candidates.push(path.join(d, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'));
  }
  for (const c of candidates) if (isFile(c)) return { bin: c, home: path.join(HOME, '.dsh') };
  const w = whereExe('dsh');
  if (w) {
    const cmdPath = w.toLowerCase().endsWith('.cmd') ? w : w + '.cmd';
    if (isFile(cmdPath)) {
      const txt = fs.readFileSync(cmdPath, 'utf8');
      const m = txt.match(/"([^"]*node_modules[\\/]@deepseek-ai[\\/]dsh[\\/]lib[\\/]bin\.js)"/i)
        || txt.match(/([A-Za-z]:\\[^"\r\n]*node_modules\\@deepseek-ai\\dsh\\lib\\bin\.js)/i);
      if (m && isFile(m[1])) return { bin: m[1], home: path.join(HOME, '.dsh') };
    }
  }
  return null;
}

function detectRaccoon() {
  const dirs = driveDirsFor(['raccoon-ai', '商汤小浣熊'], {
    extra: [
      'C:\\Program Files\\商汤小浣熊', 'C:\\Program Files (x86)\\商汤小浣熊',
      path.join(LOCALAPPDATA, 'Programs', 'raccoon-ai'), path.join(LOCALAPPDATA, 'Programs', '商汤小浣熊'),
    ],
  });
  for (const d of dirs) {
    const exe = path.join(d, 'resources', 'box-agent-runtime', 'bin', 'box-agent-acp.exe');
    if (isFile(exe)) return {
      dir: d,
      exe,
      boxHome: path.join(HOME, '.box-agent'),
      officeDir: path.join(APPDATA, 'office-raccoon'),
    };
    const hit = findExecutableRecursive(d, (n) => n.toLowerCase() === 'box-agent-acp.exe', 3);
    if (hit) return {
      dir: d,
      exe: hit,
      boxHome: path.join(HOME, '.box-agent'),
      officeDir: path.join(APPDATA, 'office-raccoon'),
    };
  }
  return null;
}

function detectDevEco() {
  const p = path.join(HOME, '.local', 'bin', 'deveco.exe');
  if (isFile(p)) return p;
  const w = whereExe('deveco');
  return w && isFile(w) ? w : null;
}

// ---- Antigravity (Google agy.exe ACP CLI) ----
const AGY_PINNED = {
  url: 'https://storage.googleapis.com/antigravity-public/antigravity-cli/1.6.2-5702762789470208/windows-x64/cli_windows_x64.exe',
  sha256: '3f01a04dff7563f0d88090016de55a3efcbc30fce91b129b0e74565474eb1054',
};

function detectAntigravityIde() {
  const dirs = driveDirsFor(['antigravity'], {
    extra: [path.join(LOCALAPPDATA, 'Programs', 'antigravity'), path.join(LOCALAPPDATA, 'Programs', 'Antigravity')],
  });
  for (const d of dirs) {
    if (findExecutableRecursive(d, (n) => /^antigravity\.exe$/i.test(n), 2)) return true;
  }
  return false;
}

function detectAntigravityExistingAgy() {
  const candidates = [
    process.env.ANTIGRAVITY_ACP_EXE,
    path.join(T3_DIR, 'providers', 'antigravity', 'agy.exe'),
    path.join(HOME, '.local', 'bin', 'agy.exe'),
    path.join(T3_HOME, 'tools', 'antigravity-acp', 'agy.exe'),
  ].filter(Boolean);
  for (const c of candidates) if (isFile(c)) return c;
  const w = whereExe('agy');
  if (w && /\.exe$/i.test(w) && isFile(w)) return w;
  return null;
}

async function downloadAntigravityAgy() {
  let pkg = { ...AGY_PINNED };
  try {
    const r = await fetch('https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json', {
      signal: AbortSignal.timeout(20000),
    });
    if (r.ok) {
      const reg = await r.json();
      const agents = reg.agents || reg.items || (Array.isArray(reg) ? reg : []);
      const entry = agents.find((a) => a && (a.id === 'antigravity' || a.id === '@google/antigravity'));
      const bin = entry?.distribution?.binary?.['windows-x86_64'];
      if (bin && bin.url && bin.sha256 && /\.exe(\?|$)/i.test(bin.url)) {
        pkg = { url: bin.url, sha256: String(bin.sha256).toLowerCase() };
      }
    }
  } catch (e) {
    log('[Antigravity] ACP registry lookup failed, using pinned verified version: ' + e.message);
  }
  const dest = path.join(T3_DIR, 'providers', 'antigravity', 'agy.exe');
  log('[Antigravity] Downloading agy.exe (ACP binary, ~317MB): ' + pkg.url);
  await downloadFile(pkg.url, dest + '.download');
  const tmpPath = dest + '.download';
  const actual = crypto.createHash('sha256').update(fs.readFileSync(tmpPath)).digest('hex');
  if (pkg.sha256 && actual !== pkg.sha256.toLowerCase()) {
    try { fs.rmSync(tmpPath, { force: true }); } catch {}
    throw new Error(`agy.exe SHA256 校验失败：expected ${pkg.sha256} got ${actual}`);
  }
  fs.renameSync(tmpPath, dest);
  log('[Antigravity] agy.exe downloaded and SHA256 verified: ' + dest);
  return dest;
}

// ---- PhanthyWork (phanthy-codeo.exe native ACP) ----
function phanthyDirs() {
  return driveDirsFor(['PhanthyWork', 'phanthy-work'], {
    extra: [
      'C:\\Program Files\\PhanthyWork', 'C:\\Program Files (x86)\\PhanthyWork',
      path.join(LOCALAPPDATA, 'Programs', 'PhanthyWork'), path.join(LOCALAPPDATA, 'Programs', 'phanthy-work'),
    ],
  });
}
function detectPhanthy() {
  const candidates = [process.env.PHANTHY_ACP_EXE].filter(Boolean);
  const dirs = phanthyDirs();
  for (const d of dirs) candidates.push(path.join(d, 'phanthy-codeo.exe'));
  for (const c of candidates) if (isFile(c)) return c;
  for (const d of dirs) {
    const hit = findExecutableRecursive(d, (n) => n.toLowerCase() === 'phanthy-codeo.exe', 2);
    if (hit) return hit;
  }
  return null;
}

// ---- PhanthyWork desktop app (UI bridge: drives the official client's input box) ----
function detectPhanthyApp() {
  const candidates = [process.env.PHANTHY_EXE].filter(Boolean);
  const dirs = phanthyDirs();
  for (const d of dirs) candidates.push(path.join(d, 'PhanthyWork.exe'));
  for (const c of candidates) if (isFile(c)) return c;
  for (const d of dirs) {
    const hit = findExecutableRecursive(d, (n) => n.toLowerCase() === 'phanthywork.exe', 2);
    if (hit) return hit;
  }
  return null;
}

// ---- Python + uiautomation (required by the PhanthyWork UI bridge) ----
function detectPython(installMissing = false) {
  const cands = [process.env.T3_PYTHON, whereExe('python')].filter(Boolean);
  for (const base of [path.join(LOCALAPPDATA, 'Programs', 'Python'), path.join(HOME, '.workbuddy-ai', 'binaries', 'python', 'versions')]) {
    if (!exists(base)) continue;
    try {
      for (const d of fs.readdirSync(base).sort().reverse()) {
        const p = path.join(base, d, 'python.exe');
        if (isFile(p)) cands.push(p);
      }
    } catch {}
  }
  for (const py of cands) {
    if (!isFile(py)) continue;
    const probe = runCapture(py, ['-c', 'import sys; print(sys.version_info[0])']);
    if (!probe.ok || !/^3\b/.test(probe.stdout.trim())) continue;
    let hasUia = runCapture(py, ['-c', 'import uiautomation, comtypes']).ok;
    if (!hasUia && installMissing && !args.dryRun) {
      log('[Phanthy] Installing Python package uiautomation (for the desktop UI bridge) ...');
      runCapture(py, ['-m', 'pip', 'install', '--user', 'uiautomation']);
      hasUia = runCapture(py, ['-c', 'import uiautomation, comtypes']).ok;
    }
    return { exe: py, hasUia };
  }
  return null;
}

// ---- SCnet (超算互联网「计算服务」本地 Agent 命名管道桥接) ----
function detectScnet() {
  const exeCandidates = [process.env.SCNET_APP_EXE].filter(Boolean);
  const dirs = driveDirsFor(['scnet-client', '计算服务', 'scnet'], {
    extra: [
      'C:\\Program Files\\scnet-client', 'C:\\Program Files (x86)\\scnet-client',
      path.join(LOCALAPPDATA, 'Programs', 'scnet-client'),
    ],
  });
  for (const d of dirs) exeCandidates.push(path.join(d, '计算服务.exe'));
  let exe = null;
  for (const c of exeCandidates) if (isFile(c)) { exe = c; break; }
  if (!exe) {
    for (const d of dirs) {
      const hit = findExecutableRecursive(d, (n) => n === '计算服务.exe' || /^scnet.*\.exe$/i.test(n), 2);
      if (hit) { exe = hit; break; }
    }
  }
  const modelsJson = path.join(HOME, '.sclaw', 'agent', 'models.json');
  const settingsJson = path.join(HOME, '.sclaw', 'agent', 'settings.json');
  const runtimeJson = path.join(APPDATA, 'scnet-client', 'cli', 'runtime.json');
  if (!exe && !isFile(modelsJson)) return null;
  return { exe: exe || null, modelsJson, settingsJson, runtimeJson, modelsReady: isFile(modelsJson) };
}

// ---- Grok (xAI Grok Build CLI: `grok agent stdio` ACP) ----
function detectGrok() {
  const candidates = [
    process.env.GROK_ACP_EXE,
    path.join(HOME, '.grok', 'bin', 'grok.exe'),
    path.join(HOME, '.local', 'bin', 'grok.exe'),
  ].filter(Boolean);
  for (const d of driveDirsFor(['grok'])) {
    candidates.push(path.join(d, 'bin', 'grok.exe'), path.join(d, 'grok.exe'));
  }
  let exe = null;
  for (const c of candidates) if (isFile(c)) { exe = c; break; }
  if (!exe) {
    const w = whereExe('grok');
    if (w) {
      const sibling = path.join(path.dirname(w), 'grok.exe');
      if (isFile(sibling)) exe = sibling;
      else if (/\.exe$/i.test(w) && isFile(w)) exe = w;
    }
  }
  if (!exe) return null;
  let grokHome = process.env.GROK_HOME_DIR || path.join(HOME, '.grok');
  try {
    if (exists(grokHome)) grokHome = fs.realpathSync(grokHome);
  } catch {}
  return { exe, grokHome };
}

// ---- 智谱清言 (Zhipu / ChatGLM 桌面端：Electron 壳加载 agentmore.chatglm.cn，走 CDP UI 桥) ----
function zhipuDirs() {
  return driveDirsFor(['chatglm', '智谱清言', 'zhipu', 'qingyan'], {
    extra: [
      path.join(LOCALAPPDATA, 'Programs', '智谱清言'), path.join(LOCALAPPDATA, 'Programs', 'chatglm'),
      path.join(LOCALAPPDATA, 'chatglm'), path.join(LOCALAPPDATA, '智谱清言'),
      'C:\\Program Files\\智谱清言', 'C:\\Program Files\\chatglm',
      'C:\\Program Files (x86)\\智谱清言', 'C:\\Program Files (x86)\\chatglm',
    ],
  });
}
function detectZhipu() {
  const exeNames = ['智谱清言.exe', 'chatglm.exe', 'ChatGLM.exe'];
  const candidates = [process.env.ZHIPU_APP_EXE].filter(Boolean);
  for (const d of zhipuDirs()) {
    for (const n of exeNames) candidates.push(path.join(d, n));
  }
  let exe = null;
  for (const c of candidates) if (isFile(c)) { exe = c; break; }
  if (!exe) {
    // 兜底：任意盘深度 ≤2 直接搜可执行文件名
    const hits = scanDrivesFor(/^(智谱清言|chatglm)\.exe$/i, { maxDepth: 2 }).filter((p) => isFile(p));
    if (hits.length) exe = hits[0];
  }
  if (!exe) return null;
  // 桌面端 userData：默认 %APPDATA%\ChatGLM（Electron app name=chatglm）；个别版本可能在 %APPDATA%\智谱清言
  let userData = process.env.ZHIPU_USER_DATA || null;
  if (!userData) {
    for (const d of [path.join(APPDATA, 'ChatGLM'), path.join(APPDATA, 'chatglm'), path.join(APPDATA, '智谱清言')]) {
      if (exists(d)) { userData = d; break; }
    }
    if (!userData) userData = path.join(APPDATA, 'ChatGLM');
  }
  return { exe, userData };
}
// 智谱清言登录态证据：桌面端 Cookies + 日志里出现过登录 token（不读取/不打印 token 内容）
function zhipuLoginEvidence(userData) {
  const cookies = path.join(userData, 'Network', 'Cookies');
  const logFile = path.join(userData, 'logs', 'main.log');
  let tokenSeen = false;
  try {
    if (isFile(logFile)) {
      const st = fs.statSync(logFile);
      const len = Math.min(st.size, 300 * 1024);
      const fd = fs.openSync(logFile, 'r');
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, Math.max(0, st.size - len));
      fs.closeSync(fd);
      tokenSeen = /chatglm_refresh_token|\[login-sync\] token changed/.test(buf.toString('utf8'));
    }
  } catch {}
  if (isFile(cookies) && tokenSeen) return { reused: true, evidence: `复用智谱清言桌面端已有登录态（${cookies}，日志有登录 token 记录）` };
  if (isFile(cookies)) return { reused: false, evidence: '找到智谱清言桌面端数据（Cookies）但日志未见登录 token（可能未登录）' };
  return { reused: false, evidence: '未找到智谱清言桌面端登录数据（%APPDATA%\\ChatGLM）' };
}

// ---- Trae CN 桌面端 (VSCode 系 Electron 壳，SOLO 模式；CDP 驱动官方桌面端，走 traecn-ui-acp.mjs) ----
function traeCnDirs() {
  return driveDirsFor(['Trae CN', 'TraeCN', 'Trae-CN'], {
    extra: [
      path.join(LOCALAPPDATA, 'Programs', 'Trae CN'), path.join(LOCALAPPDATA, 'Trae CN'),
      'C:////Program Files\\Trae CN', 'C:////Program Files (x86)\\Trae CN',
    ],
  });
}
function detectTraeCnDesktop() {
  const exeNames = ['Trae CN.exe'];
  const candidates = [process.env.TRAECN_APP_EXE].filter(Boolean);
  for (const d of traeCnDirs()) for (const n of exeNames) candidates.push(path.join(d, n));
  let exe = null;
  for (const c of candidates) if (isFile(c)) { exe = c; break; }
  if (!exe) {
    const hits = scanDrivesFor(/^Trae CN\.exe$/i, { maxDepth: 2 }).filter((p) => isFile(p));
    if (hits.length) exe = hits[0];
  }
  if (!exe) return null;
  let userData = process.env.TRAECN_USER_DATA || null;
  if (!userData) {
    const d = path.join(APPDATA, 'Trae CN');
    userData = exists(d) ? d : d;
  }
  return { exe, userData };
}

// ---------------- 登录态复用（优先复用本机已有登录态，复用不到才让用户登录） ----------------

function readCacheStatus(id) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(T3_HOME, 'caches', id + '.json'), 'utf8'));
    if (j && j.instanceId === id) return { status: j.status || 'unknown', checkedAt: j.checkedAt || null };
  } catch {}
  return null;
}

// WorkBuddy 双版本：隔离 profile 里没有登录态时，从本机已有 WorkBuddy 登录态复制 auth .info 复用（不用重登）
function reuseWorkBuddyAuth(variant) {
  const tag = variant === 'ai' ? 'workbuddy-ai' : 'workbuddy-cn';
  const authDir = path.join(T3_DIR, 'providers', 'profiles', tag + '-home', 'AppData', 'Local', 'CodeBuddyExtension', 'Data', 'Public', 'auth');
  const fileName = variant === 'ai' ? 'workbuddy-desktop-ai.info' : 'workbuddy-desktop.info';
  const dest = path.join(authDir, fileName);
  if (isFile(dest)) return { reused: true, evidence: `隔离 profile 已有登录态 (${fileName})` };
  const srcCandidates = [
    path.join(LOCALAPPDATA, 'CodeBuddyExtension', 'Data', 'Public', 'auth', fileName),
    path.join(HOME, '.workbuddy-ai', 'auth', fileName),
  ];
  for (const src of srcCandidates) {
    if (!isFile(src)) continue;
    if (args.dryRun) return { reused: true, evidence: `[dry-run] 将复用本机登录态 ${src}` };
    ensureDir(authDir);
    fs.copyFileSync(src, dest);
    return { reused: true, evidence: `已复用本机登录态 ${src}` };
  }
  return { reused: false, evidence: '本机未找到 WorkBuddy 登录态' };
}

// ---------------- Template rendering ----------------

function renderTemplate(text, vars) {
  return text.replace(/\{\{([A-Z0-9_]+)\}\}/g, (m, k) => {
    if (Object.prototype.hasOwnProperty.call(vars, k)) return String(vars[k]);
    return m;
  });
}

function writeRendered(templateName, destPath, vars) {
  const src = path.join(TEMPLATE_DIR, templateName);
  if (!isFile(src)) { addWarning(`missing template: ${templateName}`); return false; }
  const out = renderTemplate(fs.readFileSync(src, 'utf8'), vars);
  if (args.dryRun) {
    log(`[dry-run] would write ${destPath}`);
    summary.written.push(destPath);
    return true;
  }
  ensureDir(path.dirname(destPath));
  fs.writeFileSync(destPath, out, 'utf8');
  summary.written.push(destPath);
  return true;
}

// ---------------- Main ----------------

async function main() {
  log(`== T3 Agent Team Deploy ==`);
  log(`T3 dir   : ${T3_DIR}`);
  log(`Home     : ${HOME}`);
  log(`Providers: ${(args.only || ALL_PROVIDERS.filter((p) => !args.skip.includes(p))).join(', ')}`);
  if (args.dryRun) log('Mode     : DRY RUN');

  ensureDir(T3_DIR);
  ensureDir(T3_HOME);
  ensureDir(path.join(T3_DIR, 'bridges'));
  ensureDir(path.join(T3_DIR, 'providers'));
  ensureDir(path.join(T3_DIR, 'providers', 'profiles'));
  ensureDir(path.join(T3_DIR, 'tools'));
  ensureDir(path.join(T3_DIR, 'downloads'));
  ensureDir(path.join(T3_DIR, 'bin'));

  // 1) T3 Code itself
  let appExe = detectT3App();
  let cliExe = detectT3Cli();
  if ((!appExe || !cliExe) && args.downloadT3 && !args.dryRun) {
    try { await downloadT3(); } catch (e) { addWarning('T3 自动下载失败: ' + e.message); }
    appExe = detectT3App();
    cliExe = detectT3Cli();
  }
  if (!appExe) addWarning(`未检测到 T3 Code 桌面端（预期 ${path.join(T3_DIR, 'app')}）。可手动安装 T3 Code 到该目录后重跑。`);
  if (!cliExe) addWarning('未检测到 T3 CLI（t3.exe）。桌面端可用但命令行并行/冒烟测试不可用。');
  summary.t3AppExe = appExe;

  // 2) Runtime node
  const nodeExe = ensureRuntimeNode();
  log(`Node     : ${nodeExe}`);

  // 3) Detect agents
  const want = (id) => (args.only ? args.only.includes(id) : !args.skip.includes(id));
  const detected = {};

  if (want('zcode')) {
    const dir = detectZCode();
    if (dir) detected.zcode = { dir };
  }
  if (want('doubao')) {
    let exe = detectDoubao();
    if (!exe && args.installMissing && !args.dryRun) {
      log('[Doubao] Installing @bytedance/doubao-cli via npm ...');
      runCapture('npm.cmd', ['install', '-g', '@bytedance/doubao-cli'], { shell: true });
      exe = detectDoubao();
    }
    if (exe) detected.doubao = { exe };
  }
  if (want('workbuddy') || want('workbuddyai')) {
    const wbCn = want('workbuddy') ? detectWorkBuddy('cn') : null;
    const wbAi = want('workbuddyai') ? detectWorkBuddy('ai') : null;
    if (wbCn || wbAi) {
      // Both WorkBuddy editions need the standalone CodeBuddy ACP binary; auto-download if missing.
      let codebuddy = detectCodeBuddyExe();
      if (!codebuddy && !args.dryRun) {
        try {
          codebuddy = await downloadCodeBuddy();
        } catch (e) { addWarning('CodeBuddy 下载失败: ' + e.message); }
      }
      if (wbCn) detected.workbuddy = { ...wbCn, codebuddy, reuse: reuseWorkBuddyAuth('cn') };
      if (wbAi) detected.workbuddyai = { ...wbAi, codebuddy, reuse: reuseWorkBuddyAuth('ai') };
    }
  }
  if (want('teleagent')) {
    const ta = detectTeleAgent();
    if (ta) detected.teleagent = ta;
  }
  if (want('dsh')) {
    let dsh = detectDsh();
    if (!dsh && args.installMissing && !args.dryRun) {
      log('[DSH] Installing @deepseek-ai/dsh via npm ...');
      runCapture('npm.cmd', ['install', '-g', '@deepseek-ai/dsh'], { shell: true });
      dsh = detectDsh();
    }
    if (dsh) detected.dsh = dsh;
  }
  if (want('raccoon')) {
    const rc = detectRaccoon();
    if (rc) detected.raccoon = rc;
  }
  if (want('deveco')) {
    const exe = detectDevEco();
    if (exe) detected.deveco = { exe };
  }
  if (want('traecn')) {
    try {
      const r = await fetch('http://127.0.0.1:3425/v1/models', { signal: AbortSignal.timeout(2500), headers: { 'x-api-key': 'magpie', authorization: 'Bearer magpie' } });
      if (r.ok) {
        const j = await r.json();
        const tc = (Array.isArray(j.data) ? j.data : []).filter((m) => String(m?.id || '').startsWith('trae-cn/'));
        if (tc.length) detected.traecn = { magpie: true, models: tc.length };
      }
    } catch {}
  }
  if (want('antigravity')) {
    const existingAgy = detectAntigravityExistingAgy();
    const ideInstalled = detectAntigravityIde();
    let agyExe = existingAgy;
    const shouldFetchAgy = !agyExe && args.downloadAgy && !args.dryRun
      && (ideInstalled || args.installMissing || (args.only && args.only.includes('antigravity')));
    if (shouldFetchAgy) {
      try { agyExe = await downloadAntigravityAgy(); }
      catch (e) { addWarning('Antigravity agy.exe 自动下载失败（可手动下载官方 ACP CLI 后用环境变量 ANTIGRAVITY_ACP_EXE 指定路径）: ' + e.message); }
    }
    if (agyExe) detected.antigravity = { agyExe };
    else addWarning(`Antigravity：已找到 ${ideInstalled ? '桌面 IDE（不含 agy.exe ACP CLI）' : '部分配置'}，但未找到 agy.exe。可加 --install-missing 或 --only antigravity 自动下载官方 ACP CLI，或手动下载后用环境变量 ANTIGRAVITY_ACP_EXE 指定。`);
  }
  if (want('phanthy')) {
    const exe = detectPhanthy();
    const appExe = detectPhanthyApp();
    const py = (appExe || exe) ? detectPython(args.installMissing) : null;
    if (exe || appExe) {
      detected.phanthy = { exe, appExe, python: py && py.hasUia ? py.exe : null };
      if (appExe && py && !py.hasUia) addWarning('PhanthyWork：已找到桌面端但 Python 缺少 uiautomation（加 --install-missing 自动安装，或执行 pip install uiautomation）。将回退到 phanthy-codeo.exe CLI 方案（免费号会返回 402）。');
      if (!py) addWarning('PhanthyWork：未找到 Python 3，无法使用桌面 UI 桥（phanthy-ui-acp.py）；将回退到 CLI 方案。');
      if (appExe && py && py.hasUia) addWarning('PhanthyWork：默认走桌面 UI 桥（phanthy-ui-acp.py，输入框 + 工作区识别，仅纯前端任务委派）。属于受限客户端：单账号、低频、人工在场，不并发不多开。');
    }
  }
  if (want('scnet')) {
    const sc = detectScnet();
    if (sc && sc.exe) {
      detected.scnet = sc;
      if (!sc.modelsReady) addWarning('SCnet：尚未找到 ~/.sclaw/agent/models.json，请先启动并登录「计算服务」客户端一次以生成模型列表。');
      addWarning('SCnet：桥接器本身已就绪，但推理需要 SCnet 账户有可用余额/额度（免费 0 余额会返回 402 Insufficient Balance，桥接器会在对话中提示充值）。');
    } else if (sc) {
      addWarning('SCnet：找到 SCnet 配置（~/.sclaw）但未找到「计算服务.exe」；请安装 SCnet 客户端或用环境变量 SCNET_APP_EXE 指定可执行文件路径，已跳过该 Provider。');
    }
  }
  if (want('grok')) {
    const gr = detectGrok();
    if (gr) {
      detected.grok = gr;
      addWarning('Grok：接入使用官方 `grok agent stdio` ACP；推理需能访问 auth.x.ai（外网代理可用）且 OAuth 登录未过期。过期时请通过 Login-Grok.cmd 或设置 HTTPS_PROXY 后重登。');
    }
  }
  if (want('zhipu')) {
    const zp = detectZhipu();
    if (zp) {
      detected.zhipu = zp;
      addWarning('智谱清言：走桌面 UI 桥（bridges/zhipu-ui-acp.mjs，CDP 驱动官方桌面端，复用本机 C 端登录态；原生 UI 模型 GLM-5.3-Flash / GLM-5.3 / GLM-5.4，另自动加载 magpie 网关全部模型走 HTTP 直调）。属于 R 类受限客户端：只做纯前端任务委派，单账号、不并发、人工在场；桥接器会以 --remote-debugging-port=9333 启动桌面端——若智谱清言已由用户手动打开，请先完全退出再让桥接器启动。');
    }
  }
  if (want('traecnui')) {
    const td = detectTraeCnDesktop();
    if (td) {
      detected.traecnui = td;
      addWarning('Trae CN 桌面端：走桌面 SOLO UI 桥（bridges/traecn-ui-acp.mjs，CDP 驱动官方桌面端，--remote-debugging-port=9334，复用本机 Trae CN 登录态；模型列表从界面动态读取，受限模型需会员）。属于 R 类受限客户端：单窗口串行、人工在场；首次需在 Trae CN 窗口登录；若 Trae CN 已手动打开（无调试端口），请先完全退出再让桥接器拉起。');
    }
  }

  // 3.5) 登录态复用检查：先看 T3 探测缓存（ready=已复用），再看本机已有凭据文件；都没有才标「需用户登录」
  const loginStatus = {};
  const localCredChecks = {
    zcode: () => [[path.join(APPDATA, 'ZCode'), 'ZCode 桌面版登录数据'], [path.join(APPDATA, 'chatglm'), 'ChatGLM 登录数据']],
    doubao: () => [[path.join(LOCALAPPDATA, 'doubao_cli', 'doubao-cli-pc-login'), '豆包 CLI 本机登录目录']],
    teleagent: () => [
      [path.join(HOME, '.local', 'share', 'TeleAgent', 'current-owner.json'), 'TeleAgent 本机账号'],
      [path.join(T3_DIR, 'providers', 'teleagent', '.oscrypt-key'), 'TeleAgent 解密密钥'],
    ],
    dsh: () => [[path.join(HOME, '.dsh', '.credentials.yaml'), 'DSH 凭据'], [path.join(HOME, '.dsh', '.env'), 'DSH 环境凭据']],
    raccoon: () => [[path.join(HOME, '.box-agent', 'config', 'auth.json'), '小浣熊登录态']],
    grok: () => [[path.join((detected.grok && detected.grok.grokHome) || path.join(HOME, '.grok'), 'auth.json'), 'Grok OAuth 凭据']],
    scnet: () => [[path.join(HOME, '.sclaw', 'agent', 'auth.json'), 'SCnet 登录态'], [path.join(HOME, '.sclaw', 'agent', 'scnet-credentials'), 'SCnet 凭据']],
    phanthy: () => [[path.join(HOME, '.phanthy-code', '.credentials.json'), 'Phanthy 凭据'], [path.join(HOME, '.phanthy-code', 'desktop'), 'PhanthyWork 桌面端数据']],
    antigravity: () => [[path.join(HOME, '.gemini', 'antigravity'), 'Antigravity 登录数据'], [path.join(HOME, '.gemini', 'antigravity-cli'), 'Antigravity CLI 数据']],
  };
  for (const id of ALL_PROVIDERS) {
    if (!detected[id]) continue;
    const cache = readCacheStatus(id);
    let info;
    if (id === 'deveco') {
      if (cache && cache.status === 'ready') info = { state: 'reused', evidence: 'T3 探测 status=ready（已登录华为 ID，deploy 保留 enabled 现状）' };
      else info = { state: 'optional', evidence: '默认停用（首次接入 enabled:false），需要时双击 Login-DevEco.cmd 登录华为 ID 并改 enabled=true' };
    } else if (id === 'traecnui') {
      const ud = detected.traecnui.userData;
      if (cache && cache.status === 'ready') info = { state: 'reused', evidence: 'T3 探测 status=ready（已复用本机 Trae CN 桌面端登录态）' };
      else if (ud && exists(path.join(ud, 'Local Storage'))) info = { state: 'reused', evidence: `复用 Trae CN 桌面端数据（${ud}；需在 Trae CN 窗口保持登录）` };
      else info = { state: 'need-login', evidence: '未找到 Trae CN 桌面端登录数据（%APPDATA%\\Trae CN），请先打开桌面端登录' };
    } else if (id === 'zhipu') {
      const evd = zhipuLoginEvidence(detected.zhipu.userData);
      if (cache && cache.status === 'ready') info = { state: 'reused', evidence: `T3 探测 status=ready（${evd.evidence}）` };
      else if (evd.reused) info = { state: 'reused', evidence: evd.evidence + '（待 T3 启动确认）' };
      else info = { state: 'need-login', evidence: evd.evidence };
    } else if (id === 'workbuddy' || id === 'workbuddyai') {
      const r = detected[id].reuse || { reused: false, evidence: '' };
      if (cache && cache.status === 'ready') info = { state: 'reused', evidence: `T3 探测 status=ready（${r.evidence || '已复用登录态'}）` };
      else if (r.reused) info = { state: 'reused', evidence: r.evidence + '（待 T3 启动确认）' };
      else info = { state: 'need-login', evidence: '本机未找到可复用的 WorkBuddy 登录态' };
    } else if (cache && cache.status === 'ready') {
      info = { state: 'reused', evidence: 'T3 探测 status=ready（已复用本机登录态）' };
    } else if (cache && ['warning', 'unauthenticated', 'error'].includes(cache.status)) {
      const hit = (localCredChecks[id] ? localCredChecks[id]() : []).find(([p]) => exists(p));
      info = hit
        ? { state: 'need-login', evidence: `T3 探测 status=${cache.status}（本机有 ${hit[1]}，但未通过校验：需用户重登/授权，或检查余额/代理）` }
        : { state: 'need-login', evidence: `T3 探测 status=${cache.status}（本机未找到登录态）` };
    } else {
      const hit = (localCredChecks[id] ? localCredChecks[id]() : []).find(([p]) => exists(p));
      info = hit
        ? { state: 'reused', evidence: `复用本机已有登录态：${hit[1]}（待 T3 启动确认）` }
        : { state: 'need-login', evidence: '本机未找到已有登录态' };
    }
    loginStatus[id] = info;
    summary.providers[id] = summary.providers[id] || {};
    summary.providers[id].login = info;
  }

  // 4) TeleAgent kernel extraction + key extraction
  if (detected.teleagent) {
    const ta = detected.teleagent;
    const kernelDir = path.join(T3_DIR, 'providers', 'teleagent');
    const kernelExe = path.join(kernelDir, 'bin', 'TeleAgent.exe');
    if (!isFile(kernelExe) && ta.appDir && !args.dryRun) {
      const tgz = path.join(ta.appDir, 'resources', 'super-agent-code-win32-x64.tar.gz');
      if (isFile(tgz)) {
        ensureDir(kernelDir);
        log('[TeleAgent] Unpacking Go kernel from desktop resources ...');
        const tarExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
        const r = runCapture(tarExe, ['-xzf', tgz, '--strip-components=1', '-C', kernelDir]);
        if (!r.ok) addWarning('TeleAgent 内核解包失败: ' + (r.stderr || r.stdout));
      } else {
        addWarning('未找到 TeleAgent 内核压缩包，请确认已安装 TeleAgent 桌面版。');
      }
    }
    const keyFile = path.join(kernelDir, '.oscrypt-key');
    if (!isFile(keyFile) && !args.dryRun) {
      const pyCandidates = [
        whereExe('python'),
        path.join(ta.dataDir, 'runtimes', 'python', 'python.exe'),
        path.join(HOME, '.local', 'bin', 'python3.12.exe'),
      ].filter(Boolean);
      let ok = false;
      for (const py of pyCandidates) {
        if (!isFile(py)) continue;
        const r = runCapture(py, [path.join(__dirname, 'extract-teleagent-key.py'), '--teleagent-data', ta.dataDir, '--out', keyFile]);
        if (r.ok) { log('[TeleAgent] ' + (r.stdout.trim() || 'key extracted')); ok = true; break; }
        addWarning('TeleAgent key 提取尝试失败: ' + (r.stderr || r.stdout).trim().slice(0, 200));
      }
      if (!ok) addWarning('未能提取 TeleAgent 登录密钥（.oscrypt-key）。请先打开 TeleAgent 桌面版完成登录，然后重跑本脚本。');
    }
    if (isFile(keyFile)) summary.providers.teleagent = { ...summary.providers.teleagent, keyReady: true };
  }

  // 5) Render templates + assets
  const vars = {
    T3_DIR: toFwd(T3_DIR),
    HOME: toFwd(HOME),
    USER,
    ZCODE_DIR: detected.zcode ? toFwd(detected.zcode.dir) : '',
    RACCOON_DIR: detected.raccoon ? toFwd(detected.raccoon.dir) : '',
    BOX_HOME: detected.raccoon ? toFwd(detected.raccoon.boxHome) : '',
    OFFICE_RACCOON_DIR: detected.raccoon ? toFwd(detected.raccoon.officeDir) : '',
    DSH_BIN: detected.dsh ? toFwd(detected.dsh.bin) : '',
    DSH_HOME: detected.dsh ? toFwd(detected.dsh.home) : '',
    TELEAGENT_APP_DIR: detected.teleagent && detected.teleagent.appDir ? toFwd(detected.teleagent.appDir) : '',
    TELEAGENT_DATA_DIR: detected.teleagent ? toFwd(detected.teleagent.dataDir) : '',
    TELEAGENT_CONFIG_DIR: detected.teleagent ? toFwd(detected.teleagent.configDir) : '',
    TELEAGENT_CACHE_DIR: detected.teleagent ? toFwd(detected.teleagent.cacheDir) : '',
    DEVECO_EXE: detected.deveco ? toFwd(detected.deveco.exe) : '',
    DOUBAO_EXE: detected.doubao ? toFwd(detected.doubao.exe) : '',
    T3_APP_EXE: appExe ? toFwd(appExe) : toFwd(path.join(T3_DIR, 'app', 'T3 Code (Beta).exe')),
    T3_DIR_WIN: toWin(T3_DIR),
    NODE_EXE_WIN: toWin(nodeExe),
    DOUBAO_EXE_WIN: detected.doubao ? toWin(detected.doubao.exe) : '',
    DEVECO_EXE_WIN: detected.deveco ? toWin(detected.deveco.exe) : '',
    APPDATA_FWD: toFwd(APPDATA),
    ANTIGRAVITY_AGY_EXE: detected.antigravity ? toFwd(detected.antigravity.agyExe) : '',
    ANTIGRAVITY_AGY_EXE_WIN: detected.antigravity ? toWin(detected.antigravity.agyExe) : '',
    PHANTHY_EXE: detected.phanthy && detected.phanthy.exe ? toFwd(detected.phanthy.exe) : '',
    PHANTHY_EXE_WIN: detected.phanthy && detected.phanthy.exe ? toWin(detected.phanthy.exe) : '',
    PHANTHY_APP_EXE: detected.phanthy && detected.phanthy.appExe ? toFwd(detected.phanthy.appExe) : '',
    PHANTHY_APP_EXE_WIN: detected.phanthy && detected.phanthy.appExe ? toWin(detected.phanthy.appExe) : '',
    PYTHON_EXE: detected.phanthy && detected.phanthy.python ? toFwd(detected.phanthy.python) : '',
    T3_CLI_EXE_FWD: cliExe ? toFwd(cliExe) : toFwd(path.join(T3_DIR, 'bin', 't3.cmd')),
    T3_HOME_FWD: toFwd(T3_HOME),
    NODE_EXE_FWD: toFwd(nodeExe),
    GROK_EXE: detected.grok ? toFwd(detected.grok.exe) : '',
    GROK_EXE_WIN: detected.grok ? toWin(detected.grok.exe) : '',
    GROK_HOME: detected.grok ? toFwd(detected.grok.grokHome) : '',
    GROK_HOME_WIN: detected.grok ? toWin(detected.grok.grokHome) : '',
    SCNET_APP_EXE: detected.scnet && detected.scnet.exe ? toFwd(detected.scnet.exe) : '',
    ZHIPU_APP_EXE_FWD: detected.zhipu ? toFwd(detected.zhipu.exe) : '',
    ZHIPU_APP_EXE_WIN: detected.zhipu ? toWin(detected.zhipu.exe) : '',
    ZHIPU_USER_DATA_FWD: detected.zhipu ? toFwd(detected.zhipu.userData) : toFwd(path.join(APPDATA, 'ChatGLM')),
    ZHIPU_USER_DATA_WIN: detected.zhipu ? toWin(detected.zhipu.userData) : toWin(path.join(APPDATA, 'ChatGLM')),
    TRAECN_APP_EXE_FWD: detected.traecnui ? toFwd(detected.traecnui.exe) : '',
    TRAECN_USER_DATA_FWD: detected.traecnui ? toFwd(detected.traecnui.userData) : toFwd(path.join(APPDATA, 'Trae CN')),
  };

  // bridges & launchers
  // Agent Team 路由 Provider：出现在 T3 模型选择器里（team 全流程 / S / M / L 单档路由）
  writeRendered('team-router-acp.mjs', path.join(T3_DIR, 'bridges', 'team-router-acp.mjs'), vars);
  if (detected.zcode) writeRendered('zcode-acp.mjs', path.join(T3_DIR, 'bridges', 'zcode-acp.mjs'), vars);
  if (detected.teleagent) writeRendered('teleagent-acp.mjs', path.join(T3_DIR, 'bridges', 'teleagent-acp.mjs'), vars);
  if (detected.workbuddy || detected.workbuddyai) {
    writeRendered('codebuddy-edition-launcher.mjs', path.join(T3_DIR, 'providers', 'codebuddy-edition-launcher.mjs'), vars);
    writeRendered('codebuddy-edition-login.mjs', path.join(T3_DIR, 'bridges', 'codebuddy-edition-login.mjs'), vars);
  }
  if (detected.dsh) writeRendered('dsh-acp-launcher.mjs', path.join(T3_DIR, 'providers', 'dsh-acp-launcher.mjs'), vars);
  if (detected.raccoon) {
    writeRendered('raccoon-acp-launcher.mjs', path.join(T3_DIR, 'providers', 'raccoon-acp-launcher.mjs'), vars);
    writeRendered('raccoon-t3-mcp-proxy.mjs', path.join(T3_DIR, 'bridges', 'raccoon-t3-mcp-proxy.mjs'), vars);
  }
  if (detected.doubao) writeRendered('doubao-acp-proxy.mjs', path.join(T3_DIR, 'providers', 'doubao-acp-proxy.mjs'), vars);
  if (detected.deveco) writeRendered('deveco-acp-launcher.mjs', path.join(T3_DIR, 'providers', 'deveco-acp-launcher.mjs'), vars);
  if (detected.antigravity) writeRendered('antigravity-acp-launcher.mjs', path.join(T3_DIR, 'providers', 'antigravity-acp-launcher.mjs'), vars);
  if (detected.phanthy && detected.phanthy.exe) writeRendered('phanthy-acp-launcher.mjs', path.join(T3_DIR, 'providers', 'phanthy-acp-launcher.mjs'), vars);
  if (detected.phanthy && detected.phanthy.python && detected.phanthy.appExe) writeRendered('phanthy-ui-acp.py', path.join(T3_DIR, 'bridges', 'phanthy-ui-acp.py'), vars);
  if (detected.scnet) writeRendered('scnet-acp.mjs', path.join(T3_DIR, 'bridges', 'scnet-acp.mjs'), vars);
  if (detected.grok) writeRendered('grok-acp-launcher.mjs', path.join(T3_DIR, 'providers', 'grok-acp-launcher.mjs'), vars);
  if (detected.zhipu) {
    writeRendered('zhipu-md-reader.mjs', path.join(T3_DIR, 'bridges', 'plugins', 'zhipu-md-reader.mjs'), vars);
    writeRendered('zhipu-ui-acp.mjs', path.join(T3_DIR, 'bridges', 'zhipu-ui-acp.mjs'), vars);
  }
  if (detected.traecnui) {
    writeRendered('traecn-md-reader.mjs', path.join(T3_DIR, 'bridges', 'plugins', 'traecn-md-reader.mjs'), vars);
    writeRendered('traecn-ui-acp.mjs', path.join(T3_DIR, 'bridges', 'traecn-ui-acp.mjs'), vars);
  }
  if (detected.traecn) writeRendered('trae-cn-acp.mjs', path.join(T3_DIR, 'bridges', 'trae-cn-acp.mjs'), vars);
  if (appExe || args.dryRun) writeRendered('launch-t3-clean.mjs', path.join(T3_DIR, 'tools', 'launch-t3-clean.mjs'), vars);

  // durable workflows (tiered-delivery / quick-task) + model tier helper
  ensureDir(path.join(T3_HOME, 'workflows'));
  for (const wf of ['tiered-delivery.ts', 'quick-task.ts']) {
    const dst = path.join(T3_HOME, 'workflows', wf);
    if (!isFile(dst)) writeRendered(wf, dst, vars);
  }
  writeRendered('t3-model-tier.mjs', path.join(T3_DIR, 'tools', 't3-model-tier.mjs'), vars);
  writeRendered('t3-quota.mjs', path.join(T3_DIR, 'tools', 't3-quota.mjs'), vars);
  writeRendered('t3-fleet.mjs', path.join(T3_DIR, 'tools', 't3-fleet.mjs'), vars);
  // 配额（按请求次数）上限配置：不存在才创建，已有配置不覆盖
  if (!args.dryRun) {
    try {
      const quotaDir = path.join(T3_HOME, 'quota');
      const limitsFile = path.join(quotaDir, 'limits.json');
      ensureDir(quotaDir);
      if (!isFile(limitsFile)) {
        const providers = {};
        for (const id of ALL_PROVIDERS) providers[id] = { daily: 0, weekly: 0, monthly: 0 };
        const doc = {
          _readme: '按请求次数限制每个 Provider 的调用：daily=每日、weekly=每周(周一起)、monthly=每月上限；0 表示不限。仅 Agent Team 路由与工作流生效（模型选择器直选单个 Provider 不经过守卫）。改完即时生效。',
          default: { daily: 0, weekly: 0, monthly: 0 },
          providers,
        };
        fs.writeFileSync(limitsFile, JSON.stringify(doc, null, 2), 'utf8');
        summary.written.push(limitsFile);
      }
    } catch (e) {
      addWarning('配额 limits.json 初始化失败: ' + e.message);
    }
  }

  // product snapshots for WorkBuddy editions
  if (detected.workbuddy || detected.workbuddyai) {
    for (const f of ['workbuddy-cn-product.json', 'workbuddy-ai-product.json']) {
      const src = path.join(ASSET_DIR, f);
      const dst = path.join(T3_DIR, 'providers', 'profiles', f);
      if (isFile(src) && !args.dryRun) {
        ensureDir(path.dirname(dst));
        fs.copyFileSync(src, dst);
        summary.written.push(dst);
      }
    }
  }

  // profile dirs
  if (!args.dryRun) {
    for (const d of [
      'providers/profiles/workbuddy-cn', 'providers/profiles/workbuddy-ai',
      'providers/profiles/workbuddy-cn-home', 'providers/profiles/workbuddy-ai-home',
      'providers/profiles/teleagent/data', 'providers/profiles/teleagent/config', 'providers/profiles/teleagent/workspace',
      'providers/profiles/raccoon/workspace',
    ]) ensureDir(path.join(T3_DIR, d));
  }

  // 6) Login / start scripts
  if (detected.doubao) writeRendered('Login-Doubao.cmd.tpl', path.join(T3_DIR, 'Login-Doubao.cmd'), vars);
  if (detected.workbuddy) writeRendered('Login-WorkBuddy.cmd.tpl', path.join(T3_DIR, 'Login-WorkBuddy.cmd'), vars);
  if (detected.workbuddyai) writeRendered('Login-WorkBuddyAI.cmd.tpl', path.join(T3_DIR, 'Login-WorkBuddyAI.cmd'), vars);
  if (detected.deveco) writeRendered('Login-DevEco.cmd.tpl', path.join(T3_DIR, 'Login-DevEco.cmd'), vars);
  if (detected.antigravity) writeRendered('Login-Antigravity.cmd.tpl', path.join(T3_DIR, 'Login-Antigravity.cmd'), vars);
  if (detected.grok) writeRendered('Login-Grok.cmd.tpl', path.join(T3_DIR, 'Login-Grok.cmd'), vars);
  if (detected.zhipu) writeRendered('Login-Zhipu.cmd.tpl', path.join(T3_DIR, 'Login-Zhipu.cmd'), vars);
  writeRendered('Start-T3-Clean.cmd.tpl', path.join(T3_DIR, 'Start-T3-Clean.cmd'), vars);

  // 7) Build settings.json providerInstances
  const entries = {};
  const mkConfig = (commandPath, commandArgs, authMethodId = '') => ({
    source: 'local', agentId: '', commandPath: toFwd(commandPath), commandArgs: commandArgs.map(toFwd),
    authMethodId, distribution: 'auto', customModels: [],
  });
  const mkEntry = (id, config, enabled = true) => ({
    driver: 'acpRegistry', displayName: DISPLAY_NAMES[id], enabled, usageAccess: 'allowed', config,
  });

  if (detected.zcode) entries.zcode = mkEntry('zcode', mkConfig(nodeExe, [path.join(T3_DIR, 'bridges', 'zcode-acp.mjs')]));
  if (detected.doubao) entries.doubao = mkEntry('doubao', mkConfig(nodeExe, [path.join(T3_DIR, 'providers', 'doubao-acp-proxy.mjs')]));
  if (detected.workbuddy) entries.workbuddy = mkEntry('workbuddy', mkConfig(nodeExe, [path.join(T3_DIR, 'providers', 'codebuddy-edition-launcher.mjs'), 'cn'], 'internal'));
  if (detected.workbuddyai) entries.workbuddyai = mkEntry('workbuddyai', mkConfig(nodeExe, [path.join(T3_DIR, 'providers', 'codebuddy-edition-launcher.mjs'), 'ai'], 'external'));
  if (detected.teleagent) entries.teleagent = mkEntry('teleagent', mkConfig(nodeExe, [path.join(T3_DIR, 'bridges', 'teleagent-acp.mjs')]));
  if (detected.dsh) entries.dsh = mkEntry('dsh', mkConfig(nodeExe, [path.join(T3_DIR, 'providers', 'dsh-acp-launcher.mjs')]));
  if (detected.raccoon) entries.raccoon = mkEntry('raccoon', mkConfig(nodeExe, [path.join(T3_DIR, 'providers', 'raccoon-acp-launcher.mjs')]));
  if (detected.deveco) {
    let prevEnabled = false;
    try { prevEnabled = JSON.parse(fs.readFileSync(path.join(T3_HOME, 'userdata', 'settings.json'), 'utf8'))?.providerInstances?.deveco?.enabled === true; } catch {}
    entries.deveco = mkEntry('deveco', mkConfig(nodeExe, [path.join(T3_DIR, 'providers', 'deveco-acp-launcher.mjs')], 'opencode-login'), prevEnabled);
  }
  if (detected.antigravity) entries.antigravity = mkEntry('antigravity', mkConfig(nodeExe, [path.join(T3_DIR, 'providers', 'antigravity-acp-launcher.mjs')]));
  if (detected.phanthy) {
    const useUi = Boolean(detected.phanthy.python && detected.phanthy.appExe);
    if (useUi) entries.phanthy = mkEntry('phanthy', mkConfig(detected.phanthy.python, [path.join(T3_DIR, 'bridges', 'phanthy-ui-acp.py')]));
    else if (detected.phanthy.exe) entries.phanthy = mkEntry('phanthy', mkConfig(nodeExe, [path.join(T3_DIR, 'providers', 'phanthy-acp-launcher.mjs')]));
    else addWarning('PhanthyWork：仅找到桌面端但缺 Python/uiautomation，无法生成可用的 phanthy provider，已跳过。');
  }
  if (detected.scnet) entries.scnet = mkEntry('scnet', mkConfig(nodeExe, [path.join(T3_DIR, 'bridges', 'scnet-acp.mjs')]));
  if (detected.grok) entries.grok = mkEntry('grok', mkConfig(nodeExe, [path.join(T3_DIR, 'providers', 'grok-acp-launcher.mjs')]));
  if (detected.zhipu) entries.zhipu = mkEntry('zhipu', mkConfig(nodeExe, [path.join(T3_DIR, 'bridges', 'zhipu-ui-acp.mjs')]));
  if (detected.traecnui) entries.traecnui = mkEntry('traecnui', mkConfig(nodeExe, [path.join(T3_DIR, 'bridges', 'traecn-ui-acp.mjs')]));
  // traecn 默认停用（上游 magpie trae-cn/* 自 2026-12-26 起全量 429 U002，必失败；且 Trae CN 无 ACP 不能当 agent 用）
  // 仅在显式 --enable-traecn 时启用；上游恢复后加该参数重新部署或手动改 enabled=true
  if (detected.traecn) entries.traecn = mkEntry('traecn', mkConfig(nodeExe, [path.join(T3_DIR, 'bridges', 'trae-cn-acp.mjs')]), args.enableTraecn);
  if (detected.traecn && !args.enableTraecn) log('[traecn] 检测到 magpie trae-cn/* 模型，但该 provider 默认停用（enabled:false，上游 U002 不可用）；需要时加 --enable-traecn');
  // Agent Team 路由 Provider（不依赖检测，始终接入；运行时按降级链解析可用 Provider）
  entries.team = mkEntry('team', mkConfig(nodeExe, [path.join(T3_DIR, 'bridges', 'team-router-acp.mjs')]));

  const settingsPath = path.join(T3_HOME, 'userdata', 'settings.json');
  let settings = {};
  if (isFile(settingsPath)) {
    try { settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8')); } catch (e) { addWarning('现有 settings.json 解析失败，将备份后重写: ' + e.message); }
  }
  settings.providerInstances = { ...(settings.providerInstances || {}), ...entries };
  // 历史遗留：旧版本曾把 traecn 写成 enabled:true（或手工写入）；即使本机 magpie 已无 trae-cn/* 模型、未检测到 traecn，
  // 也默认强制停用，除非显式 --enable-traecn。
  if (!args.enableTraecn && settings.providerInstances.traecn && settings.providerInstances.traecn.enabled !== false) {
    settings.providerInstances.traecn.enabled = false;
    log('[traecn] 已将 settings.json 中既有 traecn provider 置为 enabled:false（上游 U002 不可用；需要时加 --enable-traecn）');
  }
  if (settings.workflowsEnabled === undefined) settings.workflowsEnabled = true;
  // 缺省层级：用本机实际可用的 Provider 填默认/兜底/文本生成模型（已配置但本机缺失的会被替换）
  {
    const have = new Set(Object.keys(entries));
    const pick = (tier, skip = []) => resolveChain(TIER_CHAINS[tier].chain.filter((c) => !skip.includes(c.instanceId)), have);
    const usable = (sel) => Boolean(sel && chainAvailable(sel.instanceId, have));
    if (!usable(settings.defaultModelSelection)) {
      const p = pick('M');
      if (p) {
        if (settings.defaultModelSelection) addWarning(`默认模型 ${settings.defaultModelSelection.instanceId}/${settings.defaultModelSelection.model} 在本机不可用，已切换为 ${p.instanceId}/${p.model}（M 档缺省链首选）。`);
        settings.defaultModelSelection = { instanceId: p.instanceId, model: p.model };
      }
    }
    if (!usable(settings.fallbackModelSelection)) {
      const p = pick('M', settings.defaultModelSelection ? [settings.defaultModelSelection.instanceId] : []);
      if (p) settings.fallbackModelSelection = { instanceId: p.instanceId, model: p.model };
    }
    if (!usable(settings.textGenerationModelSelection)) {
      const p = pick('L');
      if (p) settings.textGenerationModelSelection = { instanceId: p.instanceId, model: p.model };
    }
    if (settings.backgroundCompactionEnabled === undefined) settings.backgroundCompactionEnabled = true;
    if (settings.idleCompaction === undefined) settings.idleCompaction = 'onReturn';
    for (const tier of ['S', 'M', 'L']) {
      const p = pick(tier);
      if (p) summary.providers['tier_' + tier] = { resolved: `${p.instanceId}/${p.model}`, risk: p.risk };
    }
  }
  if (!args.dryRun) {
    ensureDir(path.dirname(settingsPath));
    if (isFile(settingsPath)) fs.copyFileSync(settingsPath, settingsPath + '.bak-' + Date.now());
    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2), 'utf8');
    summary.written.push(settingsPath);
  } else {
    log(`[dry-run] would merge providerInstances: ${Object.keys(entries).join(', ')} -> ${settingsPath}`);
  }

  // Raccoon (box-agent) ignores ACP session/new.mcpServers and only loads MCP servers from
  // ~/.box-agent/config/mcp.json; register a stable `t3-code` proxy entry there so raccoon agents
  // can call T3's delegation tools (orchestrator_capabilities / delegate_task / task_status).
  // The launcher writes per-thread bridge info to <T3_DIR>/home/raccoon-t3-mcp/box-<box-agent-pid>.json
  // and the proxy picks it up via process.ppid (box-agent pid); without it the proxy is an empty stub.
  if (detected.raccoon) {
    const mcpPath = path.join(detected.raccoon.boxHome, 'config', 'mcp.json');
    const t3McpEntry = {
      description: 'T3 Code delegation tools (delegate_task / orchestrator_capabilities / task_status) via raccoon-t3-mcp-proxy',
      command: toFwd(nodeExe),
      args: [toFwd(path.join(T3_DIR, 'bridges', 'raccoon-t3-mcp-proxy.mjs'))],
      alwaysLoad: true,
      disabled: false,
      connect_timeout: 30,
      execute_timeout: 600,
    };
    try {
      let doc = { mcpServers: {} };
      if (isFile(mcpPath)) {
        try { doc = JSON.parse(fs.readFileSync(mcpPath, 'utf8')) || { mcpServers: {} }; }
        catch { addWarning(`小浣熊 mcp.json 解析失败，已跳过 t3-code 委派入口注入: ${mcpPath}`); doc = null; }
      }
      if (doc) {
        if (!doc.mcpServers || typeof doc.mcpServers !== 'object') doc.mcpServers = {};
        const prev = JSON.stringify(doc.mcpServers['t3-code'] || null);
        doc.mcpServers['t3-code'] = t3McpEntry;
        if (prev !== JSON.stringify(t3McpEntry)) {
          if (args.dryRun) {
            log(`[dry-run] would upsert mcpServers['t3-code'] -> ${mcpPath}`);
          } else {
            ensureDir(path.dirname(mcpPath));
            if (isFile(mcpPath)) fs.copyFileSync(mcpPath, mcpPath + '.bak-' + Date.now());
            fs.writeFileSync(mcpPath, JSON.stringify(doc, null, 2), 'utf8');
            summary.written.push(mcpPath);
          }
        }
      }
    } catch (e) {
      addWarning(`小浣熊 mcp.json 注入 t3-code 委派入口失败: ${e.message}`);
    }
  }

  // summary of detected providers
  for (const id of ALL_PROVIDERS) {
    summary.providers[id] = summary.providers[id] || {};
    summary.providers[id].detected = Boolean(detected[id]);
    if (detected[id]) summary.providers[id].detail = detected[id];
  }

  // 8) Usage doc
  if (!args.dryRun) {
    const lines = [];
    lines.push('============================================================');
    lines.push('T3 Code 多 Agent 协作环境 — 部署说明（由 t3-agent-team-deploy 自动生成）');
    lines.push('============================================================');
    lines.push('');
    lines.push(`部署目录: ${T3_DIR}`);
    lines.push(`T3 数据目录 (T3CODE_HOME): ${T3_HOME}`);
    lines.push(`启动脚本: ${path.join(T3_DIR, 'Start-T3-Clean.cmd')}（双击即可，勿从沙箱 AI 终端直接裸跑 T3）`);
    lines.push('');
    lines.push('一、已接入的 Provider（T3 设置 providerInstances）');
    lines.push('------------------------------------------------------------');
    let idx = 1;
    for (const id of ALL_PROVIDERS) {
      if (!entries[id]) continue;
      const note = entries[id].enabled === false
        ? (id === 'traecn'
          ? '【已接入但停用（enabled:false；上游 trae-cn/* 429 U002 不可用，恢复后加 --enable-traecn 重新部署或手动改 enabled=true）】'
          : '【已接入但停用（enabled:false），需要时改 enabled=true】')
        : '【已启用】';
      lines.push(`${idx++}. ${DISPLAY_NAMES[id]}  —— Provider ID: ${id}  ${note}`);
    }
    if (entries.team) {
      lines.push(`${idx++}. ${DISPLAY_NAMES.team}  —— Provider ID: team  【已启用·路由】在 T3 模型选择器里直接选：team=全流程(S→M→S→L)，S/M/L=单档自动降级路由`);
    }
    lines.push('');
    lines.push('二、登录态复用与首次登录 / 账号说明');
    lines.push('------------------------------------------------------------');
    lines.push('  原则：优先自动复用本机已有登录态（桌面版登录 / 本机凭据 / T3 探测 status=ready）；只有标 [需用户登录] 的才需要用户手动登录。');
    {
      const reusedIds = ALL_PROVIDERS.filter((id) => detected[id] && loginStatus[id] && loginStatus[id].state === 'reused');
      const needIds = ALL_PROVIDERS.filter((id) => detected[id] && loginStatus[id] && loginStatus[id].state === 'need-login');
      if (reusedIds.length) {
        lines.push('  [已复用本机登录态，无需操作]');
        for (const id of reusedIds) lines.push(`    - ${id}：${loginStatus[id].evidence}`);
      }
      if (needIds.length) {
        lines.push('  [需用户登录/授权]（先确认复用失败原因，再让用户按下方方式登录）');
        for (const id of needIds) lines.push(`    - ${id}：${loginStatus[id].evidence}`);
      } else {
        lines.push('  [需用户登录/授权] 无（全部已复用本机登录态）');
      }
    }
    lines.push('');
    lines.push('  各 Provider 登录方式（仅 [需用户登录] 的按此操作）：');
    if (detected.doubao) lines.push('- 豆包 Doubao：双击 Login-Doubao.cmd，用豆包 App 或飞书 App 扫码（不要用微信）。');
    if (detected.workbuddy) lines.push('- WorkBuddy (国内版)：双击 Login-WorkBuddy.cmd，浏览器完成 workbuddy.cn 登录。');
    if (detected.workbuddyai) lines.push('- WorkBuddy AI (国际版)：双击 Login-WorkBuddyAI.cmd，浏览器完成 workbuddy.ai 登录。');
    if (detected.zcode) lines.push('- ZCode：使用 ZCode 桌面版已登录的 GLM 额度，无需额外操作。');
    if (detected.teleagent) lines.push('- TeleAgent (星辰)：复用 TeleAgent 桌面版已登录账号（自动解密本地 token），无需重新登录；token 过期时打开桌面版重登即可。');
    if (detected.dsh) lines.push('- DeepSeek Harness (dsh)：复用本机 DSH 桌面版/CLI 的登录态（DSH_HOME），默认模型已自动切到可用渠道。');
    if (detected.raccoon) lines.push('- 商汤小浣熊 (Raccoon)：复用桌面版登录态；若提示 403 账号无权访问，请在桌面版重新登录/换号后重启 T3。');
    if (detected.deveco) lines.push('- DevEco Code：经 providers/deveco-acp-launcher.mjs 启动（剥掉 DEEPSEEK_*/OPENAI_* 第三方中转环境变量，只用华为 ID 官方模型 deveco/DeepSeek-V4.1-Flash-1214，避免中转无渠道时线程静默失败）；已登录（cache ready）则直接可用；未登录时双击 Login-DevEco.cmd 登录华为 ID 并把 settings.json 中 deveco.enabled 改为 true（deploy 会保留已启用状态，不会重置为停用）。');
    if (detected.antigravity) lines.push('- Antigravity (Google)：需先能访问 Google OAuth（外网代理有效），双击 Login-Antigravity.cmd 完成 agy 登录（或在 T3 里点 Continue with Google）。未登录时状态为 warning/unauthenticated。');
    if (detected.phanthy) {
      const ui = detected.phanthy.python && detected.phanthy.appExe;
      lines.push(ui
        ? '- PhanthyWork (Phanthy)：走桌面 UI 桥 bridges/phanthy-ui-acp.py（Python + uiautomation，输入框 + 工作区识别，仅纯前端任务委派：只给任务、读回复，不改配置、不并发）。需保持 PhanthyWork 桌面端已登录；属于受限客户端，单账号、低频、人工在场。'
        : '- PhanthyWork (Phanthy)：走官方 phanthy-codeo.exe acp，模型下拉 21 个模型。注意：Phanthy 免费账号不支持 CLI（发消息会返回 402 missing_or_expired_plan），需升级 Phanthy 付费套餐后可用。');
    }
    if (detected.scnet) lines.push('- SCnet (超算互联网)：通过本地命名管道桥接「计算服务」客户端（客户端未运行时会自动拉起），下拉 31 个模型（SCNet-Max / GLM-5.4 / Kimi-K3.1-Pro 等）。推理需 SCnet 账户余额充足；0 余额会返回 402 Insufficient Balance，请在 SCnet 客户端充值或领额度。桥接会自动清理对应会话，不堆积测试记录。');
    if (detected.grok) lines.push('- Grok (xAI Build)：走官方 `grok agent stdio`，默认 grok-4.6（可选 grok-4.5），T3 显示为 ready。注意：推理需能访问 auth.x.ai（外网代理有效）且 OAuth 未过期；若长时间无响应或鉴权失败，先保证代理可用再运行 Login-Grok.cmd 登录，或在包装器中设置 GROK_PROXY_URL 环境变量。');
    if (detected.traecn) lines.push('- Trae CN (magpie)：只是 Trae CN 的模型通道（bridges/trae-cn-acp.mjs 直连 magpie trae-cn/*），不是 Trae CN agent（Trae CN 为 VSCode 系 IDE，无 ACP/headless CLI）；上游自 2026-12-26 起全量 429 U002 不可用，故默认停用（enabled:false）；上游恢复后加 --enable-traecn 重新部署或手动把 settings.json 中 traecn.enabled 改 true。');
    if (detected.zhipu) lines.push('- 智谱清言 (Zhipu)：走桌面 UI 桥 bridges/zhipu-ui-acp.mjs（CDP 驱动官方桌面端 agentmore.chatglm.cn，复用本机 C 端登录态；原生 UI 模型 GLM-5.3-Flash / GLM-5.3 / GLM-5.4，另自动加载 magpie 网关全部模型走 HTTP 直调）。桥接器会自动以 --remote-debugging-port=9333 启动桌面端；若已有未开调试端口的智谱清言在运行，桥接器会自动结束旧实例并带端口重启。未登录或客户端窗口整片空白时，双击 Login-Zhipu.cmd（自动清理 ELECTRON_RUN_AS_NODE 等干扰变量、重置启动哨兵的 inprocess/safe 白屏降级模式并以 9333 启动），扫码/手机号登录后直接保持客户端运行即可。属于 R 类受限客户端：只做纯前端任务委派，单账号、不并发、人工在场。');
    if (detected.traecnui) lines.push('- Trae CN (桌面端 SOLO)：走桌面 UI 桥 bridges/traecn-ui-acp.mjs（CDP 驱动官方桌面端 Trae CN.exe --remote-debugging-port=9334，复用本机 Trae CN 登录态；模型列表从 SOLO 界面动态读取，含「模型管理/添加模型」里通过服务商（供应商）添加的自定义模型，受限模型需会员解锁）。桥接器会自动拉起桌面端；若已有未开调试端口的 Trae CN 在运行，桥接器会自动结束旧实例并带端口重启。未登录时先在 Trae CN 窗口登录账号。属于 R 类受限客户端：单窗口串行、人工在场。');
    lines.push('');
    lines.push('三、命令行并行 / 冒烟测试（需要 T3 桌面端已运行）');
    lines.push('------------------------------------------------------------');
    lines.push(`  $env:T3CODE_HOME = "${T3_HOME}"`);
    lines.push(`  ${cliExe ? toWin(cliExe) : 't3'} project add "D:\\你的项目"`);
    lines.push(`  ${cliExe ? toWin(cliExe) : 't3'} thread start "D:\\你的项目" "任务说明" --provider zcode --worktree main --branch task-zcode --wait`);
    lines.push(`  ${cliExe ? toWin(cliExe) : 't3'} thread list / t3 thread show <id> / t3 thread send <id> "追加指令" --wait`);
    lines.push('');
    lines.push('四、模型分级与工作流（S 规划 / M 执行 / L 简单与压缩）');
    lines.push('------------------------------------------------------------');
    lines.push('  - 定义文件：' + path.join(T3_HOME, 'workflows', 'tiered-delivery.ts') + '、quick-task.ts（T3 启动/热加载时注册）');
    lines.push('  - 助手脚本：node ' + path.join(T3_DIR, 'tools', 't3-model-tier.mjs') + ' show|plan|resolve|use|compact|workflow');
    lines.push('  - 配额（按请求次数，仅 Agent Team 路由 + 工作流生效）：node ' + path.join(T3_DIR, 'tools', 't3-quota.mjs') + ' show | set <provider> --daily N [--weekly N] [--monthly N] | reset [provider|all]；配置 ' + path.join(T3_HOME, 'quota', 'limits.json') + '（0=不限）。超限的 Provider 在解析档位时自动跳过并降级到链上下一个；全链超限报错，可加 --ignore-quota 临时绕过（路由侧 TEAM_ROUTER_IGNORE_QUOTA=1）。');
    lines.push('  - 模型选择器直选路由：Provider「Agent Team (路由)」(id: team) 提供 7 个模型——team（全流程 S 规划→M 执行→S 复核→L 汇总）、S、M、L（单档路由，按降级链自动解析本机可用 Provider）、L-restricted（L 档末尾允许 R 类 zhipu/phanthy 兜底）、phanthy（显式走 PhanthyWork 桌面 UI 桥，R 类仅纯前端）、zhipu（显式走智谱清言桌面 UI 桥，R 类仅纯前端）；在 T3 新建线程的模型选择器里直接选即可。team 全流程默认不含受限项，可设环境变量 TEAM_ROUTER_ALLOW_RESTRICTED=1 允许 R 类兜底。');
    lines.push('  - 默认/兜底/文本生成模型由「缺省层级链」按本机实际可用的 Provider 自动填入 settings.json（见第八节）；已配置但本机缺失的会自动换下一个。');
    lines.push('  - 建议 settings.json 全局键（缺省时自动补）：');
    lines.push('      "defaultModelSelection": { "instanceId": "<M 档链首选>", "model": "<对应 model>" }');
    lines.push('      "fallbackModelSelection": { "instanceId": "<M 档链次选>", "model": "<对应 model>" }');
    lines.push('      "textGenerationModelSelection": { "instanceId": "<L 档链首选>", "model": "<对应 model>" }');
    lines.push('      "backgroundCompactionEnabled": true, "idleCompaction": "onReturn", "workflowsEnabled": true');
    lines.push('  - 模型 slug 因账号/版本而异，先跑 show / plan 核对；工作流里的 TIERS 可按实际可用模型修改。');
    lines.push('  - 触发：t3 workflow start tiered-delivery --key <唯一key> --input "{\\"project\\":\\"<主控机项目路径>\\",\\"task\\":\\"...\\"}"（或用 t3-model-tier.mjs workflow 自动带入解析后的档位模型）');
    lines.push('  - 压缩上下文：先把线程切到 L 档（t3-model-tier.mjs compact <threadId>），压缩后再切回。');
    lines.push('');
    lines.push('五、技能（Skill）机制');
    lines.push('------------------------------------------------------------');
    lines.push('  - T3 自身扫描：<HOME>/.cursor/skills、<HOME>/.agents/skills、<HOME>/.codex/skills、<HOME>/.claude/skills（用户级）+ 项目内同名 4 个目录 + <HOME>/.cursor/skills-cursor（系统级）；子目录需含 SKILL.md。');
    lines.push('  - 输入框：$ 插入「$技能名 」（Provider 原生识别）；: 读取 SKILL.md 全文插入草稿（任何 Provider 通用）；/skill:name 走 Provider 原生投递。');
    lines.push('  - 项目级落点 .qoder/.zcode/.workbuddy/.dsh 不在 T3 扫描列表内，只对各自 CLI 生效；要让 T3 全 Provider 可见，需挂到项目 .claude/skills 或 .agents/skills。');
    lines.push('  - 各 Provider 技能池各自独立（doubao≈~/.agents/skills、zcode≈~/.zcode/skills、dsh≈~/.dsh/skills、raccoon≈~/.box-agent/skills、phanthy≈~/.phanthy-code/skills；内置 claudeAgent 的 ~/.claude/skills 已不参与分档）。');
    lines.push('');
    lines.push('六、多机协作：主控机选择与任务搭建');
    lines.push('------------------------------------------------------------');
    lines.push('  1) 委派前必须问用户：每个任务由哪台电脑作为主控机？（本机 / 已 link 的远端环境，见 t3 environment list）');
    lines.push('  2) 主控机是远端时先确认 status=reachable；不可达先让用户启动远端 T3（桌面端或 t3 serve --tailscale-serve --tailscale-serve-port 10443）。');
    lines.push('  3) 任务搭建：建项目/线程/工作流 → 指定环境（远端在 T3 界面切换环境；project 填远端路径）→ 分支 → 验证 → 清场。');
    lines.push('  3.5) 远端直选 Agent Team 路由：每台电脑（含远端执行机）部署后模型选择器里都有「Agent Team (路由)」(provider id: team)。主控机在 T3 界面把环境切到远端 → 新建线程 → 模型选择器选 Agent Team (路由) → 模型选 team（全流程 S→M→S→L）、S/M/L（单档）、L-restricted（允许 R 类 zhipu/phanthy 兜底）、phanthy / zhipu（显式 R 类纯前端），路由会在远端本机解析它的降级链并执行，输出落在该远端线程里。');
    lines.push('  4) 远端成果走 Git 分支 push，本机（或指定合并点）review 合并，不跨机直改别人目录。');
    lines.push('');
    lines.push('七、风控与委派边界（严格受限客户端只做纯前端任务委派）');
    lines.push('------------------------------------------------------------');
    lines.push('  - 官方直连通道（单账号、官方 CLI/API）：可常规委派（规划/编码/测试/长任务）。');
    lines.push('  - 严格受限客户端（PhanthyWork / 智谱清言 等桌面 UI 桥，以及平台侧风控严格的 C 端账号）：只做纯前端任务委派——仅经界面输入框 + 工作区识别派任务、读回复；不改配置/数据库/内部接口，不并发、不多开、不批量、不高频，单账号固定，人工在场，出现风控/验证码提示立即停止。');
    lines.push('  - 第三方中转（自定义 ANTHROPIC_BASE_URL 等）：不当作官方通道，注意 key 失效与数据合规；claudeAgent 已退出队伍（没有 opus 第三方中转）。');
    lines.push('  - 铁律：一平台一账号；不批量注册；不逆向签名；不把同一账号分给多机并发；额度优先官方 API Key/订阅。');
    lines.push('');
    lines.push('八、缺省 Agent 的应对层级（降级链：缺谁就自动换下一个）');
    lines.push('------------------------------------------------------------');
    lines.push('  风险标记：A=官方直连（可常规委派）  B=受限客户端（只做纯前端任务委派）  R=桌面UI桥（受限+人工在场）');
    lines.push('  说明：claudeAgent 已退出队伍（无 opus 第三方中转）；magpie 网关模型只在 zcode 内考虑（zcode-default 背后走 magpie，不单列为独立 Provider）。');
    for (const tier of ['S', 'M', 'L']) {
      const t = TIER_CHAINS[tier];
      const have = new Set(Object.keys(entries));
      lines.push(`  ${t.label}`);
      t.chain.forEach((c, i) => {
        const ok = chainAvailable(c.instanceId, have) ? '[本机可用]' : '[本机缺失]';
        lines.push(`    ${i + 1}. ${c.instanceId}/${c.model}  (${c.risk}${c.restricted ? '，仅手动允许时使用' : ''})  ${ok}`);
      });
      const p = resolveChain(t.chain, have);
      lines.push(`    => 本机解析结果: ${p ? p.instanceId + '/' + p.model : '无（请至少接入一个 Provider）'}`);
    }
    lines.push('');
    lines.push('  使用：node ' + path.join(T3_DIR, 'tools', 't3-model-tier.mjs') + ' plan 查看本机三档解析结果；resolve <S|M|L> 输出单个档位。');
    lines.push('  规则：');
    lines.push('    1) 档位解析只选「已接入且启用 + 缓存状态 ready + 模型列表含该 slug」的 Provider；T3 未启动无缓存时按已接入判定。');
    lines.push('    2) 受限客户端（B/R）排在官方通道之后：本机有 A 类官方通道时，S/M 档不会自动落到 B 类；B/R 仅作兜底且只做纯前端任务委派。');
    lines.push('    3) 缺 PhanthyWork / 智谱清言：不做纯前端 UI 委派（该能力跳过），其余流程不受影响；缺 grok / scnet / raccoon / antigravity / deveco 只少一个通道，团队照常。');
    lines.push('    4) 只剩一个 Agent：S/M/L 三档全部落到它，用它的可用模型挑最强/最省；若只剩受限客户端，则只接纯前端任务，编码/测试类任务改人工或补接官方通道。');
    lines.push('    5) 某 Provider 临时不可用（key 过期 / 未登录 / 402 余额不足）：解析器会跳过它；已开的线程可在 T3 里用 t3-model-tier.mjs use 切到解析后的可用模型继续。');
    lines.push('');
    fs.writeFileSync(path.join(T3_DIR, '多Agent使用说明.txt'), '\uFEFF' + lines.join('\r\n') + '\r\n', 'utf8');
    summary.written.push(path.join(T3_DIR, '多Agent使用说明.txt'));
  }

  // 9) setx T3CODE_HOME
  if (args.setEnv && !args.dryRun) {
    const r = runCapture('setx', ['T3CODE_HOME', T3_HOME]);
    if (!r.ok) addWarning('setx T3CODE_HOME 失败（可手动设置用户环境变量）');
  }

  // 10) Launch + verify
  if (args.launch && !args.dryRun) {
    const launchScript = path.join(T3_DIR, 'tools', 'launch-t3-clean.mjs');
    if (isFile(launchScript) && !detectRunningT3()) {
      log('[T3] Launching T3 Code cleanly...');
      const child = spawn(nodeExe, [launchScript], { cwd: T3_DIR, detached: true, stdio: 'ignore', windowsHide: false });
      child.unref();
      await new Promise((r) => setTimeout(r, 10000));
    }
  }

  if (args.verify && !args.dryRun) {
    await verifyProviders(entries);
  }

  if (args.smokeTest && !args.dryRun) {
    await runSmokeTests(entries, cliExe);
  }

  // Final report
  log('');
  log('== Summary ==');
  for (const id of ALL_PROVIDERS) {
    const d = detected[id];
    const state = d ? 'detected' : (want(id) ? 'not found (skipped)' : 'excluded');
    log(`  ${id.padEnd(12)} ${state}`);
  }
  for (const tier of ['S', 'M', 'L']) {
    const r = summary.providers['tier_' + tier];
    log(`  tier ${tier.padEnd(7)} ${r ? `${r.resolved} (risk ${r.risk})` : '未解析（无可用 Provider）'}`);
  }
  {
    const tc = readCacheStatus('team');
    log(`  team router  ${tc ? tc.status : '未探测（启动 T3 后自动生成 caches/team.json）'}  [模型选择器: Agent Team (路由) → team / S / M / L / L-restricted / phanthy / zhipu]`);
  }
  {
    const reused = ALL_PROVIDERS.filter((id) => summary.providers[id] && summary.providers[id].login && summary.providers[id].login.state === 'reused');
    const need = ALL_PROVIDERS.filter((id) => summary.providers[id] && summary.providers[id].login && summary.providers[id].login.state === 'need-login');
    if (reused.length) log(`  login reused: ${reused.join(', ')}`);
    if (need.length) log(`  need login  : ${need.join(', ')}`);
  }
  log(`  files written: ${summary.written.length}`);
  if (summary.warnings.length) {
    log('  warnings:');
    for (const w of summary.warnings) log('    - ' + w);
  }
  if (args.json) console.log(JSON.stringify(summary, null, 2));
}

function detectRunningT3() {
  try {
    const rt = path.join(T3_HOME, 'userdata', 'server-runtime.json');
    if (!isFile(rt)) return false;
    const info = JSON.parse(fs.readFileSync(rt, 'utf8'));
    if (!info.pid) return false;
    process.kill(info.pid, 0);
    return true;
  } catch { return false; }
}

async function verifyProviders(entries) {
  const ids = Object.keys(entries).filter((id) => entries[id].enabled);
  if (!ids.length) return;
  log('');
  log('[verify] Checking T3 provider readiness caches...');
  const start = Date.now();
  const cacheDir = path.join(T3_HOME, 'caches');
  const pending = new Set(ids);
  const results = {};
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline && pending.size) {
    for (const id of [...pending]) {
      const f = path.join(cacheDir, `${id}.json`);
      if (!isFile(f)) continue;
      try {
        const j = JSON.parse(fs.readFileSync(f, 'utf8'));
        if (j && j.instanceId === id && j.checkedAt && Date.parse(j.checkedAt) >= start - 3000) {
          results[id] = { status: j.status, models: (j.models || []).length, version: j.version || null };
          pending.delete(id);
        }
      } catch {}
    }
    if (pending.size) await new Promise((r) => setTimeout(r, 1500));
  }
  for (const id of ids) {
    if (results[id]) {
      log(`  [ok] ${id.padEnd(12)} status=${results[id].status} models=${results[id].models}`);
    } else {
      const cached = path.join(cacheDir, `${id}.json`);
      const hint = detectRunningT3() ? 'T3 正在运行但尚未完成探测（可稍等或重启 T3）' : 'T3 当前未运行；启动后会自动探测';
      log(`  [--] ${id.padEnd(12)} 未获得新状态缓存（${hint}）`);
      if (isFile(cached)) {
        try {
          const j = JSON.parse(fs.readFileSync(cached, 'utf8'));
          log(`       last cached: status=${j.status} models=${(j.models || []).length} checkedAt=${j.checkedAt}`);
        } catch {}
      }
    }
  }
}

async function runSmokeTests(entries, cliExe) {
  if (!cliExe || !isFile(cliExe)) { addWarning('无 t3 CLI，跳过 smoke test'); return; }
  log('');
  log('[smoke-test] Running real T3 thread smoke tests...');
  const env = { ...process.env, T3CODE_HOME: T3_HOME };
  const scratch = path.join(T3_DIR, 'providers', 'profiles', '_smoke-test');
  ensureDir(scratch);
  const add = runCapture(cliExe, ['project', 'add', scratch, '--title', 'DeploySmokeTest'], { env });
  const m = add.stdout.match(/Added project ([0-9a-f-]+)/i);
  if (!m) { addWarning('smoke test: project add failed: ' + (add.stderr || add.stdout)); return; }
  const pid = m[1];
  try {
    for (const id of Object.keys(entries).filter((x) => entries[x].enabled)) {
      const r = runCapture(cliExe, ['thread', 'start', pid, '请只回复四个字：接入成功', '--provider', id, '--title', `smoke-${id}`, '--wait', '--json'], { env, timeout: 180000 });
      const out = (r.stdout || '').trim();
      let parsed = null;
      try { parsed = JSON.parse(out.split(/\r?\n/).filter(Boolean).pop()); } catch {}
      if (parsed && parsed.status === 'completed') {
        log(`  [ok] ${id.padEnd(12)} reply=${JSON.stringify(parsed.reply)}`);
      } else {
        log(`  [!!] ${id.padEnd(12)} ${(out || r.stderr || '').slice(0, 200)}`);
      }
    }
  } finally {
    runCapture(cliExe, ['project', 'remove', pid, '--force'], { env });
    try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => {
  console.error('[deploy] FATAL:', e.stack || e.message || e);
  process.exit(1);
});
