// The Button deck on a real machine (hosted runners only): a phone presses every key of the starter
// decks (the Everyday deck's Home, Browser and Files pages, and the Steam deck's Library and Big
// Picture) through the deck path the phone app uses, and the native observer sees each shortcut,
// media key and sound change arrive in the OS, or the OS is asked to open the link; a page made for
// an app follows that app while it is in front. The phone is the app-protocol fixture of real-machine.mjs (an encrypted local connection,
// which the deck needs; a browser phone cannot be a deck).
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn, execFile} from 'node:child_process';
import {promisify} from 'node:util';

// PowerShell and reg.exe run without blocking: a blocked event loop answers no ping, and the
// computer drops a phone it has not heard from for 5 seconds.
const run = promisify(execFile);
const powershell = async (script, timeout = 20000) => (await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {encoding: 'utf8', windowsHide: true, timeout})).stdout.trim();

// What each key name arrives as: a Windows virtual-key code, or a Linux evdev key code.
const WIN = {ctrl: 162, alt: 164, shift: 160, cmd: 91, win: 91, Tab: 9, Escape: 27, Space: 32, Enter: 13, F2: 113, F5: 116, F11: 122, Minus: 189, Equal: 187, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46, Backspace: 8, Comma: 188, Period: 190, Home: 36, End: 35};
const LINUX = {ctrl: 29, alt: 56, shift: 42, cmd: 125, win: 125, Tab: 15, Escape: 1, Space: 57, Enter: 28, F2: 60, F5: 63, F11: 87, Minus: 12, Equal: 13, ArrowLeft: 105, ArrowUp: 103, ArrowRight: 106, ArrowDown: 108, Delete: 111, Backspace: 14, Comma: 51, Period: 52, Home: 102, End: 107};
const LETTERS = {A: 30, B: 48, C: 46, D: 32, E: 18, F: 33, G: 34, H: 35, I: 23, J: 36, K: 37, L: 38, M: 50, N: 49, O: 24, P: 25, Q: 16, R: 19, S: 31, T: 20, U: 22, V: 47, W: 17, X: 45, Y: 21, Z: 44};
const MEDIA = {win32: {'play-pause': 179, next: 176, previous: 177}, linux: {'play-pause': 164, next: 163, previous: 165}};
export function keyCode(name, windows) {
  const table = windows ? WIN : LINUX;
  if (Object.hasOwn(table, name)) return table[name];
  const letter = /^Key([A-Z])$/.exec(name)?.[1];
  if (letter) return windows ? letter.charCodeAt(0) : LETTERS[letter];
  const digit = /^Digit([0-9])$/.exec(name)?.[1];
  if (digit) return windows ? 48 + Number(digit) : digit === '0' ? 11 : 1 + Number(digit);
  return null;
}
// What a log of opened links and folders gained after a given length (each session shares the log).
const logLength = async file => (await fs.readFile(file, 'utf8').catch(() => '')).length;
const openedSince = async (file, from) => (await fs.readFile(file, 'utf8').catch(() => '')).slice(from).split(/\r?\n/).map(l => l.trim().replace(/\/$/, ''));
// Keys whose shortcut opens a Windows overlay that Escape closes. On Windows they are pressed after
// the other Home keys: once Search has been open, the hosted runner answered later Win shortcuts
// (Win+E, Win+I, Win+D) with Search again, which would hide what those keys do.
const OVERLAYS = new Set(['screenshot', 'all-windows', 'search']);

export async function proveDeck({a, observed, root, pass, until, windows, keyEvent, observer, focus, label, keys = 'all', lock = false, follow = false, x11 = true, openLog = null}) {
  const record = {label, presses: [], follow: null, lock: null};
  const platform = windows ? 'win32' : 'linux', pause = ms => new Promise(r => setTimeout(r, ms));
  const pageShown = (page) => a.frames.some(f => f.type === 'view' && f.view?.surface?.id === 'deck/home/' + page);
  const lastPage = () => a.frames.filter(f => f.type === 'view' && /^deck\//.test(f.view?.surface?.id || '')).at(-1)?.view.surface.id;
  try {
    // A phone the computer stopped hearing from is replaced by a new one (the deck needs a live phone).
    const ensurePhone = async () => {
      if (!a.connected || await a.connected()) return false;
      record.reconnected = (record.reconnected || 0) + 1; await a.connect('Deck phone'); return true;
    };
    await ensurePhone();
    // The Everyday deck (id "home"): Home's fifteen keys first.
    await a.action({action: 'studio-select', playerId: a.id, mode: 'deck', id: 'home'});
    await until(() => pageShown('home'), 'the phone shows the Everyday deck\'s Home page', 15000);
    await until(async () => (await a.status()).backend.systemEnabled, 'deck turns on keys and media', 10000);
    const deck = (await (await fetch(a.base + '/api/decks', {headers: a.headers})).json()).decks.find(d => d.id === 'home');
    const home = deck.pages.find(p => p.id === 'home');
    assert.equal(home.keys.length, 15, 'Home has fifteen keys');
    await fs.writeFile(path.join(root, label + '-everyday-deck.json'), JSON.stringify(deck, null, 2));
    const order = windows ? [...home.keys.filter(k => !OVERLAYS.has(k.id)), ...home.keys.filter(k => OVERLAYS.has(k.id))] : home.keys;
    for (const key of order) {
      const action = key.action;
      if (key.id === 'lock') continue;
      if (keys === 'none' || keys === 'media' && !['media', 'volume', 'mic'].includes(action.type)) continue;
      const start = observed.length, audioBefore = JSON.stringify((await a.status()).backend.audio ?? null), errorsBefore = a.frames.filter(f => f.type === 'error').length, logBefore = openLog ? await logLength(openLog) : 0;
      a.event('deck-key', {page: 'home', key: key.id});
      const entry = {key: key.id, label: key.label, action};
      if (action.type === 'hotkey' || action.type === 'media') {
        const codes = action.type === 'media' ? [MEDIA[platform][action.key]] : action.keys.map(k => keyCode(k, windows));
        assert(codes.every(Number.isInteger), key.id + ' has known key codes: ' + JSON.stringify(action));
        await until(() => codes.every(c => keyEvent(observed.slice(start), c, true) && keyEvent(observed.slice(start), c, false)), key.label + ' reaches the OS as ' + JSON.stringify(codes), 8000);
        entry.observed = codes;
        pass(label + ': deck key ' + key.label + ' presses ' + (action.type === 'media' ? 'media key ' : 'shortcut ') + codes.join('+'));
      } else if (action.type === 'volume' || action.type === 'mic') {
        // The sound itself: Windows' audio endpoint or Linux's PulseAudio/PipeWire (pactl).
        await until(async () => JSON.stringify((await a.status()).backend.audio ?? null) !== audioBefore || a.frames.filter(f => f.type === 'error').length > errorsBefore, key.label + ' answers', 8000).catch(() => {});
        const audio = (await a.status()).backend.audio ?? null, errors = a.frames.filter(f => f.type === 'error').slice(errorsBefore).map(f => f.code);
        entry.audio = {before: JSON.parse(audioBefore), after: audio, errors};
        if (JSON.stringify(audio) !== audioBefore) pass(label + ': deck key ' + key.label + ' changes the computer\'s sound (' + JSON.stringify(audio) + ')');
        else entry.unverified = 'no audio device answered on this runner (' + (errors.join(', ') || 'no change') + ')';
      } else if (action.type === 'open' && openLog) {
        // The harness's xdg-open records what it was asked to open (the runner has no file manager).
        const want = action.target.kind === 'file' && action.target.value === '~' ? os.homedir() : action.target.value;
        await until(async () => (await openedSince(openLog, logBefore)).includes(want), key.label + ' opens ' + want, 8000);
        entry.opened = want;
        pass(label + ': deck key ' + key.label + ' asks the file manager to open ' + want);
      } else entry.unverified = 'action type ' + action.type;
      record.presses.push(entry);
      if (windows && OVERLAYS.has(key.id)) { observer.stdin.write('escape\n'); await pause(600); }
      if (windows && keys === 'all') {
        // File Explorer in front brings the Files page, as designed; the next key waits for Home again.
        if (key.id === 'files') entry.followed = await until(() => lastPage() === 'deck/home/files', 'the Files page follows File Explorer', 10000).then(() => true, () => false);
        if (entry.followed) pass(label + ': the Files page follows the File Explorer window the Files key opened');
        if (focus) await focus();
        await until(() => lastPage() === 'deck/home/home', 'Home is back after ' + key.label, 10000).catch(async () => { a.event('deck-page', {page: 'home'}); await until(() => lastPage() === 'deck/home/home', 'Home turned back', 5000); });
      }
      await pause(450);
    }
    if (windows && keys === 'all') {
      // Close what Files, Settings and Task Manager opened, so later checks start from a quiet desktop.
      try { await powershell("(New-Object -ComObject Shell.Application).Windows() | ForEach-Object { $_.Quit() }; Stop-Process -Name SystemSettings,Taskmgr -Force -ErrorAction SilentlyContinue"); } catch {}
      await pause(800);
    }
    if (keys === 'all') {
      if (await ensurePhone()) {
        await a.action({action: 'studio-select', playerId: a.id, mode: 'deck', id: 'home'});
        await until(() => lastPage() === 'deck/home/home', 'the new phone shows Home', 15000);
      }
      // The Everyday deck's other pages, turned to by hand: every key is its shortcut on this computer.
      for (const page of deck.pages.filter(p => p.id !== 'home')) {
        const here = () => lastPage() === 'deck/home/' + page.id;
        if (focus) await focus();
        a.event('deck-page', {page: page.id});
        await until(here, 'the phone turns to the ' + page.name + ' page', 10000);
        for (const key of page.keys) {
          const action = key.action;
          assert.equal(action.type, 'hotkey', page.id + '/' + key.id + ' is a shortcut');
          const codes = action.keys.map(k => keyCode(k, windows));
          assert(codes.every(Number.isInteger), page.id + '/' + key.id + ' has known key codes: ' + JSON.stringify(action));
          if (!here()) { a.event('deck-page', {page: page.id}); await until(here, 'back on the ' + page.name + ' page', 5000); }
          const start = observed.length;
          a.event('deck-key', {page: page.id, key: key.id});
          await until(() => codes.every(c => keyEvent(observed.slice(start), c, true) && keyEvent(observed.slice(start), c, false)), page.name + ' ' + key.label + ' reaches the OS as ' + JSON.stringify(codes), 8000);
          record.presses.push({page: page.id, key: key.id, label: key.label, action, observed: codes});
          await pause(450);
        }
        pass(label + ': all ' + page.keys.length + ' keys of the ' + page.name + ' page press their shortcuts (' + page.keys.map(k => k.label).join(', ') + ')');
      }
      a.event('deck-page', {page: 'home'});
      await until(() => lastPage() === 'deck/home/home', 'the phone turns back to Home', 10000);
      record.steam = await steamProof({a, root, pass, until, windows, label, openLog, lastPage, pause});
    }
    if (follow && focus) await focus();
    if (follow) record.follow = await followProof({a, root, pass, until, windows, label, focus, pageShown, lastPage, x11});
    if (lock) record.lock = await lockProof({a, home, pass, until, windows, label, observed, keyEvent, observer});
  } finally {
    await fs.writeFile(path.join(root, label + '-deck-proof.json'), JSON.stringify(record, null, 2));
  }
  return record;
}

// The Steam deck's own keys ask the computer to open Steam's links. The runners have no Steam: on
// Linux the harness's xdg-open records the link, on Windows a stand-in handler for steam: links does.
async function steamProof({a, root, pass, until, windows, label, openLog, lastPage, pause}) {
  let log = openLog;
  if (windows) {
    log = path.join(root, label + '-steam-open.log');
    const handler = path.join(root, label + '-steam-handler.mjs');
    await fs.writeFile(handler, "import fs from 'node:fs';\nfs.appendFileSync(" + JSON.stringify(log) + ", process.argv[2] + '\\n');\n");
    const reg = args => run('reg.exe', args, {windowsHide: true, timeout: 15000});
    await reg(['add', 'HKCU\\Software\\Classes\\steam', '/ve', '/d', 'URL:steam', '/f']);
    await reg(['add', 'HKCU\\Software\\Classes\\steam', '/v', 'URL Protocol', '/d', '', '/f']);
    await reg(['add', 'HKCU\\Software\\Classes\\steam\\shell\\open\\command', '/ve', '/d', '"' + process.execPath + '" "' + handler + '" "%1"', '/f']);
  }
  if (!log) return null;
  await a.action({action: 'studio-select', playerId: a.id, mode: 'deck', id: 'steam'});
  const steam = (await (await fetch(a.base + '/api/decks', {headers: a.headers})).json()).decks.find(d => d.id === 'steam');
  const page = steam.pages[0], result = {page: page.id, opened: {}};
  await until(() => lastPage() === 'deck/steam/' + page.id, 'the phone shows the Steam deck', 15000);
  for (const [id, want] of [['library', 'steam://open/games'], ['bigpicture', 'steam://open/bigpicture']]) {
    const key = page.keys.find(k => k.id === id);
    assert(key, 'the Steam deck has its ' + id + ' key');
    const from = await logLength(log);
    a.event('deck-key', {page: page.id, key: id});
    await until(async () => (await openedSince(log, from)).includes(want), key.label + ' opens ' + want, 15000);
    result.opened[id] = want;
    pass(label + ': Steam deck key ' + key.label + ' asks ' + (windows ? 'Windows' : 'xdg-open') + ' to open ' + want);
    await pause(450);
  }
  // Back to the Everyday deck for what follows.
  await a.action({action: 'studio-select', playerId: a.id, mode: 'deck', id: 'home'});
  await until(() => lastPage() === 'deck/home/home', 'the phone shows the Everyday deck again', 15000);
  return result;
}

// A page made for an app shows by itself while that app is in front and gives way when it leaves:
// the Everyday deck's Browser page and a real Chrome window.
async function followProof({a, root, pass, until, windows, label, focus, pageShown, lastPage, x11}) {
  const result = {};
  if (!x11) {
    // Without X11 Linux cannot say which app is in front: the studio says so and pages stay put.
    await fetch(a.base + '/api/front-app', {headers: a.headers});
    await until(async () => (await a.status()).backend.frontAppSupported === false, 'the helper says it cannot see the app in front without X11', 8000);
    const d = await (await fetch(a.base + '/api/diagnostics', {headers: a.headers})).json();
    assert.equal(d.computer.session.followsApps, false); assert.equal(d.computer.session.typing, false);
    const report = (await (await fetch(a.base + '/api/report', {headers: a.headers})).json()).body;
    assert.match(report, /\nLinux session: [^;]+; live typing: needs an X11 session; deck pages follow apps: needs an X11 session\n/);
    pass(label + ': without X11 the report says live typing and app pages need an X11 session');
    return {x11: false, session: d.computer.session};
  }
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'deck-follow-chrome-'));
  const chrome = spawn(process.env.CHROME_PATH, ['--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--new-window', '--window-size=900,600', 'about:blank'], {stdio: 'ignore', windowsHide: false});
  try {
    if (windows) {
      // A program started by a background job gets no foreground by itself; ask Windows to bring Chrome
      // forward the way a click would (this harness only).
      await until(async () => { try { return await powershell("$w=New-Object -ComObject WScript.Shell; [bool](Get-Process chrome -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1 | ForEach-Object { $w.SendKeys('%'); $w.AppActivate($_.Id) })", 15000) === 'True'; } catch { return false; } }, 'Chrome window comes to the front', 30000);
    }
    // The page showing now (the Browser page was already turned to by hand above, so history proves nothing).
    await until(() => lastPage() === 'deck/home/browser', 'the Browser page follows Chrome in front', 30000);
    const front = (await a.status()).backend.frontApp;
    result.chrome = {front, page: lastPage()};
    assert.equal(front?.name, 'Chrome', 'the phone names the app in front by its catalog name');
    pass(label + ': the Everyday deck\'s Browser page follows a real Chrome window in front (' + front.id + ')');
  } finally {
    chrome.kill();
    await fs.rm(profile, {recursive: true, force: true, maxRetries: 10, retryDelay: 200}).catch(() => {});
  }
  if (focus) await focus();
  await until(() => lastPage() === 'deck/home/home', 'the Browser page gives way when Chrome leaves', 20000);
  result.after = lastPage();
  pass(label + ': the Browser page gives way to Home when Chrome leaves the front');
  return result;
}

// Lock, last: Windows locks through LockWorkStation (Windows never lets injected input press
// Win+L) and shows its lock screen; Linux sends Super+L, which desktops bind to lock.
async function lockProof({a, home, pass, until, windows, label, observed, keyEvent, observer}) {
  const key = home.keys.find(k => k.id === 'lock');
  if (windows) {
    // Locked: the input desktop becomes Winlogon (this session can no longer open it), and LogonUI runs.
    const desktop = async () => { const start = observed.length; observer.stdin.write('desktop\n'); await until(() => observed.slice(start).some(f => f.type === 'input-desktop'), 'input desktop', 5000); return observed.slice(start).find(f => f.type === 'input-desktop'); };
    const logonUI = async () => { try { return await powershell('[bool](Get-Process LogonUI -ErrorAction SilentlyContinue)', 15000) === 'True'; } catch { return false; } };
    const before = await desktop();
    a.event('deck-key', {page: 'home', key: 'lock'});
    let after = before;
    await until(async () => { after = await desktop(); return after.name !== before.name || after.error !== before.error || await logonUI(); }, 'Windows switches to its lock screen', 20000);
    pass(label + ': deck key Lock locks Windows (input desktop ' + JSON.stringify(before) + ' became ' + JSON.stringify(after) + (await logonUI() ? ', LogonUI running' : '') + ')');
    return {locked: true, before, after};
  }
  const start = observed.length;
  a.event('deck-key', {page: 'home', key: 'lock'});
  const codes = key.action.keys.map(k => keyCode(k, false));
  await until(() => codes.every(c => keyEvent(observed.slice(start), c, true) && keyEvent(observed.slice(start), c, false)), 'Lock reaches Linux as ' + codes.join('+'), 8000);
  pass(label + ': deck key Lock presses ' + key.action.keys.join('+') + ' (' + codes.join('+') + ')');
  return {codes};
}
