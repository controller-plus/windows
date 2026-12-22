import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {restoreRelease} from './released.mjs';
import {fileURLToPath} from 'node:url';
export const RELEASE_1_11_0 = '1.11.0';
export const RELEASE_1_12_0 = '1.12.0';
export async function legacyRuntime(t, version = RELEASE_1_11_0, {originalStudio = false} = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'controller-plus-' + version + '-'));
  t.after(() => fs.rm(directory, {recursive:true, force:true}));
  const cwd = fileURLToPath(new URL('../../', import.meta.url));
  await restoreRelease(directory, version);
  await fs.symlink(await fs.realpath(path.join(cwd, 'node_modules')), path.join(directory, 'node_modules'), 'junction');
  if (!originalStudio) {
    // Drive the original bridge with synthetic phones, without native input.
    await fs.mkdir(path.join(directory,'tests/support'), {recursive:true});
    await fs.copyFile(path.join(cwd,'tests/support/desktop-review-fixture.mjs'),path.join(directory,'tests/support/desktop-review-fixture.mjs'));
  }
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
