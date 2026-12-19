import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
const exec = promisify(execFile);
// The actual released reader/exporter, not a model of its schema.
// This repository's own releases: b484467 is Windows 1.11.0; bc09007 is Windows 1.12.0 (two profile
// stores: presets.json and profiles.json).
export const RELEASE_1_11_0 = 'b484467';
export const RELEASE_1_12_0 = 'bc09007';
export async function legacyRuntime(t, revision = RELEASE_1_11_0) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'controller-plus-' + revision + '-'));
  t.after(() => fs.rm(directory, {recursive:true, force:true}));
  const cwd = fileURLToPath(new URL('../../', import.meta.url));
  const archive = path.join(directory, 'source.tar');
  await exec('git', ['archive', revision, '--output', archive], {cwd});
  await exec('tar', ['-xf', archive, '-C', directory]);
  await fs.symlink(await fs.realpath(path.join(cwd, 'node_modules')), path.join(directory, 'node_modules'), 'junction');
  // The portable fixture drives the released bridge and stores, without native input.
  await fs.copyFile(path.join(cwd,'tests/support/desktop-review-fixture.mjs'),path.join(directory,'tests/support/desktop-review-fixture.mjs'));
  return directory;
}

export async function legacyKeyExport(directory, preset) {
  const source = await fs.readFile(path.join(directory,'runtime/web/preset-editor.mjs'),'utf8');
  const body = source.match(/\$\("preset-export"\)\.addEventListener\("click", \(\) => \{([\s\S]*?)\n  \}\);/)[1];
  let blob;
  // Execute the old click handler verbatim. Only the download sink is replaced.
  new Function('current','Blob','URL','document','setTimeout','selected',body)(
    () => preset, Blob,
    {createObjectURL(value){blob=value;return 'blob:fixture';},revokeObjectURL(){}},
    {createElement(){return {click(){}};}}, () => {}, preset.id,
  );
  return JSON.parse(await blob.text());
}
