import "./support/reserved-ports.mjs";
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { installXboxDriver, launchXboxDriverInstaller, driverFailure } from '../runtime/windows-driver.mjs';
import { diagnosticSnapshot, problemReport, driverLine, codeInfo } from '../runtime/diagnostics.mjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

test('installer never launches on other platforms or with modified bundled bytes', async () => {
  let reads = 0, launches = 0;
  const asset = async () => { reads++; return Buffer.from('modified'); };
  const spawnProcess = () => { launches++; throw new Error('must not execute'); };
  await assert.rejects(installXboxDriver({ asset, platform: 'darwin', spawnProcess }), /Windows/);
  assert.equal(reads, 0);
  await assert.rejects(installXboxDriver({ asset, platform: 'win32', spawnProcess }), /damaged/);
  assert.equal(launches, 0);
});

test('elevated installer invocation keeps paths out of PowerShell source and accepts reboot exit codes', async () => {
  const file = "C:\\Users\\A 'name;$(Get-Process)\\driver.exe";
  for (const exitCode of [0, 1641, 3010]) {
    let calls = 0;
    const result = await launchXboxDriverInstaller(file, {
      platform: 'win32',
      spawnProcess: (command, args, options) => {
        calls++;
        assert.match(command, /\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe$/);
        assert(args.includes('-NoProfile'));
        const script = Buffer.from(args.at(-1), 'base64').toString('utf16le');
        assert(script.includes('-Verb RunAs'));
        assert(script.includes('-Wait -PassThru'));
        assert(script.includes('$env:CONTROLLER_PLUS_DRIVER_INSTALLER'));
        assert(!script.includes(file));
        assert.equal(options.shell, false);
        assert.equal(options.env.CONTROLLER_PLUS_DRIVER_INSTALLER, file);
        const child = new EventEmitter();
        queueMicrotask(() => child.emit('exit', exitCode));
        return child;
      },
    });
    assert.equal(calls, 1);
    assert.equal(result.restartRequired, exitCode !== 0);
  }
});

test('installer process failure and cancellation are not reported as success', async () => {
  for (const error of [new Error('spawn failed'), 1, null]) {
    await assert.rejects(launchXboxDriverInstaller('C:\\driver.exe', {
      platform: 'win32',
      spawnProcess: () => {
        const child = new EventEmitter();
        queueMicrotask(() => error instanceof Error ? child.emit('error', error) : child.emit('exit', error));
        return child;
      },
    }));
  }
});


test('Windows PowerShell rebuilds its module path when the app was launched from PowerShell 7', async t => {
  const previous = process.env.PSModulePath;
  process.env.PSModulePath = 'C:\\Program Files\\PowerShell\\7\\Modules';
  t.after(() => { if(previous===undefined)delete process.env.PSModulePath;else process.env.PSModulePath=previous; });
  await launchXboxDriverInstaller('C:\\driver.exe', { platform:'win32', spawnProcess:(command,args,options)=>{
    assert(!Object.keys(options.env).some(key=>key.toLowerCase()==='psmodulepath'));
    const child=new EventEmitter();queueMicrotask(()=>child.emit('exit',0));return child;
  }});
});

test('persistent setup failures distinguish cancellation, Server and security blocks', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'controller-driver-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  for (const [code, productType, message] of [[1223, 1, /cancelled/], [1603, 3, /Windows Server/], [225, 1, /security blocked/]]) {
    await assert.rejects(launchXboxDriverInstaller('C:\\driver.exe', { platform: 'win32', directory, spawnProcess: (file,args,options) => {
      const child = new EventEmitter();
      queueMicrotask(async () => {
        await fs.writeFile(options.env.CONTROLLER_PLUS_DRIVER_RESULT, JSON.stringify({ exitCode: code, windows: { productType } }));
        child.emit('exit', code);
      });
      return child;
    } }), message);
    assert.equal(JSON.parse(await fs.readFile(path.join(directory, 'result.json'))).exitCode, code);
  }
  assert.match(driverFailure(null), /Keys and the mouse still work\. For help, choose Report a problem in Settings\.$/);
});

test('one report: the studio and the tray carry the Xbox controller driver facts, never owner data', () => {
  const backend = { os: 'Windows', phase: 'ready', gamepadAvailable: false, systemAvailable: true, systemEnabled: true, vigemBus: 'missing', driverInstall: 'failed', driverExitCode: 1223,
    driverMessage: 'Setup failed at C:\\Users\\Alice\\Downloads', ownerToken: 'private-token', joinURL: 'private-url', phoneName: 'private-name' };
  const d = diagnosticSnapshot({ backend, platform: 'win32', build: { version: '1.13.0', channel: 'direct' } });
  assert.deepEqual(d.computer.driver, { state: 'missing', setup: 'failed', setupCode: 1223, seen: 'not checked', players: [] });
  const { body } = problemReport(d);
  assert.match(body, /\nXbox controller driver: not installed; last setup did not finish \(code 1223\); Windows sees the controller: not checked\n/);
  assert.match(body, /\nThe driver setup log is saved as windows-driver\\install\.log in Controller\+'s data folder\.\n/);
  assert.deepEqual(d.computer.codes.map(c => [c.code, c.action]), [['D2', 'Install the Xbox controller driver from the studio, or choose keys for those buttons. Keys and the mouse work.']]);
  for (const secret of ['Alice', 'private-token', 'private-url', 'private-name']) assert(!JSON.stringify(d).includes(secret) && !body.includes(secret), secret);
  // A driver Windows sees: the XInput player its ring shows.
  const seen = diagnosticSnapshot({ backend: { ...backend, vigemBus: 'ready', gamepadAvailable: true, driverInstall: 'finished', driverExitCode: 0, controllerCheck: { confirmed: true, players: [{ player: 0, slot: 0 }, { player: 1, slot: 'x' }] } }, platform: 'win32' });
  assert.equal(driverLine(seen.computer.driver), 'Xbox controller driver: installed; last setup finished (code 0); Windows sees the controller: yes (XInput player 1)');
  assert.equal(codeInfo('D1', 'Windows').action, 'Quit and reopen Controller+. Windows needs no setting for keys and the mouse.');
  assert.equal(diagnosticSnapshot({ backend: { os: 'Linux' }, platform: 'linux' }).computer.driver, undefined);
});
