// The archived ViGEmBus 1.22.0 stays pinned, documented and owner-approved, with a written
// retirement plan. Reads files only: no installer is executed.
import './support/reserved-ports.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';

const PIN = '89220a7865076b342892f98865f3499fb7c4cfd673159e89d352c360fd014c6a';
const read = file => fs.readFile(new URL('../' + file, import.meta.url), 'utf8');

test('the bundled ViGEmBus installer matches the pin that the build, runtime and notes share', async () => {
  const bytes = await fs.readFile(new URL('../third-party/vigembus/ViGEmBus_1.22.0_x64_x86_arm64.exe', import.meta.url));
  assert.equal(bytes.length, 6278576);
  assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), PIN);
  for (const file of ['scripts/build.py', 'runtime/windows-driver.mjs', 'third-party/vigembus/README.txt']) assert.match(await read(file), new RegExp(PIN), file);
  assert.match(await read('third-party/vigembus/LICENSE.txt'), /BSD 3-Clause License/);
});

test('the maintenance and retirement plan names its checks, fallback and stop-shipping action', async () => {
  const notes = await read('third-party/vigembus/README.txt');
  assert.match(notes, /Maintenance and retirement/);
  assert.match(notes, /docs\/windows-release\.md/);
  assert.match(notes, /Copyright \(c\) 2016-2020, Nefarius Software Solutions e\.U\./);
  const release = await read('docs/windows-release.md');
  const plan = release.slice(release.indexOf('## ViGEmBus maintenance and retirement'), release.indexOf('## Code signing'));
  assert.ok(plan.length > 200, 'the plan section exists before Code signing');
  for (const words of [/archived upstream/, /Checks before every Windows release/, /vulnerable driver blocklist/, /Memory integrity/, /advisories/, /vJoy/, /Stop shipping the installer/, /owner's explicit approval/, /never modified, repackaged or re-signed/])
    assert.match(plan, words);
});

test('public docs point at files in this repository, not private CI run links', async () => {
  for (const file of ['README.md', 'docs/windows-release.md', 'third-party/vigembus/README.txt'])
    assert.doesNotMatch(await read(file), /github\.com\/kaansoral|actions\/runs\//, file);
});
