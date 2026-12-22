// Fixed compatibility inputs. Source exports have no .git directory, and the
// public repository starts after these versions shipped.
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const base = fileURLToPath(new URL('../fixtures/released/', import.meta.url));
const releases = JSON.parse(await readFile(path.join(base,'files.json'),'utf8'));
export const updaterVersions = Object.freeze(['1.9.0','1.11.0','1.12.0']);
const readers = ['brand.json','update-helpers.mjs','update-install.mjs','update-network.mjs'].map(n=>'runtime/'+n);

export async function restoreRelease(directory, version, {updaterOnly = false} = {}) {
  if (!Object.hasOwn(releases,version)) throw new Error('Unknown release '+version);
  const files = releases[version];
  for (const name of updaterOnly ? readers : Object.keys(files)) {
    if (!/^(runtime|tests\/support)\/[\w./-]+$/.test(name) || name.includes('..')) throw new Error('Invalid fixture path');
    const {source,sha256,finalBlankLine} = files[name];
    if (!Object.hasOwn(releases,source)) throw new Error('Missing fixture version '+source);
    const bytes = await readFile(path.join(base,source,name));
    // Two historical files had an extra newline at EOF. Recreate the exact release bytes.
    const data = finalBlankLine ? Buffer.concat([bytes,Buffer.from('\n')]) : bytes;
    if (createHash('sha256').update(data).digest('hex') !== sha256)
      throw new Error('Release '+version+' fixture changed: '+name);
    const dest = path.join(directory,name);
    await mkdir(path.dirname(dest),{recursive:true});
    await writeFile(dest,data,{flag:'wx'});
  }
}
