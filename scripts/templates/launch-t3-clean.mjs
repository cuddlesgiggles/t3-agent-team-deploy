import { spawn } from 'node:child_process';
import path from 'node:path';

const APP_EXE = '{{T3_APP_EXE}}';
const cleanKeys = [
  'ALLUSERSPROFILE', 'APPDATA', 'COMPUTERNAME', 'ComSpec', 'HOMEDRIVE', 'HOMEPATH',
  'LOCALAPPDATA', 'NUMBER_OF_PROCESSORS', 'OS', 'OneDrive', 'OneDriveConsumer',
  'PROCESSOR_ARCHITECTURE', 'PROCESSOR_IDENTIFIER', 'PROCESSOR_LEVEL', 'PROCESSOR_REVISION',
  'ProgramData', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432',
  'PUBLIC', 'SystemDrive', 'SystemRoot', 'TEMP', 'TMP', 'USERDOMAIN', 'USERDOMAIN_ROAMINGPROFILE',
  'USERNAME', 'USERPROFILE', 'windir', 'WINDOWID',
];

const cleanEnv = {};
for (const k of cleanKeys) {
  if (process.env[k] !== undefined) cleanEnv[k] = process.env[k];
}
// Case-insensitive safety for Windows env
cleanEnv.ComSpec = process.env.ComSpec || 'C:/Windows/System32/cmd.exe';
cleanEnv.SystemRoot = process.env.SystemRoot || 'C:/Windows';
cleanEnv.windir = process.env.windir || 'C:/Windows';
cleanEnv.TEMP = process.env.TEMP || '{{HOME}}/AppData/Local/Temp';
cleanEnv.TMP = process.env.TMP || cleanEnv.TEMP;
cleanEnv.USERPROFILE = process.env.USERPROFILE || '{{HOME}}';
cleanEnv.APPDATA = process.env.APPDATA || '{{HOME}}/AppData/Roaming';
cleanEnv.LOCALAPPDATA = process.env.LOCALAPPDATA || '{{HOME}}/AppData/Local';
cleanEnv.PATHEXT = '.COM;.EXE;.BAT;.CMD;.VBS;.VBE;.JS;.JSE;.WSF;.WSH;.MSC';

cleanEnv.PATH = [
  'C:/Program Files/Git/cmd',
  'C:/Program Files/nodejs',
  '{{T3_DIR}}/bin',
  '{{HOME}}/.local/bin',
  'C:/Windows/System32',
  'C:/Windows',
  'C:/Windows/System32/Wbem',
  'C:/Windows/System32/WindowsPowerShell/v1.0',
  'C:/Windows/System32/OpenSSH',
  '{{HOME}}/AppData/Local/Microsoft/WindowsApps',
].join(';');

cleanEnv.T3CODE_HOME = '{{T3_DIR}}/home';
cleanEnv.T3CODE_INSTALL_BIN_DIR = '{{T3_DIR}}/bin';

const child = spawn(APP_EXE, [], {
  env: cleanEnv,
  cwd: '{{T3_DIR}}',
  detached: true,
  stdio: 'ignore',
});
child.unref();
console.log('Started T3 Code cleanly, PID =', child.pid);
