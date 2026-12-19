// Read-only checks of a download against every updater that will meet it: this version's reader
// and the released 1.9.0, 1.11.0 and 1.12.0 readers. Desktop 1.9.0 users update straight to this
// release, and the 1.9.0 reader refuses a download holding any file it does not know, so the
// download holds exactly six files and the driver's licence travels inside the notices.
//
// usage: node scripts/check-package.mjs <target> [folder]
//   folder defaults to dist/<target>; attest-package.py also passes the unpacked archive.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import * as current from '../runtime/update-install.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),target=process.argv[2];
assert(/^(win-x64|linux-(x64|arm64))$/.test(target));
const windows=target==='win-x64',platform=windows?'win32':'linux';
// This repository's released readers, by the version that shipped them.
const READERS=windows?{'1.9.0':'a1a2cf3','1.11.0':'b484467','1.12.0':'bc09007'}:{'1.9.0':'a0117f9','1.11.0':'96a7f85','1.12.0':'e484ac8'};
const executable=windows?'controller-plus.exe':'controller-plus';
const FILES=[executable,'LICENSE.md','NODE-LICENSE.txt','README.txt','THIRD-PARTY-NOTICES.txt','build.json'].sort();
const folder=path.resolve(process.argv[3]||path.join(root,'dist',target)),unpacked=!!process.argv[3];
const info=JSON.parse(await fs.readFile(path.join(folder,'build.json'),'utf8'));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const text=bytes=>bytes.toString('utf8').replaceAll('\r\n','\n').trim();
assert.equal(info.file,executable);assert.equal(info.target,target);assert.equal(info.channel,'direct');
assert.equal(info.version,JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8')).version,'build.json names this version');
assert.equal(sha(await fs.readFile(path.join(folder,info.file))),info.sha256);
assert.deepEqual((await fs.readdir(folder)).sort(),FILES,'the download holds exactly the six files every released updater knows');
const notices=text(await fs.readFile(path.join(folder,'THIRD-PARTY-NOTICES.txt')));
const licence=await fs.readFile(path.join(root,'runtime/games/bumper-circuit/LICENSE.md'));
assert(notices.includes(text(licence)),'Bumper Circuit terms must be included verbatim');
if(windows)assert(notices.includes(text(await fs.readFile(path.join(root,'third-party/vigembus/LICENSE.txt')))),'the ViGEmBus driver licence must be included verbatim');
const manifest=unpacked?null:await fs.readFile(path.join(root,'build/package',target,'manifest.json'),'utf8').then(JSON.parse).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
const gameLicenseAssetHash=manifest?.files['games/bumper-circuit/LICENSE.md']||info.packageValidation?.gameLicenseAssetHash;
assert(gameLicenseAssetHash,'The native build must record the embedded game licence');
if(manifest)assert.equal(gameLicenseAssetHash,sha(licence));
// Readers and their state folders live outside the folder they check: an install folder that holds
// the state folder (or the other way round) is refused by design.
const temp=await fs.mkdtemp(path.join(os.tmpdir(),'package-readers-'));
const readers={};
try {
 const state=path.join(temp,'state');await fs.mkdir(state);
 const check=async(name,reader)=>{
  assert.equal(await reader.validateUnpacked({root:folder,offer:info,platform}),folder,name+' reader accepts the download');
  assert.equal(await reader.inspectInstall({build:info,execPath:path.join(folder,info.file),platform,stateDirectory:state}),await fs.realpath(folder),name+' reader accepts it as an install');
  readers[name]='passed';
 };
 await check('current',current);
 for(const [version,revision] of Object.entries(READERS)){
  const dir=path.join(temp,'reader-'+version);await fs.mkdir(dir);
  for(const name of ['update-install.mjs','update-network.mjs','update-helpers.mjs','brand.json'])await fs.writeFile(path.join(dir,name),execFileSync('git',['show',revision+':runtime/'+name],{cwd:root}));
  await check(version+' ('+revision+')',await import(pathToFileURL(path.join(dir,'update-install.mjs'))));
 }
 console.log(JSON.stringify({status:'passed',checked:unpacked?'unpacked archive':'dist folder',readers,releasedReaders:READERS,sha256:info.sha256,gameLicenseAssetHash,gameLicenseInNotices:true,...(windows?{driverLicenceInNotices:true}:{}),files:FILES}));
} finally {await fs.rm(temp,{recursive:true,force:true});}
