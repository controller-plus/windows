// Windows needs two things before a phone works as a gamepad: the gamepad driver, and the firewall letting phones in.
// Both happen here, once, with administrator rights and without a window:
// - Steam runs "controller-plus.exe --setup" before the first start. Its install script takes care of the firewall.
// - The download asks Windows once, on its very first start, for "controller-plus.exe --setup --firewall".
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { XBOX_DRIVER_ASSET, XBOX_DRIVER_FILE, XBOX_DRIVER_SHA256, driverFailure } from './windows-driver.mjs';

// The driver is there after these. 1641 and 3010 ask for a restart of Windows, 1638 found another version of it.
const INSTALLED = [0, 1638, 1641, 3010];
const RESTART = 3010;
const root = () => process.env.SystemRoot || 'C:\\Windows';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

/** Starts a program without a window and says with which code it ended. */
export function runHidden(file, args, { timeout = 180000, spawnProcess = spawn } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawnProcess(file, args, { shell: false, windowsHide: true, stdio: 'ignore' });
    const timer = setTimeout(() => { child.kill(); reject(new Error(path.win32.basename(file) + ' did not finish.')); }, timeout);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); resolve(code ?? 1); });
  });
}

/** What the input helper says about the gamepad driver: ready, missing, unavailable or incompatible. */
export function driverState(helper, { timeout = 10000, spawnProcess = spawn } = {}) {
  return new Promise(resolve => {
    const child = spawnProcess(helper, [], { shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    let text = '', state = 'unavailable';
    // The helper ends when its input closes. Its file can only be removed after that.
    const timer = setTimeout(() => child.kill(), timeout);
    child.stdin.on('error', () => {});
    child.once('error', () => { clearTimeout(timer); resolve(state); });
    child.once('close', () => { clearTimeout(timer); resolve(state); });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      text += chunk;
      for (const line of text.split('\n').slice(0, -1)) try {
        const frame = JSON.parse(line);
        if (frame.type === 'capabilities') { state = frame.vigemBus; child.stdin.end(); }
      } catch { /* not a line of the helper */ }
    });
  });
}

/**
 * The setup itself. It runs with administrator rights and returns a Windows exit code: 0 when the driver works,
 * 3010 when Windows has to restart first, otherwise what went wrong. Steam repeats anything but 0 at the next start.
 */
export async function setUpWindows({ asset, helperSHA256, firewall = false, program = process.execPath, edition = os.version(), windows = root(), run = runHidden, state = driverState, wait = pause } = {}) {
  const tool = name => path.win32.join(windows, 'System32', name);
  const folder = path.join(windows, 'Temp', 'controller-plus-setup-' + crypto.randomUUID());
  await fs.mkdir(folder);
  try {
    // From here on only Windows and administrators can reach the folder, so nobody can swap a file before it runs.
    if (await run(tool('icacls.exe'), [folder, '/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F'])) throw new Error('The setup folder could not be protected.');
    if (firewall) await run(tool('netsh.exe'), ['advfirewall', 'firewall', 'add', 'rule', 'name=Controller+', 'dir=in', 'action=allow', 'program=' + program, 'profile=any']).catch(() => {});
    const put = async (name, key, hash) => {
      const bytes = await asset(key);
      if (sha256(bytes) !== hash) throw new Error('The bundled ' + name + ' is damaged.');
      const file = path.join(folder, name);
      await fs.writeFile(file, bytes, { mode: 0o700, flag: 'wx' });
      return file;
    };
    const helper = await put('helper.exe', 'native/helper.exe', helperSHA256);
    // A driver that works, or that belongs to another program, stays as it is.
    if (await state(helper) !== 'missing') return 0;
    if (/Server/i.test(edition)) return 1603; // its own installer refuses Windows Server with this code
    const installer = await put(XBOX_DRIVER_FILE, XBOX_DRIVER_ASSET, XBOX_DRIVER_SHA256), log = path.join(folder, 'install.log');
    const code = await run(installer, ['/exenoui', '/qn', '/norestart', '/log', log]);
    if (!INSTALLED.includes(code)) {
      await fs.copyFile(log, path.join(windows, 'Temp', 'controller-plus-driver-setup.log')).catch(() => {});
      return code;
    }
    for (let i = 0; i < 10; i++) { if (await state(helper) === 'ready') return 0; await wait(1000); }
    return RESTART;
  } finally { await fs.rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch(() => {}); }
}

/**
 * The download's very first start: one approval for the driver and the firewall together, asked by the app's window
 * helper (--elevate in src/windows_shell.c). `answered` is called when the question is gone.
 */
export async function askForWindowsSetup({ shell, program = process.execPath, edition = os.version(), spawnProcess = spawn, answered = () => {} } = {}) {
  const code = await new Promise(resolve => {
    const child = spawnProcess(shell, ['--elevate', program, '--setup --firewall'], { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    child.stdout.on('data', answered);
    child.once('error', () => resolve(1)); child.once('exit', value => resolve(value ?? 1));
  });
  answered();
  if (code === 0 || code === RESTART) return { restartRequired: code === RESTART, exitCode: code };
  throw Object.assign(new Error(driverFailure(code, { windows: { productType: /Server/i.test(edition) ? 3 : 1 } })), { code: 'driver_setup_failed', exitCode: code });
}
