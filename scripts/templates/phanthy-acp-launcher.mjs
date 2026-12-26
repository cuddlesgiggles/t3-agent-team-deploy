// Thin launcher around Phanthy Code's native `phanthy-codeo.exe acp` for T3 Code.
// - Provides a clean Windows environment (strips sandbox proxy/NODE_OPTIONS/CODEBUDDY leaks)
//   while sharing the desktop's ~/.config/phanthy-codeo + ~/.local/share/phanthy-codeo auth & DB.
// - Native ACP exposes the model/effort/mode dropdowns via configOptions.
import { spawn } from 'node:child_process';
import path from 'node:path';

const EXE = process.env.PHANTHY_ACP_EXE || '{{PHANTHY_EXE}}';
const sysRoot = process.env.SystemRoot || 'C:\\Windows';
const userProfile = process.env.USERPROFILE || '{{HOME}}';
const pathDirs = [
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
  NO_PROXY: '127.0.0.1,localhost',
  no_proxy: '127.0.0.1,localhost',
};

const child = spawn(EXE, ['acp'], {
  cwd: process.cwd(),
  env: childEnv,
  stdio: ['inherit', 'inherit', 'inherit'],
  windowsHide: true,
});

child.on('exit', (code) => process.exit(code ?? 0));
child.on('error', (err) => { process.stderr.write('phanthy launcher error: ' + err.message + '\n'); process.exit(1); });
process.stdin.on('end', () => { try { child.kill('SIGTERM'); } catch {} });
process.on('SIGTERM', () => { try { child.kill('SIGTERM'); } catch {} process.exit(0); });
process.on('SIGINT', () => { try { child.kill('SIGTERM'); } catch {} process.exit(0); });
