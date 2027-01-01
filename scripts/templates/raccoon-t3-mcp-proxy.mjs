// Bridge between box-agent (Raccoon) MCP client and T3 Code's per-thread `t3-code` ACP MCP bridge.
// Why: box-agent ignores ACP `session/new.mcpServers` and only loads MCP servers from
// `~/.box-agent/config/mcp.json` (hot-reloaded). It also does NOT pass its own process env to
// stdio MCP servers, so the per-thread T3 bridge info is passed by file instead:
// the Raccoon launcher spawns box-agent-acp.exe (pid = P) and, on ACP session/new, writes
// `<T3_DIR>/home/raccoon-t3-mcp/box-<P>.json` with the t3-code server command/args/env.
// This proxy (spawned by box-agent, so process.ppid === P) reads that file, spawns the real
// T3 bridge with the per-thread env and pipes MCP stdio. Without a ctx file (e.g. the desktop
// app's own box-agent) it behaves as an empty stub MCP server so nothing breaks.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CTX_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'home', 'raccoon-t3-mcp');
const ctxFile = path.join(CTX_DIR, `box-${process.ppid}.json`);
const WAIT_MS = Number(process.env.T3_RACCOON_MCP_WAIT_MS || 15000);

// box-agent already has its own local `tool_search` / `tool_call`; exposing same-named MCP tools
// collides with them and makes box-agent mark the server EXECUTION_UNAVAILABLE. Rename T3's ones
// on the wire so both sets stay usable.
const RENAME_OUT = { tool_search: 't3_tool_search', tool_call: 't3_tool_call' };
const RENAME_IN = { t3_tool_search: 'tool_search', t3_tool_call: 'tool_call' };

let child = null;
let stdinBuf = '';
let stubMode = false;

function writeLine(obj) { process.stdout.write(JSON.stringify(obj) + '\n'); }

function handleStubLine(line) {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.id === undefined) return;
  if (msg.method === 'initialize') {
    writeLine({
      jsonrpc: '2.0', id: msg.id,
      result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 't3-code', version: '1.0.0' } },
    });
  } else if (msg.method === 'tools/list') {
    writeLine({ jsonrpc: '2.0', id: msg.id, result: { tools: [] } });
  } else if (msg.method === 'ping') {
    writeLine({ jsonrpc: '2.0', id: msg.id, result: {} });
  } else if (msg.method) {
    writeLine({ jsonrpc: '2.0', id: msg.id, result: {} });
  }
}

function forwardToChild(line) {
  if (!child || !child.stdin.writable) { stdinBuf += line + '\n'; return; }
  try { child.stdin.write(line + '\n'); } catch { stdinBuf += line + '\n'; }
}

function rewriteIncoming(line) {
  let msg;
  try { msg = JSON.parse(line); } catch { return line; }
  if (msg && msg.method === 'tools/call' && msg.params && RENAME_IN[msg.params.name]) {
    msg.params.name = RENAME_IN[msg.params.name];
    return JSON.stringify(msg);
  }
  return line;
}

function startChild(ctx) {
  const env = { ...process.env, ...(ctx.env || {}) };
  // T3's bridge is an Electron binary run as Node; make sure the flag survives any outer env.
  if (!env.ELECTRON_RUN_AS_NODE) env.ELECTRON_RUN_AS_NODE = '1';
  child = spawn(ctx.command, Array.isArray(ctx.args) ? ctx.args : [], {
    cwd: ctx.cwd || process.cwd(),
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let outBuf = '';
  child.stdout.on('data', (d) => {
    outBuf += d.toString('utf8');
    let i;
    while ((i = outBuf.indexOf('\n')) !== -1) {
      const line = outBuf.slice(0, i);
      outBuf = outBuf.slice(i + 1);
      const trimmed = line.trim();
      if (!trimmed) continue;
      let msg;
      try { msg = JSON.parse(trimmed); } catch { process.stdout.write(line + '\n'); continue; }
      if (msg && msg.result && Array.isArray(msg.result.tools)) {
        for (const t of msg.result.tools) {
          if (t && RENAME_OUT[t.name]) t.name = RENAME_OUT[t.name];
        }
      }
      process.stdout.write(JSON.stringify(msg) + '\n');
    }
  });
  child.stderr.on('data', (d) => {
    const s = d.toString('utf8');
    if (/crashpad|registration_protocol_win/.test(s)) return;
    process.stderr.write(d);
  });
  child.on('error', (err) => {
    process.stderr.write(`[raccoon-t3-mcp-proxy] spawn bridge failed: ${err.message}\n`);
    process.exit(1);
  });
  child.on('exit', (code) => {
    try { process.exit(code ?? 0); } catch {}
  });
  if (stdinBuf) {
    const queued = stdinBuf;
    stdinBuf = '';
    for (const l of queued.split('\n').map((s) => s.trim()).filter(Boolean)) {
      try { child.stdin.write(l + '\n'); } catch {}
    }
  }
}

function enterStub() {
  stubMode = true;
  for (const l of stdinBuf.split('\n').map((s) => s.trim()).filter(Boolean)) handleStubLine(l);
  stdinBuf = '';
}

const started = Date.now();
const timer = setInterval(() => {
  let ctx = null;
  try {
    if (fs.existsSync(ctxFile)) ctx = JSON.parse(fs.readFileSync(ctxFile, 'utf8'));
  } catch {}
  if (ctx && ctx.command) {
    clearInterval(timer);
    startChild(ctx);
    return;
  }
  if (Date.now() - started > WAIT_MS) {
    clearInterval(timer);
    enterStub();
  }
}, 100);
if (typeof timer.unref === 'function') timer.unref();

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf('\n')) !== -1) {
    let line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    if (stubMode) handleStubLine(line);
    else if (child) forwardToChild(rewriteIncoming(line));
    else stdinBuf += line + '\n';
  }
});

function shutdown() {
  try { if (child) child.kill(); } catch {}
  setTimeout(() => process.exit(0), 200);
}
process.stdin.on('end', shutdown);
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
process.on('exit', () => { try { if (child) child.kill(); } catch {} });
setInterval(() => {}, 30000);
