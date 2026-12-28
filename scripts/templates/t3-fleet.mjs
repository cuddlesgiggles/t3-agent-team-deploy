#!/usr/bin/env node
// T3 多机任务委派助手（主控机专用）：两种任务模式
//   1) 本机任务（duodao 等只放主控机的项目）：`local` 子命令，只在本机 T3 启动/发送线程，绝不联系被控机。
//   2) 各机本地任务（主控机指挥各被控机完成各自本地任务）：`remote` / `fleet` 子命令，通过 peer-link MCP 在被控机本地起线程。
// 用法：
//   node t3-fleet.mjs status [--json]                         查看本机项目/线程 + 各被控机项目/线程（判断有没有真正调用）
//   node t3-fleet.mjs local --project <路径|项目id> --task "任务" [--title 标题] [--provider team --model team] [--no-wait]
//   node t3-fleet.mjs remote <目标名> --task "任务" [--project <被控机项目id>] [--provider zcode --model zcode-default] [--archive]
//   node t3-fleet.mjs fleet --manifest <tasks.json> [--archive]   并行给多个被控机各派本地任务
//   node t3-fleet.mjs targets                                   列出 fleet-targets.json 中的被控机
// 配置：<T3_HOME>/userdata/fleet-targets.json
//   { "ee71": { "label": "DESKTOP-EE71UU7", "url": "http://desktop-ee71uu7.taild2f1a4.ts.net:10443",
//               "tokenFile": "secrets/peer-link-xxx.bin", "t3Dir": "F:/T3Code" }, ... }
// 说明：
//   - 被控机任务通过 peer-link MCP（t3_thread_launch / t3_thread_wait / t3_thread_read / t3_thread_organize）下发；
//     peer-link 权限上限 auto；被控机默认只允许 scratch 或已注册项目，不会动主控机项目。
//   - 红线：duodao 任务一律走 `local`（主控机）；`remote`/`fleet` 若任务文本含 duodao 或指向主控机 duodao 项目会拒绝（除非 --force）。
//   - 被控机线程默认保留（便于在界面查看）；加 --archive 在完成后归档。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

process.removeAllListeners('warning');
process.on('warning', () => {});

const T3_EXE = process.env.T3_EXE || '{{T3_CLI_EXE_FWD}}';
const T3_HOME = process.env.T3_HOME || '{{T3_HOME_FWD}}';
const T3_DIR = '{{T3_DIR}}';
const TARGETS_FILE = process.env.FLEET_TARGETS || path.join(T3_HOME, 'userdata', 'fleet-targets.json');
const SECRET_DIR = path.join(T3_HOME, 'userdata');
const LOCAL_ONLY_HINT = /duodao/i;
const LOCAL_DUODAO_PROJECT_ID = 'debc3093-0c66-4a79-b973-a388827a6e3f';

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

function readTask(flags) {
  let task = flags.task || '';
  if (flags['task-file']) task = fs.readFileSync(flags['task-file'], 'utf8');
  if (!task) throw new Error('缺少 --task "任务文本" 或 --task-file 文件');
  return task.trim();
}

function loadTargets() {
  if (!fs.existsSync(TARGETS_FILE)) throw new Error(`未找到被控机配置 ${TARGETS_FILE}（可参考 SKILL.md 模板创建）`);
  return JSON.parse(fs.readFileSync(TARGETS_FILE, 'utf8'));
}

function getTarget(name) {
  const t = loadTargets();
  const key = Object.keys(t).find((k) => k.toLowerCase() === String(name).toLowerCase() || String(t[k].label || '').toLowerCase() === String(name).toLowerCase());
  if (!key) throw new Error(`未知被控机 ${name}，可选：${Object.keys(t).join(' / ')}`);
  return { key, ...t[key] };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- peer-link MCP 客户端 ----------
async function mcpClient(target) {
  const tokenPath = path.isAbsolute(target.tokenFile) ? target.tokenFile : path.join(SECRET_DIR, target.tokenFile);
  const token = fs.readFileSync(tokenPath, 'utf8').trim();
  const base = String(target.url).replace(/\/$/, '');
  let sessionId = null;
  async function rpc(method, params, isNotify = false) {
    const headers = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      authorization: 'Bearer ' + token,
    };
    if (sessionId) headers['mcp-session-id'] = sessionId;
    const body = isNotify ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: Math.floor(Math.random() * 1e9), method, params };
    const res = await fetch(base + '/mcp', { method: 'POST', headers, body: JSON.stringify(body) });
    const sid = res.headers.get('mcp-session-id');
    if (sid) sessionId = sid;
    const text = await res.text();
    if (!text.trim()) return null;
    const payloads = [];
    if (text.includes('data:')) {
      for (const line of text.split(/\r?\n/)) {
        if (!line.startsWith('data:')) continue;
        const d = line.slice(5).trim();
        if (d && d !== '[DONE]') { try { payloads.push(JSON.parse(d)); } catch {} }
      }
    } else {
      try { payloads.push(JSON.parse(text)); } catch { payloads.push({ raw: text }); }
    }
    for (const p of payloads) if (p && body.id !== undefined && p.id === body.id) return p;
    return payloads[0] ?? null;
  }
  function textOf(res) {
    if (!res) return '';
    if (res.error) return JSON.stringify(res.error);
    const c = res.result?.content;
    if (Array.isArray(c)) return c.map((x) => x.text || '').join('\n');
    return JSON.stringify(res.result ?? res);
  }
  const init = await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't3-fleet', version: '1.0.0' } });
  if (init?.error) throw new Error(`MCP initialize 失败(${target.label || base}): ${JSON.stringify(init.error)}`);
  await rpc('notifications/initialized', {}, true).catch(() => {});
  async function call(name, args) {
    const r = await rpc('tools/call', { name, arguments: args || {} });
    if (r?.error) throw new Error(`MCP ${name} 失败: ${JSON.stringify(r.error)}`);
    return r;
  }
  return { rpc, call, textOf, base };
}

// ---------- 本机状态（只读 statev2.sqlite） ----------
async function localStatus() {
  const out = { projects: [], threads: [] };
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(path.join(T3_HOME, 'userdata', 'statev2.sqlite'), { readOnly: true });
    out.projects = db.prepare('select project_id as id, title, workspace_root as workspaceRoot from projection_projects where deleted_at is null order by updated_at desc').all();
    out.threads = db.prepare('select thread_id as id, project_id as projectId, title, provider_instance_id as provider, archived_at as archivedAt from orchestration_v2_projection_threads where deleted_at is null order by updated_at desc limit 30').all();
    db.close();
  } catch (e) {
    out.error = e.message;
  }
  return out;
}

async function remoteStatus(target) {
  const m = await mcpClient(target);
  const pj = JSON.parse(m.textOf(await m.call('t3_project_list', {})) || '{}');
  const tj = JSON.parse(m.textOf(await m.call('t3_thread_list', { allProjects: true, limit: 30 })) || '{}');
  const projects = (pj.projects || []).map((p) => ({ id: p.id, title: p.title, workspaceRoot: p.workspaceRoot }));
  const threads = (tj.threads || []).filter((t) => !t.archived).map((t) => ({ id: t.threadId, title: t.title, status: t.status, provider: t.providerInstanceId, model: t.model }));
  return { projects, threads, archivedHidden: (tj.threads || []).length - threads.length };
}

async function cmdStatus(flags) {
  const local = await localStatus();
  const targets = loadTargets();
  const remote = {};
  for (const [k, t] of Object.entries(targets)) {
    try { remote[k] = await remoteStatus({ key: k, ...t }); }
    catch (e) { remote[k] = { error: e.message }; }
  }
  const data = { local, remote };
  if (flags.json) { console.log(JSON.stringify(data, null, 2)); return; }
  console.log('== 主控机（本机）==');
  for (const p of local.projects) {
    const ths = local.threads.filter((t) => t.projectId === p.id && !t.archivedAt);
    console.log(`  项目 ${p.title}  [${p.id}]  ${p.workspaceRoot}`);
    for (const t of ths) console.log(`    - 线程 ${t.title}  [${t.id}]  ${t.provider || ''}  ${t.archivedAt ? '(已归档)' : ''}`);
    if (!ths.length) console.log('    - (无活动线程)');
  }
  if (local.error) console.log('  读取本机状态失败:', local.error);
  for (const [k, r] of Object.entries(remote)) {
    const label = targets[k].label || k;
    console.log(`\n== 被控机 ${k}（${label}）==`);
    if (r.error) { console.log('  不可达/失败:', r.error); continue; }
    if (!r.projects.length) console.log('  (无项目)');
    for (const p of r.projects) console.log(`  项目 ${p.title}  [${p.id}]  ${p.workspaceRoot}`);
    for (const t of r.threads) console.log(`    - 活动线程 ${t.title}  [${t.id}]  ${t.provider || ''}/${t.model || ''}  status=${t.status}`);
    if (!r.threads.length) console.log('    - (无活动线程)');
  }
}

// ---------- 本机任务（duodao 等只放主控机） ----------
async function cmdLocal(pos, flags) {
  const project = flags.project || pos[1];
  if (!project) throw new Error('缺少 --project <项目路径|项目id>');
  const task = readTask(flags);
  const provider = flags.provider || 'team';
  const model = flags.model || 'team';
  const args = ['thread', 'start', project, task, '--base-dir', T3_HOME, '--provider', provider, '--model', model];
  if (flags.title) args.push('--title', flags.title);
  if (flags['no-wait'] !== 'true') args.push('--wait');
  if (flags.json === 'true') args.push('--json');
  console.log(`[local] 仅在主控机启动线程：provider=${provider}/${model} project=${project}`);
  const res = spawnSync(T3_EXE, args, { encoding: 'utf8', env: { ...process.env, T3CODE_HOME: T3_HOME }, timeout: flags['timeout-ms'] ? Number(flags['timeout-ms']) : 0 });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);
  if (res.error) throw res.error;
  process.exitCode = res.status ?? 0;
}

// ---------- 被控机本地任务 ----------
async function dispatchRemote(targetName, opts, flags) {
  const target = getTarget(targetName);
  const task = String(opts.task || '').trim();
  if (!task) throw new Error('缺少任务文本');
  const projectId = opts.projectId || opts.project || '';
  if (!flags.force && (LOCAL_ONLY_HINT.test(task) || projectId === LOCAL_DUODAO_PROJECT_ID)) {
    throw new Error(`拒绝：任务提到 duodao / 指向主控机 duodao 项目。duodao 任务必须留在主控机，请用 local 子命令；确需跨机请加 --force`);
  }
  const provider = opts.provider || flags.provider || 'zcode';
  const model = opts.model || flags.model || 'zcode-default';
  const title = opts.title || flags.title || `主控机委派：${target.label || target.key}`;
  const m = await mcpClient(target);
  // 可选附件：--attach a,b 或 manifest 里 attachments:[...]，上传给被控机线程作为附件
  const attachList = [];
  const rawAttach = opts.attachments || (flags.attach ? (Array.isArray(flags.attach) ? flags.attach : String(flags.attach).split(',')) : []);
  if (rawAttach.length) {
    for (const f of rawAttach) {
      const abs = path.resolve(String(f).trim());
      const bytes = fs.readFileSync(abs);
      const name = path.basename(abs);
      const mimeType = /\\.(json|txt|md|csv|log|ya?ml|cs|ts|js|mjs|ps1|py)$/i.test(name) ? 'text/plain' : 'application/octet-stream';
      const prep = await m.call('t3_attachment_prepare_upload', { upload: { type: 'file', name, mimeType, sizeBytes: bytes.length } });
      let pj; try { pj = JSON.parse(m.textOf(prep)); } catch { pj = null; }
      const url = pj?.uploadUrl || (pj?.relativeUrl ? m.base + pj.relativeUrl : null);
      if (!url || !pj?.attachmentId) throw new Error(`附件预上传失败: ${name} ${m.textOf(prep).slice(0, 200)}`);
      const up = await fetch(url, { method: 'POST', body: bytes });
      if (!up.ok) throw new Error(`附件上传失败: ${name} HTTP ${up.status}`);
      attachList.push({ type: 'file', id: pj.attachmentId, name, mimeType, sizeBytes: bytes.length });
    }
    console.log(`[remote:${target.key}] 已上传附件 ${attachList.length} 个：${attachList.map((a) => a.name).join(', ')}`);
  }
  const launchArgs = {
    title,
    runtimeMode: 'auto',
    modelSelection: { instanceId: provider, model },
    message: task + (attachList.length ? `\n\n[主控机附带附件 ${attachList.length} 个：${attachList.map((a) => a.name).join('、')}；请直接读取附件内容]` : ''),
  };
  if (attachList.length) launchArgs.attachments = attachList;
  if (projectId) launchArgs.projectId = projectId; else launchArgs.scratch = true;
  const launched = await m.call('t3_thread_launch', launchArgs);
  const lt = m.textOf(launched);
  let lj; try { lj = JSON.parse(lt); } catch { lj = null; }
  const threadId = lj?.threadId || (lt.match(/mcp:[0-9a-f-]{36}/) || [])[0] || (lt.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/) || [])[0];
  if (!threadId) throw new Error(`launch 未返回 threadId: ${lt.slice(0, 300)}`);
  console.log(`[remote:${target.key}] 已启动线程 ${threadId}（${provider}/${model}）`);
  if (flags['no-wait'] === 'true') return { target: target.key, threadId, status: 'launched' };
  let status = 'running';
  for (let i = 0; i < 90; i++) {
    await sleep(5000);
    const w = await m.call('t3_thread_wait', { threadId, timeoutMs: 20000 }).catch((e) => ({ error: e.message }));
    const wt = m.textOf(w);
    if (/"status":"(completed|error|failed|interrupted|cancelled)"/i.test(wt)) {
      try { status = JSON.parse(wt).status || status; } catch {}
      if (status !== 'running') break;
    }
    if (/"timedOut":false/i.test(wt)) { const j = (() => { try { return JSON.parse(wt); } catch { return null; } })(); if (j?.status) { status = j.status; break; } }
  }
  const rd = await m.call('t3_thread_read', { threadId, view: 'messages' });
  const rt = m.textOf(rd);
  let reply = '';
  try {
    const j = JSON.parse(rt);
    const items = (j.items || j.thread?.items || []).filter((x) => x.type === 'assistant_message' && (x.text || '').trim());
    reply = items.length ? items[items.length - 1].text : '';
  } catch { reply = rt.slice(-1500); }
  if (flags.archive === 'true' || opts.archive) {
    await m.call('t3_thread_organize', { threadId, action: 'archive' }).catch(() => {});
    console.log(`[remote:${target.key}] 已归档线程 ${threadId}`);
  }
  console.log(`[remote:${target.key}] 状态=${status}\n${reply}`);
  return { target: target.key, threadId, status, reply };
}

async function cmdRemote(pos, flags) {
  const name = pos[1] || flags.target;
  if (!name) throw new Error('用法: remote <目标名> --task "任务" [--project <projectId>]');
  const r = await dispatchRemote(name, { task: readTask(flags), projectId: flags.project, provider: flags.provider, model: flags.model, title: flags.title, attachments: flags.attach ? String(flags.attach).split(',') : undefined }, flags);
  if (flags.json === 'true') console.log(JSON.stringify(r, null, 2));
}

async function cmdFleet(flags) {
  if (!flags.manifest) throw new Error('缺少 --manifest <tasks.json>');
  const mf = JSON.parse(fs.readFileSync(flags.manifest, 'utf8'));
  const list = Array.isArray(mf) ? mf : Object.entries(mf.targets || mf).map(([target, v]) => ({ target, ...v }));
  const results = await Promise.all(list.map(async (item) => {
    try { return await dispatchRemote(item.target, item, flags); }
    catch (e) { return { target: item.target, error: e.message }; }
  }));
  console.log('\n===== 汇总 =====');
  for (const r of results) {
    if (r.error) console.log(`- ${r.target}: 失败 ${r.error}`);
    else console.log(`- ${r.target}: ${r.threadId} status=${r.status}${r.reply ? ' | ' + r.reply.replace(/\s+/g, ' ').slice(0, 160) : ''}`);
  }
  if (flags.json === 'true') console.log(JSON.stringify(results, null, 2));
}

const { pos, flags } = parseArgs(process.argv.slice(2));
const cmd = pos[0] || 'status';
try {
  if (cmd === 'status') await cmdStatus(flags);
  else if (cmd === 'targets') console.log(JSON.stringify(loadTargets(), null, 2));
  else if (cmd === 'local') await cmdLocal(pos, flags);
  else if (cmd === 'remote') await cmdRemote(pos, flags);
  else if (cmd === 'fleet') await cmdFleet(flags);
  else { console.log('未知命令:', cmd); console.log('可用：status | targets | local | remote | fleet'); process.exitCode = 1; }
} catch (e) {
  console.error('错误:', e?.message || e);
  process.exitCode = 1;
}
