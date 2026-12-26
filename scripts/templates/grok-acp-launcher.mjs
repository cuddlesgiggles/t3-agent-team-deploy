// Thin launcher around `grok agent stdio` (official Grok Build ACP server) for T3 Code.
// - Sets GROK_HOME to the user's existing Grok home (D:\grok\home, also linked via ~/.grok)
//   so OAuth credentials in auth.json are shared with the desktop/CLI login.
// - Clean environment (no sandbox proxy/CODEBUDDY leaks). Optional GROK_PROXY_URL can be set
//   in the environment if xAI needs an HTTP proxy; not forced to a stale local port.
import { spawn } from 'node:child_process';
import path from 'node:path';

const EXE = process.env.GROK_ACP_EXE || '{{GROK_EXE}}';
const GROK_HOME = process.env.GROK_HOME_DIR || '{{GROK_HOME}}';
const sysRoot = process.env.SystemRoot || 'C:\\Windows';
const userProfile = process.env.USERPROFILE || '{{HOME}}';
const pathDirs = [
  path.dirname(EXE),
  'C:\\Program Files\\nodejs',
  'C:\\Program Files\\Git\\cmd',
  path.join(userProfile, '.local', 'bin'),
  path.join(sysRoot, 'System32'),
  sysRoot,
  path.join(sysRoot, 'System32', 'Wbem'),
  path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0'),
];

const childEnv = {
  SystemRoot: sysRoot,
  windir: sysRoot,
  ComSpec: path.join(sysRoot, 'System32', 'cmd.exe'),
  PATHEXT: '.COM;.EXE;.BAT;.CMD;.PS1;.VBS;.VBE',
  OS: 'Windows_NT',
  USERPROFILE: userProfile,
  HOME: userProfile,
  HOMEDRIVE: userProfile.slice(0, 2) || 'C:',
  HOMEPATH: userProfile.slice(2) || '\\Users\\' + (process.env.USERNAME || 'user'),
  USERNAME: process.env.USERNAME || 'cuddl',
  APPDATA: process.env.APPDATA || path.join(userProfile, 'AppData', 'Roaming'),
  LOCALAPPDATA: process.env.LOCALAPPDATA || path.join(userProfile, 'AppData', 'Local'),
  TEMP: process.env.TEMP || path.join(userProfile, 'AppData', 'Local', 'Temp'),
  TMP: process.env.TMP || path.join(userProfile, 'AppData', 'Local', 'Temp'),
  ProgramData: process.env.ProgramData || 'C:\\ProgramData',
  PATH: pathDirs.join(';'),
  Path: pathDirs.join(';'),
  GROK_HOME,
  NO_PROXY: '127.0.0.1,localhost',
  no_proxy: '127.0.0.1,localhost',
};

if (process.env.GROK_PROXY_URL) {
  childEnv.HTTP_PROXY = process.env.GROK_PROXY_URL;
  childEnv.HTTPS_PROXY = process.env.GROK_PROXY_URL;
}

const args = ['agent', 'stdio'];
if (process.env.GROK_DEFAULT_MODEL) args.push('-m', process.env.GROK_DEFAULT_MODEL);

const child = spawn(EXE, args, {
  cwd: process.cwd(),
  env: childEnv,
  stdio: ['inherit', 'inherit', 'inherit'],
  windowsHide: true,
});

child.on('exit', (code) => process.exit(code ?? 0));
child.on('error', (err) => { process.stderr.write('grok launcher error: ' + err.message + '\n'); process.exit(1); });
process.stdin.on('end', () => { try { child.kill('SIGTERM'); } catch {} });
process.on('SIGTERM', () => { try { child.kill('SIGTERM'); } catch {} process.exit(0); });
process.on('SIGINT', () => { try { child.kill('SIGTERM'); } catch {} process.exit(0); });
