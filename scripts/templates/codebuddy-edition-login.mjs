// Standalone login helper for WorkBuddy (CN) or WorkBuddy AI (international) ACP profiles.
// Uses the exact same launcher & isolated E:\T3Code profile dir as T3's provider instance.
import { spawn, execSync } from 'node:child_process';

const variant = process.argv[2] === 'ai' ? 'ai' : 'cn';
const methodId = variant === 'ai' ? 'external' : 'internal';
const title = variant === 'ai' ? 'WorkBuddy AI (国际版 workbuddy.ai)' : 'WorkBuddy (国内版 workbuddy.cn)';

console.log('正在启动 ' + title + ' 登录流程...');
console.log('配置文件目录：' + (variant === 'ai' ? '{{T3_DIR}}/providers/profiles/workbuddy-ai' : '{{T3_DIR}}/providers/profiles/workbuddy-cn'));

const child = spawn('{{T3_DIR}}/runtime/node.exe', ['{{T3_DIR}}/providers/codebuddy-edition-launcher.mjs', variant], {
  stdio: ['pipe', 'pipe', 'pipe'],
  windowsHide: true,
});

let buf = '';
let opened = false;
let done = false;
const finish = (code) => {
  if (done) return;
  done = true;
  try { child.stdin.end(); } catch {}
  setTimeout(() => { try { child.kill('SIGKILL'); } catch {} process.exit(code); }, 1000);
};

setTimeout(() => {
  console.error('\n等待登录超过 15 分钟，已超时退出。请重新双击本脚本再扫码。\n');
  finish(1);
}, 15 * 60 * 1000);

child.stderr.on('data', (d) => {
  const s = d.toString('utf8').trim();
  if (s && /error|fail/i.test(s)) process.stderr.write('[诊断] ' + s.slice(0, 300) + '\n');
});

child.stdout.on('data', (d) => {
  buf += d.toString('utf8');
  let i;
  while ((i = buf.indexOf('\n')) !== -1) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line.startsWith('{')) continue;
    let m; try { m = JSON.parse(line); } catch { continue; }

    if (m.id === 1) {
      if (m.error) { console.error('初始化失败：', JSON.stringify(m.error)); return finish(1); }
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'authenticate', params: { methodId } }) + '\n');
      return;
    }
    if (m.method === '_codebuddy.ai/authUrl' && m.params?.authUrl) {
      const url = m.params.authUrl;
      console.log('\n请在浏览器中完成登录（扫码或账号授权）。如果浏览器未自动打开，请复制以下链接：\n' + url + '\n');
      if (!opened) {
        opened = true;
        try { execSync(`cmd /c start "" "${url.replace(/"/g, '')}"`, { stdio: 'ignore' }); } catch {}
      }
      return;
    }
    if (m.id === 2) {
      if (m.error) {
        if (m.error.message && /Authentication required/i.test(m.error.message)) {
          console.error('\n登录超时未完成。请重新双击本脚本后再试。\n');
        } else {
          console.error('\n登录失败：', JSON.stringify(m.error));
        }
        return finish(1);
      }
      console.log('\n登录成功！凭据已保存到该独立配置目录，T3 Code 可直接使用 ' + title + '。\n');
      return finish(0);
    }
  }
});

child.on('exit', (c) => { if (!done) { console.log('登录进程提前退出：', c); finish(c ?? 0); } });

setTimeout(() => {
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } } }) + '\n');
}, 1000);
