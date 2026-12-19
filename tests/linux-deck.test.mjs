// The Everyday deck's Linux Home keys meet GNOME's own defaults (Ubuntu's and Debian's desktop,
// read from those releases' schemas and Ubuntu's session overrides on the hosted runners, see
// tests/native/desktop-shortcut-defaults.sh): Lock is Super+L everywhere, Ubuntu binds Ctrl+Alt+D
// to show the desktop, and Files opens the home folder, since no release binds a key to Files.
import './support/reserved-ports.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import {recipeKeys, catalog, shortcutText} from '../runtime/web/deck-catalog.mjs';
import {validateAction} from '../runtime/decks.mjs';
import {run} from '../runtime/deck-actions.mjs';

test('Linux Home keys: Lock and Desktop as Ubuntu binds them, and Files opens the home folder', () => {
  const home = recipeKeys('home', 'linux');
  assert.deepEqual(home.map(k => k.id), ['play-pause', 'previous', 'next', 'volume-down', 'volume-up', 'mute', 'mic', 'switch-app', 'copy', 'paste', 'files', 'undo', 'find', 'desktop', 'lock']);
  const by = Object.fromEntries(home.map(k => [k.id, k]));
  assert.deepEqual(by.lock.action, {type: 'hotkey', keys: ['win', 'KeyL']});
  assert.deepEqual(by.desktop.action, {type: 'hotkey', keys: ['ctrl', 'alt', 'KeyD']});
  assert.equal(shortcutText(by.desktop.action.keys, 'linux'), 'Ctrl+Alt+D');
  // GNOME 46 (Ubuntu 24.04) gives Super+S to Quick Settings: no Linux key claims it is the overview.
  assert.equal(catalog('linux').some(e => e.id === 'all-windows'), false);
  assert.deepEqual(by.files.action, {type: 'open', target: {kind: 'file', value: '~'}});
  assert.equal(catalog('linux').find(e => e.id === 'desktop').name, 'Show the desktop');
  // Windows keeps its own Files shortcut.
  assert.deepEqual(recipeKeys('home', 'win32').find(k => k.id === 'files').action, {type: 'hotkey', keys: ['win', 'KeyE']});
});

test('"~" is a valid file target only as the whole value, and Linux opens the home folder with xdg-open', async () => {
  assert.deepEqual(validateAction({type: 'open', target: {kind: 'file', value: '~'}}), {type: 'open', target: {kind: 'file', value: '~'}});
  for (const value of ['~/Documents', '~root', 'relative/path']) assert.throws(() => validateAction({type: 'open', target: {kind: 'file', value}}), /absolute/i, value);
  const calls = [];
  const execFile = (file, args, options, done) => { calls.push([file, args]); done(null, ''); };
  const result = await run({type: 'open', target: {kind: 'file', value: '~'}}, {platform: 'linux', execFile, native: () => true});
  assert.deepEqual(result, {ok: true});
  assert.deepEqual(calls, [['xdg-open', [os.homedir()]]]);
});
