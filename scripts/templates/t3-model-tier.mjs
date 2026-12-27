#!/usr/bin/env node
// T3 Code 模型分级路由助手（S=最强/规划, M=中等/执行, L=低耗/免费/压缩）
// 用法：
//   node t3-model-tier.mjs show
//   node t3-model-tier.mjs use <S|M|L> <threadId> [--provider <id> --model <slug>]
//   node t3-model-tier.mjs compact <threadId> [--restore <S|M|L>]
//   node t3-model-tier.mjs workflow <tiered-delivery|quick-task> <projectPath> <task> [--model <instanceId/model>]
// 说明：T3 的上下文压缩（含空闲压缩/手动压缩）使用线程当前模型；compact 会先把线程切到 L 档，
//       压缩完成后可再执行 use 恢复。所有调用都通过 T3 官方 CLI 完成。

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const T3_EXE = process.env.T3_EXE || '{{T3_CLI_EXE_FWD}}';
const T3_HOME = process.env.T3_HOME || '{{T3_HOME_FWD}}';
const SETTINGS = path.join(T3_HOME, 'userdata', 'settings.json');

export const TIERS = {
  S: {
    label: 'S 最强（规划/复杂问题/复核）',
    instanceId: 'claudeAgent',
    model: 'claude-opus-5-6',
    alternatives: [
      { instanceId: 'workbuddyai', model: 'gpt-6.3-astra' },
      { instanceId: 'doubao', model: 'person-glm-5-4' },
    ],
  },
  M: {
    label: 'M 中等（执行/日常编码）',
    instanceId: 'doubao',
    model: 'person-deepseek-v4-1-flash-261017',
    alternatives: [
      { instanceId: 'teleagent', model: 'chat-pro' },
      { instanceId: 'workbuddyai', model: 'deepseek-v4.1-flash' },
    ],
  },
  L: {
    label: 'L 低耗/免费（简单问题/标题等文本生成/压缩上下文）',
    instanceId: 'doubao',
    model: 'seed-lite-7b',
    alternatives: [
      { instanceId: 'teleagent', model: 'chat-nano' },
      { instanceId: 'workbuddyai', model: 'hy4flash-free' },
      { instanceId: 'phanthy', model: 'Phai-A1' },
    ],
  },
};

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

function runT3(args, { inherit = true } = {}) {
  const res = spawnSync(T3_EXE, args, { encoding: 'utf8', stdio: inherit ? ['ignore', 'inherit', 'inherit'] : ['ignore', 'pipe', 'pipe'], env: { ...process.env, T3CODE_HOME: T3_HOME } });
  if (!inherit && res.status !== 0) {
    throw new Error((res.stderr || res.stdout || `t3 exited ${res.status}`).trim());
  }
  return res;
}

function resolveTier(tier, flags) {
  if (flags.provider && flags.model) return { instanceId: flags.provider, model: flags.model };
  const t = TIERS[String(tier || '').toUpperCase()];
  if (!t) throw new Error(`未知档位 ${tier}，可选 S / M / L`);
  return { instanceId: t.instanceId, model: t.model };
}

function show() {
  const s = readSettings();
  console.log('T3 Home:', T3_HOME);
  console.log('模型分级（当前配置）:');
  for (const [k, t] of Object.entries(TIERS)) {
    console.log(`  ${t.label}: ${t.instanceId}/${t.model}`);
    console.log(`    备选: ${t.alternatives.map((a) => `${a.instanceId}/${a.model}`).join('  ')}`);
  }
  console.log('\nsettings.json 当前模型相关设置:');
  console.log('  defaultModelSelection      =', JSON.stringify(s.defaultModelSelection ?? null));
  console.log('  fallbackModelSelection     =', JSON.stringify(s.fallbackModelSelection ?? null));
  console.log('  textGenerationModelSelection =', JSON.stringify(s.textGenerationModelSelection ?? null));
  console.log('  idleCompaction             =', JSON.stringify(s.idleCompaction ?? null));
  console.log('  backgroundCompactionEnabled=', JSON.stringify(s.backgroundCompactionEnabled ?? null));
  console.log('  workflowsEnabled           =', JSON.stringify(s.workflowsEnabled ?? null));
  const wfDir = path.join(T3_HOME, 'workflows');
  let files = [];
  try { files = fs.readdirSync(wfDir).filter((f) => /\.(ts|mts|js|mjs)$/.test(f)); } catch {}
  console.log('\n工作流定义文件 (' + wfDir + '):', files.length ? files.join(', ') : '（无）');
  console.log('\n触发分级工作流:');
  console.log('  node {{T3_DIR}}/tools/t3-model-tier.mjs workflow tiered-delivery "<projectPath>" "<task>"');
  console.log('  node {{T3_DIR}}/tools/t3-model-tier.mjs workflow quick-task "<projectPath>" "<task>"');
}

function useTier(tier, threadId, flags) {
  if (!threadId) throw new Error('缺少 threadId');
  const m = resolveTier(tier, flags);
  console.log(`将线程 ${threadId} 切换到 ${m.instanceId}/${m.model}`);
  runT3(['thread', 'configure', threadId, '--base-dir', T3_HOME, '--provider', m.instanceId, '--model', m.model]);
}

function compact(threadId, flags) {
  if (!threadId) throw new Error('缺少 threadId');
  const m = resolveTier('L', flags);
  console.log(`[压缩前] 将线程 ${threadId} 切到低耗档 ${m.instanceId}/${m.model}（压缩将使用此模型）`);
  runT3(['thread', 'configure', threadId, '--base-dir', T3_HOME, '--provider', m.instanceId, '--model', m.model]);
  console.log('现在请在 T3 界面里对这条线程执行「压缩」（或等待空闲压缩完成）。');
  if (flags.restore) {
    const r = resolveTier(flags.restore, {});
    console.log(`压缩完成后执行恢复：node {{T3_DIR}}/tools/t3-model-tier.mjs use ${String(flags.restore).toUpperCase()} ${threadId}`);
    console.log(`（将恢复为 ${r.instanceId}/${r.model}）`);
  }
}

function startWorkflow(workflow, project, task, flags) {
  if (!workflow || !project || !task) throw new Error('用法: workflow <tiered-delivery|quick-task> <projectPath> <task> [--model <instanceId/model>]');
  const input = { project, task };
  if (flags.model) {
    if (workflow === 'quick-task') input.model = flags.model;
    else if (flags.tier === 'plan') input.planModel = flags.model;
    else if (flags.tier === 'execute') input.executeModel = flags.model;
    else if (flags.tier === 'review') input.reviewModel = flags.model;
    else if (flags.tier === 'summary') input.summaryModel = flags.model;
    else throw new Error('tiered-delivery 的 --model 需配合 --tier plan|execute|review|summary');
  }
  const key = `${workflow}-${Date.now()}`;
  console.log(`启动工作流 ${workflow}（key=${key}）…`);
  runT3(['workflow', 'start', workflow, '--base-dir', T3_HOME, '--key', key, '--input', JSON.stringify(input), '--json']);
}

const { pos, flags } = parseArgs(process.argv.slice(2));
const cmd = pos[0] || 'show';
try {
  if (cmd === 'show') show();
  else if (cmd === 'use') useTier(pos[1], pos[2], flags);
  else if (cmd === 'compact') compact(pos[1], flags);
  else if (cmd === 'workflow') startWorkflow(pos[1], pos[2], pos[3], flags);
  else { console.log('未知命令:', cmd); show(); }
} catch (e) {
  console.error('错误:', e.message);
  process.exit(1);
}
