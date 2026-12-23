import net from 'node:net';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

// Acquired before identities, listeners or helpers. A second launch only asks the
// first process to show its existing window. The OS removes the pipe on a crash.
export async function singleWindowsInstance(directory, activate, command = 'activate', grantForeground = async () => {}, foregroundPid = () => process.pid) {
  const name = '\\\\.\\pipe\\controller-plus-' + crypto.createHash('sha256')
    .update(path.resolve(directory).toLowerCase()).digest('hex').slice(0, 32);
  const server = net.createServer(socket => {
    socket.on('error', () => {});
    socket.setTimeout(5000, () => socket.destroy());
    socket.write(String(foregroundPid()) + '\n');
    socket.once('data', bytes => {
      const request = bytes.toString().trim();
      if (['activate', 'quit', 'report'].includes(request)) activate(request);
      socket.end('ok');
    });
  });
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(name, resolve); });
    return { close: () => new Promise(resolve => server.close(resolve)) };
  } catch (error) {
    server.close();
    if (error.code !== 'EADDRINUSE') throw error;
    await new Promise((resolve, reject) => {
      const socket = net.connect(name);
      socket.setTimeout(5000, () => socket.destroy(new Error('Controller+ is still starting. Try again.')));
      socket.on('error', reject);
      socket.once('data', async bytes => {
        const pid = Number(bytes.toString().trim());
        if (command === 'activate' && Number.isSafeInteger(pid) && pid > 0) await grantForeground(pid).catch(() => {});
        socket.write(command);
      });
      socket.on('end', resolve);
    });
    return null;
  }
}

export async function startWindowsShell({ labels = [], executable, url, directory, icon, report, onCommand, onExit }) {
  const candidates = [];
  // Only the disposable CI fixture may substitute a browser. It never runs on a user's PC.
  if (process.env.GITHUB_ACTIONS === 'true' && process.env.CONTROLLER_PLUS_SHELL_BROWSER)
    candidates.push(process.env.CONTROLLER_PLUS_SHELL_BROWSER);
  else {
    for (const brand of ['Microsoft/Edge', 'Google/Chrome'])
      for (const root of [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA])
        if (root) {
          const file = path.join(root, brand, 'Application', brand.endsWith('Edge') ? 'msedge.exe' : 'chrome.exe');
          if ((await fs.stat(file).catch(() => null))?.isFile()) candidates.push(file);
        }
  }
  const child = spawn(executable, [url, path.join(directory, 'studio-profile'), icon, report, ...new Set(candidates)], {
    windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], shell: false,
    env: { ...process.env, ...Object.fromEntries(labels.map((text,i) => ['CONTROLLER_PLUS_TRAY_'+i,text])) },
  });
  child.stdin.on('error', () => {});
  let buffer = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    buffer += chunk;
    if (buffer.length > 8192) { buffer = ''; return; }
    for (let i; (i = buffer.indexOf('\n')) >= 0;) {
      const line = buffer.slice(0, i).trim(); buffer = buffer.slice(i + 1);
      void Promise.resolve(onCommand(line)).catch(() => send('message The request could not finish. Use Copy a report in the Controller+ tray menu.'));
    }
  });
  child.once('error', onExit);
  child.once('exit', onExit);
  function send(line) { if (child.stdin.writable) child.stdin.write(line.replace(/[\r\n]/g, ' ') + '\n'); }
  return { pid: child.pid, activate: () => send('activate'), send, close: async () => {
    child.removeAllListeners('exit'); child.removeAllListeners('error');
    child.stdin.end();
    if (child.exitCode === null) await new Promise(resolve => {
      const timer = setTimeout(() => { child.kill(); resolve(); }, 2000);
      child.once('exit', () => { clearTimeout(timer); resolve(); });
    });
  } };
}
