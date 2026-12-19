#!/usr/bin/env python3
"""Verify the built executable on its target OS, archive the complete download, then unpack the
archive and check exactly what users download against every released updater."""
import hashlib,json,os,platform,subprocess,tarfile,tempfile,zipfile
from pathlib import Path
import argparse
p=argparse.ArgumentParser();p.add_argument('--target',required=True);args=p.parse_args()
root=Path(__file__).resolve().parents[1];dist=root/'dist'/args.target
info=json.loads((dist/'build.json').read_text());exe=dist/info['file']
sha=lambda file:hashlib.sha256(file.read_bytes()).hexdigest()
assert sha(exe)==info['sha256'],'The build manifest is stale'
with tempfile.TemporaryDirectory(prefix='packaged-self-test-') as state:
 env={**os.environ,'CONTROLLER_PLUS_STATE_DIR':state,'CONTROLLER_PLUS_REMOTE':'0'}
 for name in ['CONTROLLER_PLUS_INPUT_HELPER','CONTROLLER_PLUS_INPUT_HELPER_ARGS']:env.pop(name,None)
 run=subprocess.run([str(exe),'--self-test'],env=env,capture_output=True,text=True,timeout=60)
 result=json.loads(run.stdout.strip()) if run.returncode==0 else {'stdout':run.stdout,'stderr':run.stderr}
 info['runtimeTest']={'status':'passed' if run.returncode==0 and result.get('ok') is True and (not args.target.startswith('linux') or result.get('bundledTools') is True) else 'failed','sha256':sha(exe),'exitCode':run.returncode,'host':platform.platform(),'architecture':platform.machine(),'result':result}
 (dist/'build.json').write_text(json.dumps(info,indent=2)+'\n')
 if info['runtimeTest']['status']!='passed':raise RuntimeError(json.dumps(info['runtimeTest']))
info['packageValidation']=json.loads(subprocess.check_output(['node',str(root/'scripts/check-package.mjs'),args.target],cwd=root,text=True))
(dist/'build.json').write_text(json.dumps(info,indent=2)+'\n')
# Exactly the six files the 1.9.0, 1.11.0 and 1.12.0 updaters know. The ViGEmBus licence is inside
# THIRD-PARTY-NOTICES.txt.
files=['controller-plus.exe' if args.target.startswith('win') else 'controller-plus','LICENSE.md','NODE-LICENSE.txt','THIRD-PARTY-NOTICES.txt','README.txt','build.json']
archive=dist.parent/('ControllerPlus-'+info['version']+'-'+args.target+('.zip' if args.target.startswith('win') else '.tar.gz'))
if args.target.startswith('win'):
 with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
  for name in files:z.write(dist/name,name)
 with zipfile.ZipFile(archive) as z:members=sorted(z.namelist())
else:
 with tarfile.open(archive,'w:gz',compresslevel=6) as tar:
  for name in files:tar.add(dist/name,arcname=name)
 with tarfile.open(archive) as tar:members=sorted(tar.getnames())
assert members==sorted(files),'archive members: '+json.dumps(members)
# The archive itself, unpacked as a user (or an updater) would, through every released reader.
with tempfile.TemporaryDirectory(prefix='unpacked-download-') as temp:
 unpacked=Path(temp)/'Controller+'
 if args.target.startswith('win'):
  with zipfile.ZipFile(archive) as z:z.extractall(unpacked)
 else:
  with tarfile.open(archive) as tar:tar.extractall(unpacked,filter='data')
 archived=json.loads(subprocess.check_output(['node',str(root/'scripts/check-package.mjs'),args.target,str(unpacked)],cwd=root,text=True))
check={'archive':archive.name,'bytes':archive.stat().st_size,'sha256':sha(archive),'members':members,'executableSha256':info['sha256'],'validation':archived}
archive.with_name(archive.name+'.check.json').write_text(json.dumps(check,indent=2)+'\n')
print(json.dumps({'file':str(archive),'bytes':archive.stat().st_size,'sha256':sha(archive),'archiveCheck':check,'executable':info},indent=2))
