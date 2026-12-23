// A deck page follows the app in front by what the computer reports for it: the program file on
// Windows (chrome.exe), the window class on Linux (Google-chrome). The app picker therefore gives
// every app the id a page must store to follow it, besides the launcher it opens.
import './support/reserved-ports.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {shortcutProgram, installedApps} from '../runtime/apps.mjs';
import {followsApp} from '../runtime/decks.mjs';
import {everydayPages, recipeForApp} from '../runtime/web/deck-catalog.mjs';

const CLSID = Buffer.from('0114020000000000c000000000000046', 'hex');
function header(flags) { const b = Buffer.alloc(0x4c); b.writeUInt32LE(0x4c, 0); CLSID.copy(b, 4); b.writeUInt32LE(flags, 0x14); return b; }
const z = (text) => Buffer.from(text + '\0', 'latin1');
const counted = (text) => { const b = Buffer.alloc(2); b.writeUInt16LE(text.length); return Buffer.concat([b, Buffer.from(text, 'utf16le')]); };
// A shortcut whose LinkInfo names the program's local path, as installers write them.
function localShortcut(file) {
  const volume = Buffer.alloc(0x11); volume.writeUInt32LE(0x11, 0); volume.writeUInt32LE(3, 4); volume.writeUInt32LE(0x10, 12);
  const info = Buffer.alloc(0x1c), base = z(file), suffix = z('');
  info.writeUInt32LE(0x1c, 4); info.writeUInt32LE(1, 8); info.writeUInt32LE(0x1c, 12);
  info.writeUInt32LE(0x1c + volume.length, 16); info.writeUInt32LE(0x1c + volume.length + base.length, 24);
  const body = Buffer.concat([info, volume, base, suffix]); body.writeUInt32LE(body.length, 0);
  const idList = Buffer.from([4, 0, 0, 0, 0, 0]); // IDListSize 4, then a terminator
  return Buffer.concat([header(0x01 | 0x02 | 0x80), idList, body]);
}
// A shortcut with only its name and a relative path (Unicode strings).
const relativeShortcut = (name, relative) => Buffer.concat([header(0x04 | 0x08 | 0x80), counted(name), counted(relative)]);

test('Windows: a Start-menu shortcut gives the program Windows reports while it is in front', () => {
  assert.equal(shortcutProgram(localShortcut('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')), 'chrome.exe');
  assert.equal(shortcutProgram(relativeShortcut('Firefox', '..\\..\\..\\Program Files\\Mozilla Firefox\\firefox.exe')), 'firefox.exe');
  assert.equal(shortcutProgram(Buffer.concat([header(0x01), Buffer.from([2, 0, 0, 0])])), '', 'a store app names no program');
  assert.equal(shortcutProgram(localShortcut('C:\\Docs\\notes.txt')), '', 'a document is not a program');
  assert.equal(shortcutProgram(Buffer.from('not a shortcut')), '');
  assert.equal(shortcutProgram(header(0x02).subarray(0, 0x50)), '', 'a cut-off file reads as unknown');
  // What it is for: a page made from Chrome's shortcut follows Chrome and gets the Browser keys.
  assert.equal(recipeForApp('chrome.exe', 'win32'), 'browser');
  assert(followsApp({followApp: {windows: 'chrome.exe'}}, 'win32', 'Chrome.EXE'));
});

test('Linux: a launcher gives its window class; pages follow it ignoring case, as window classes are capitalised', async t => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'apps-follow-'));
  t.after(() => fs.rm(home, {recursive: true, force: true}));
  const dir = path.join(home, 'share/applications');
  await fs.mkdir(dir, {recursive: true});
  await fs.writeFile(path.join(dir, 'google-chrome.desktop'), '[Desktop Entry]\nType=Application\nName=Google Chrome\nExec=/usr/bin/google-chrome-stable %U\n');
  await fs.writeFile(path.join(dir, 'code.desktop'), '[Desktop Entry]\nType=Application\nName=Visual Studio Code\nExec=/usr/share/code/code %F\nStartupWMClass=Code\n');
  const apps = await installedApps({platform: 'linux', home, env: {XDG_DATA_HOME: path.join(home, 'share')}});
  const mine = apps.filter(a => a.value.startsWith(dir));
  assert.deepEqual(mine.map(a => [a.name, a.follow]), [['Google Chrome', 'google-chrome'], ['Visual Studio Code', 'Code']]);
  // The helper reports WM_CLASS's class: Google-chrome, Code, Org.gnome.Nautilus.
  for (const [page, reported] of [['browser', 'Google-chrome'], ['files', 'Org.gnome.Nautilus']]) {
    const found = everydayPages('linux').find(p => p.id === page);
    assert(found, page + ' page exists on Linux');
    assert(followsApp(found, 'linux', reported), page + ' follows ' + reported);
  }
  assert(followsApp({followApp: {linux: 'Code'}}, 'linux', 'code'));
  assert(!followsApp({followApp: {mac: 'com.google.Chrome'}}, 'linux', 'Google-chrome'), 'another computer\'s field is not used');
  assert(followsApp({followApp: {mac: 'com.apple.Safari'}}, 'darwin', 'com.apple.Safari'));
});

// Where Linux keeps launchers, as each package system writes them: Flatpak exports links, snapd names
// its files snap_app.desktop, and a launcher in the home folder stands for the system's.
test('the app list has Flatpak and snap apps, and a launcher in the home folder replaces the system one', async (t) => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-apps-linux-'));
  t.after(() => fs.rm(home, {recursive: true, force: true}));
  const launcher = (name, more = '') => `[Desktop Entry]\nType=Application\nName=${name}\nExec=run %U\n${more}\n[Desktop Action new]\nName=New\n`;
  const write = async (file, text) => { await fs.mkdir(path.dirname(path.join(home, file)), {recursive: true}); await fs.writeFile(path.join(home, file), text); };
  await write('.local/share/applications/editor.desktop', launcher('My editor'));
  await write('.local/share/applications/hidden.desktop', launcher('Hidden', 'NoDisplay=true'));
  await write('system/applications/editor.desktop', launcher('Editor'));
  await write('system/applications/hidden.desktop', launcher('System app you hid'));
  await write('snapd/desktop/applications/firefox_firefox.desktop', launcher('Firefox', 'X-SnapInstanceName=firefox'));
  await write('flatpak/app/com.discordapp.Discord.desktop', launcher('Discord', 'StartupWMClass=discord'));
  const link = path.join(home, 'flatpak/exports/share/applications/com.discordapp.Discord.desktop');
  await fs.mkdir(path.dirname(link), {recursive: true});
  // Windows lets only administrators make links; the list is Linux's.
  await fs.symlink('../../../app/com.discordapp.Discord.desktop', link).catch(() => fs.copyFile(path.join(home, 'flatpak/app/com.discordapp.Discord.desktop'), link));
  const dirs = ['system', 'snapd/desktop', 'flatpak/exports/share', 'missing'].map(d => path.join(home, d));
  const apps = (await installedApps({platform: 'linux', home, env: {XDG_DATA_DIRS: [...dirs, 'relative'].join(path.delimiter)}})).filter(a => a.value.startsWith(home));
  assert.deepEqual(apps.map(a => [a.name, a.follow]), [['Discord', 'discord'], ['Firefox', 'firefox'], ['My editor', 'editor']]);
  assert.equal(apps[0].value, link, 'the key opens the launcher Flatpak exports');
});
