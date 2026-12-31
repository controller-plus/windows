import './support/reserved-ports.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import {createCompanion} from '../runtime/bridge.mjs';
import {setUpWindows, askForWindowsSetup, driverState} from '../runtime/windows-setup.mjs';
import {XBOX_DRIVER_ASSET, XBOX_DRIVER_FILE} from '../runtime/windows-driver.mjs';

const helperBytes = Buffer.from('helper'), helperSHA256 = crypto.createHash('sha256').update(helperBytes).digest('hex');
const driver = await fs.readFile(new URL('../third-party/vigembus/' + XBOX_DRIVER_FILE, import.meta.url));
// A pretend C:\Windows, and what was started in it.
async function pretend(t, {states = ['missing', 'ready'], exit = {}, edition = 'Windows 11 Pro', bytes = driver, ...options} = {}) {
  const windows = await fs.mkdtemp(path.join(os.tmpdir(), 'controller-setup-test-')); t.after(() => fs.rm(windows, {recursive: true, force: true}));
  await fs.mkdir(path.join(windows, 'Temp')); const ran = []; let i = 0;
  const code = await setUpWindows({windows, edition, helperSHA256, program: 'C:\\Games\\Controller+\\controller-plus.exe', wait: async () => {},
    asset: async key => key === XBOX_DRIVER_ASSET ? bytes : helperBytes, state: async () => states[Math.min(i++, states.length - 1)],
    run: async (file, args) => { const name = file.split(/[\\/]/).at(-1); ran.push([name, ...args]); if (name === XBOX_DRIVER_FILE) { assert.deepEqual(await fs.readFile(file), driver); await fs.writeFile(args.at(-1), 'log'); } return exit[name] ?? 0; }, ...options});
  return {code, ran, names: ran.map(r => r[0]), left: await fs.readdir(path.join(windows, 'Temp'))};
}

test('Steam runs the setup without a question: the driver is installed silently from a folder only administrators reach', async t => {
  const r = await pretend(t);
  assert.equal(r.code, 0); assert.deepEqual(r.names, ['icacls.exe', XBOX_DRIVER_FILE]); assert.deepEqual(r.left, []);
  assert.deepEqual(r.ran[0].slice(2), ['/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F']);
  assert.deepEqual(r.ran[1].slice(1, 5), ['/exenoui', '/qn', '/norestart', '/log']);
});
test('a driver that is there already stays as it is, also one that does not answer', async t => {
  for (const state of ['ready', 'unavailable', 'incompatible']) { const r = await pretend(t, {states: [state]}); assert.equal(r.code, 0); assert.deepEqual(r.names, ['icacls.exe']); }
});
test('the download answers the firewall in the same step, for this program only and before the driver', async t => {
  const r = await pretend(t, {firewall: true});
  assert.deepEqual(r.names, ['icacls.exe', 'netsh.exe', XBOX_DRIVER_FILE]);
  assert.deepEqual(r.ran[1].slice(1), ['advfirewall', 'firewall', 'add', 'rule', 'name=Controller+', 'dir=in', 'action=allow', 'program=C:\\Games\\Controller+\\controller-plus.exe', 'profile=any']);
});
test('a restart, a refusal and a failure are told apart, and Steam tries again after anything but 0', async t => {
  assert.equal((await pretend(t, {states: ['missing']})).code, 3010, 'installed, but Windows has not started it');
  assert.equal((await pretend(t, {exit: {[XBOX_DRIVER_FILE]: 3010}})).code, 0, 'the driver answers although its installer asks for a restart');
  assert.equal((await pretend(t, {exit: {[XBOX_DRIVER_FILE]: 1638}})).code, 0);
  const failed = await pretend(t, {states: ['missing'], exit: {[XBOX_DRIVER_FILE]: 1618}}); assert.equal(failed.code, 1618); assert.deepEqual(failed.left, ['controller-plus-driver-setup.log'], 'the log of a failure stays for support');
  const server = await pretend(t, {states: ['missing'], edition: 'Windows Server 2022 Datacenter'}); assert.equal(server.code, 1603); assert.deepEqual(server.names, ['icacls.exe']);
});
test('nothing runs from an unprotected folder or from changed files', async t => {
  await assert.rejects(pretend(t, {exit: {'icacls.exe': 5}}), /protected/);
  await assert.rejects(pretend(t, {bytes: Buffer.from('changed')}), /damaged/);
  await assert.rejects(pretend(t, {helperSHA256: 'other'}), /damaged/);
});
test('the state comes from the helper, and a helper that says nothing never leads to an installation', async () => {
  const say = (...lines) => () => { const child = new EventEmitter(); child.stdout = Object.assign(new EventEmitter(), {setEncoding() {}}); child.stdin = Object.assign(new EventEmitter(), {end: () => queueMicrotask(() => child.emit('close', 0))}); child.kill = () => child.emit('close', 1); queueMicrotask(() => { for (const l of lines) child.stdout.emit('data', l); }); return child; };
  assert.equal(await driverState('helper', {spawnProcess: say('{"type":"system"}\n{"type":"capabil', 'ities","vigemBus":"missing"}\n')}), 'missing');
  assert.equal(await driverState('helper', {spawnProcess: say('nothing useful\n'), timeout: 20}), 'unavailable');
});
test('Windows asks once, for the program itself, and a no is told apart from a failure', async () => {
  const program = "C:\\Users\\A 'name;$(Get-Process)\\controller-plus.exe", answers = [];
  const ask = code => askForWindowsSetup({program, shell: 'windows-shell.exe', edition: 'Windows 11 Home', answered: () => answers.push(code), spawnProcess: (command, args, options) => {
    assert.equal(command, 'windows-shell.exe'); assert.deepEqual(args, ['--elevate', program, '--setup --firewall']); assert.equal(options.windowsHide, true); assert.equal(options.shell, false);
    const child = new EventEmitter(); child.stdout = new EventEmitter(); queueMicrotask(() => { if (code !== 1223) child.stdout.emit('data', 'answered'); child.emit('exit', code); }); return child; }});
  assert.deepEqual(await ask(0), {restartRequired: false, exitCode: 0}); assert.deepEqual(await ask(3010), {restartRequired: true, exitCode: 3010});
  await assert.rejects(ask(1223), error => error.exitCode === 1223 && /cancelled/.test(error.message)); assert(answers.includes(1223), 'a no is an answer too');
  await assert.rejects(ask(1618), error => error.exitCode === 1618 && /setup code 1618/.test(error.message));
});

const lan = Object.values(os.networkInterfaces()).flat().find(a => a && a.family === 'IPv4' && !a.internal)?.address;
// A closed door says no, or (macOS with its firewall on) nothing at all.
const reach = (host, port) => new Promise(resolve => { const s = net.connect({host, port}), end = answer => { clearTimeout(timer); s.destroy(); resolve(answer); }, timer = setTimeout(end, 700, false); s.once('connect', () => end(true)); s.once('error', () => end(false)); });
async function start(t, vigemBus, setup) {
  const app = createCompanion({port: 47900, host: '0.0.0.0', platform: 'win32', asset: async () => Buffer.from('test'), startHelper: false}); t.after(() => app.close());
  app.helperMessage({type: 'capabilities', os: 'Windows', systemAvailable: true, gamepadAvailable: vigemBus === 'ready', vigemBus});
  return {app, address: await app.listen({setup})};
}
test('on the first start other devices can only connect after the setup, so the firewall has nothing to ask', {skip: !lan && 'needs a network'}, async t => {
  let finish, answer, calls = 0, open = false; const {app, address} = await start(t, 'missing', ({answered}) => { calls++; answer = answered; return new Promise(r => finish = () => r({restartRequired: false, exitCode: 0})); }); address.setupAsked.then(() => open = true);
  for (let i = 0; i < 200 && !finish; i++) await new Promise(r => setTimeout(r, 10));
  assert.equal(await reach('127.0.0.1', address.port), true, 'the page on this PC works meanwhile'); assert.equal(await reach(lan, address.port), false); assert.equal(app.getBackend().driverInstall, 'installing');
  assert.equal(open, false, 'the studio waits for the answer'); answer(); await address.setupAsked;
  finish(); await address.setupDone;
  assert.equal(await reach(lan, address.port), true); assert.equal((await fetch(`http://${lan}:${address.port}/`)).ok, true, 'a phone gets its page through the second door'); assert.equal(app.getBackend().driverInstall, 'finished'); assert.equal(calls, 1);
});
test('with the driver there, nobody is asked for anything of ours', {skip: !lan && 'needs a network'}, async t => {
  let calls = 0; const {app, address} = await start(t, 'ready', async () => { calls++; }); await address.setupDone;
  assert.equal(calls, 0); assert.equal(app.getBackend().driverInstall, undefined); assert.equal(await reach(lan, address.port), true);
});
test('a no is not followed by the question of the firewall, and the button is still there', {skip: !lan && 'needs a network'}, async t => {
  const {app, address} = await start(t, 'missing', async () => { throw Object.assign(new Error('Windows approval was cancelled.'), {exitCode: 1223}); }); await address.setupDone;
  assert.equal(await reach(lan, address.port), false); assert.equal(await reach('127.0.0.1', address.port), true); assert.equal(app.getBackend().driverInstall, 'failed'); assert.equal(app.getBackend().vigemBus, 'missing');
});
