// Limit the failure to the test store's temporary writes. Windows chmod does
// not remove directory write access, and a privileged runner can ignore it.
import fs from 'node:fs/promises';
import path from 'node:path';

export function pairingWriteFailure(t, directory) {
  let blocked = false;
  const temp = path.resolve(directory, 'pairings.json.' + process.pid + '.tmp');
  const writeFile = fs.writeFile;
  t.mock.method(fs, 'writeFile', async function (file, ...args) {
    if (blocked && typeof file === 'string' && path.resolve(file) === temp)
      throw Object.assign(new Error('Test directory is read-only'), {code: 'EACCES', syscall: 'open'});
    return writeFile.call(this, file, ...args);
  });
  return {
    readOnly() { blocked = true; },
    writable() { blocked = false; },
  };
}
