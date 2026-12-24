// ZCode <-> ACP v1 stdio bridge for T3 Code
// Exposes the local ZCode Agent CLI as an ACP v1 agent so T3 Code can open threads,
// run parallel sessions (including git worktrees) and delegate tasks via delegate_task.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';

const NODE_EXE = process.env.ZCODE_BRIDGE_NODE_EXE || '{{T3_DIR}}/runtime/node.exe';
const ZCODE_CJS = process.env.ZCODE_BRIDGE_CLI_ENTRY || '{{ZCODE_DIR}}/resources/glm/zcode.cjs';
const BUILTIN_CONFIG = process.env.ZCODE_BUILTIN_PROVIDER_CONFIG_FILE || '{{ZCODE_DIR}}/resources/config/provider/zcode-builtin.json';

const AVAILABLE_MODES = [
  { id: 'edit', name: 'Edit (自动改文件)', description: 'Auto-approve file edits; shell/risky commands stay guarded' },
  { id: 'plan', name: 'Plan (只读规划)', description: 'Read-only planning, no file edits' },
  { id: 'yolo', name: 'Full Auto (完全自动)', description: 'Auto-approve file edits and shell commands without prompts' },
];

function mapModeId(raw) {
  const m = String(raw || '').toLowerCase();
  if (m === 'plan' || m === 'readonly' || m === 'read-only') return 'plan';
  if (m === 'yolo' || m === 'full-access' || m === 'full_access' || m === 'bypasspermissions' || m === 'bypass_permissions' || m === 'auto' || m === 'acceptall') return 'yolo';
  // edit, build, default, guarded, acceptEdits, etc. -> edit so non-interactive runs can write files
  return 'edit';
}

/** @type {Map<string, {id: string, cwd: string, modeId: string, zcodeSessionId: string|null, child: import('node:child_process').ChildProcess|null}>} */
const sessions = new Map();

function writeMsg(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}
function reply(id, result) {
  writeMsg({ jsonrpc: '2.0', id, result });
}
function replyError(id, code, message, data) {
  writeMsg({ jsonrpc: '2.0', id, error: { code, message, ...(data !== undefined ? { data } : {}) } });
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

function runTurn(session, promptText) {
  return new Promise((resolve) => {
    const args = [
      ZCODE_CJS,
      '--prompt', promptText,
      '--cwd', session.cwd,
      '--mode', session.modeId,
      '--output-format', 'json',
      '--locale', 'zh-CN',
      '--no-color',
    ];
    if (session.zcodeSessionId) {
      args.push('--resume', session.zcodeSessionId);
    }

    const child = spawn(NODE_EXE, args, {
      cwd: session.cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      env: {
        ...process.env,
        ZCODE_BUILTIN_PROVIDER_CONFIG_FILE: BUILTIN_CONFIG,
      },
    });
    session.child = child;

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
    child.stderr.on('data', (d) => { stderr += d.toString('utf8'); });

    child.on('error', (err) => {
      session.child = null;
      resolve({ ok: false, error: err.message });
    });

    child.on('exit', (code, signal) => {
      session.child = null;
      // Parse the last JSON object on stdout (stderr carries diagnostics such as stale CDN notes).
      let parsed = null;
      const trimmed = stdout.trim();
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        const firstBrace = trimmed.indexOf('{');
        const lastBrace = trimmed.lastIndexOf('}');
        if (firstBrace !== -1 && lastBrace > firstBrace) {
          try { parsed = JSON.parse(trimmed.slice(firstBrace, lastBrace + 1)); } catch {}
        }
      }

      if (parsed && typeof parsed.sessionId === 'string') {
        session.zcodeSessionId = parsed.sessionId;
      }

      if (code !== 0 && !parsed) {
        resolve({
          ok: false,
          cancelled: signal === 'SIGKILL' || signal === 'SIGTERM',
          error: stderr.trim() || stdout.trim() || `ZCode exited with code ${code}`,
        });
        return;
      }

      const text = parsed?.response !== undefined ? String(parsed.response) : trimmed;
      resolve({ ok: true, text, raw: parsed });
    });
  });
}

async function handleRequest(msg) {
  const { id, method, params } = msg;
  try {
    switch (method) {
      case 'initialize':
        reply(id, {
          protocolVersion: 1,
          agentInfo: { name: 'ZCode (via T3 bridge)', version: '4.2.1' },
          agentCapabilities: {
            loadSession: false,
            promptCapabilities: { text: true, image: false, audio: false, embeddedContext: true },
            mcpCapabilities: { http: false, sse: false },
          },
          authMethods: [],
        });
        break;

      case 'session/new': {
        const sessionId = 'zcode-' + randomUUID();
        const modeId = mapModeId(params?.modes?.currentModeId ?? params?.modeId ?? 'edit');
        sessions.set(sessionId, {
          id: sessionId,
          cwd: params?.cwd || process.cwd(),
          modeId,
          modelId: 'zcode-default',
          zcodeSessionId: null,
          child: null,
        });
        reply(id, {
          sessionId,
          models: {
            currentModelId: 'zcode-default',
            availableModels: [
              { modelId: 'zcode-default', name: 'ZCode 默认模型 (GLM)', description: 'Use the model configured in ZCode desktop' },
            ],
          },
          modes: { currentModeId: modeId, availableModes: AVAILABLE_MODES },
        });
        break;
      }

      case 'session/set_model':
      case 'session/setModel': {
        const s = sessions.get(params?.sessionId);
        if (s) s.modelId = params?.modelId ?? s.modelId;
        reply(id, {});
        break;
      }

      case 'session/set_mode': {
        const s = sessions.get(params?.sessionId);
        if (!s) { replyError(id, -32602, 'Unknown sessionId'); break; }
        const modeId = mapModeId(params?.modeId);
        s.modeId = modeId;
        reply(id, {});
        notifySessionUpdate(s.id, { sessionUpdate: 'current_mode_update', currentModeId: modeId });
        break;
      }

      case 'session/prompt': {
        const s = sessions.get(params?.sessionId);
        if (!s) { replyError(id, -32602, 'Unknown sessionId'); break; }
        const text = extractPromptText(params?.prompt);
        if (!text) { replyError(id, -32602, 'Empty prompt'); break; }
        const result = await runTurn(s, text);
        if (result.cancelled) {
          reply(id, { stopReason: 'cancelled' });
        } else if (!result.ok) {
          sendTextChunk(s.id, `\n[ZCode 执行失败] ${result.error}\n`);
          reply(id, { stopReason: 'end_turn' });
        } else {
          sendTextChunk(s.id, result.text || '(ZCode 已完成任务，未返回文本说明)');
          reply(id, { stopReason: 'end_turn' });
        }
        break;
      }

      default:
        replyError(id, -32601, `Method not found: ${method}`);
    }
  } catch (err) {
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
    if (msg.method === 'session/cancel' || msg.method === '$/cancel_request') {
      const sid = msg.params?.sessionId;
      const s = sid && sessions.get(sid);
      if (s?.child) { try { s.child.kill('SIGKILL'); } catch {} }
      continue;
    }
    if (msg.id !== undefined && msg.method) {
      handleRequest(msg);
    }
  }
});
process.stdin.on('end', () => {
  for (const s of sessions.values()) {
    if (s.child) { try { s.child.kill('SIGKILL'); } catch {} }
  }
  process.exit(0);
});
