import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.platform,'win32');
const root=path.resolve('build/real-machine'),exe=path.resolve('dist/win-x64/controller-plus.exe'),fixture=path.resolve('build/window-fixture.exe');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label,ms=15000){const end=Date.now()+ms;while(Date.now()<end){const value=await fn();if(value)return value;await pause(100);}throw Error('Timed out: '+label);}
const summary={checks:[],browser:'headless Chrome only',visibleBrowser:'not tested; native fixture tests window lifecycle'};
function pass(text){summary.checks.push(text);console.log('PASS '+text);}
function ps(script){return execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true}).trim();}
const processes=()=>JSON.parse(ps("@(Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name) | ConvertTo-Json -Compress"));
async function launch(browser,headless=false){
 const state=await fs.mkdtemp(path.join(os.tmpdir(),'controller-golden-'));
 const env={...process.env,CONTROLLER_PLUS_STATE_DIR:state,CONTROLLER_PLUS_PORT:'49800',CONTROLLER_PLUS_TLS_PORT:'49801',CONTROLLER_PLUS_REMOTE:'0',CONTROLLER_PLUS_NO_PAIRINGS:'1',CONTROLLER_PLUS_SHELL_BROWSER:browser};
 if(headless)env.CONTROLLER_PLUS_SHELL_HEADLESS='1';else delete env.CONTROLLER_PLUS_SHELL_HEADLESS;
 const c=spawn(exe,['--json'],{env,windowsHide:true,stdio:['pipe','pipe','pipe']}),frames=[];let buffer='';
 c.stdout.on('data',chunk=>{buffer+=chunk;for(let i;(i=buffer.indexOf('\n'))>=0;){const line=buffer.slice(0,i);buffer=buffer.slice(i+1);try{frames.push(JSON.parse(line));}catch{}}});
 c.stderr.on('data',()=>{});c.on('error',e=>{throw e;});
 const ready=await until(()=>frames.find(f=>f.type==='ready'),'GUI-subsystem app serves studio');
 await until(()=>frames.some(f=>f.event==='opened'),'shell starts app mode');
 async function second(args=[]){const child=spawn(exe,args,{env,windowsHide:true,stdio:'ignore'});assert.equal(await new Promise(r=>child.once('exit',r)),0);}
 async function quit(){await second(['--quit']);await until(()=>c.exitCode!==null,'clean app exit');assert.equal(c.exitCode,0);await fs.rm(state,{recursive:true,force:true,maxRetries:20,retryDelay:300});}
 return {c,frames,ready,env,second,quit};
}
let app;
try{
 const bytes=await fs.readFile(exe),pe=bytes.readUInt32LE(0x3c);assert.equal(bytes.readUInt16LE(pe+24+68),2);pass('download executable uses GUI subsystem, with no console on double-click');
 const version=JSON.parse(await fs.readFile('package.json','utf8')).version;
 const list=ps("Add-Type -AssemblyName System.IO.Compression.FileSystem; $z=[IO.Compression.ZipFile]::OpenRead((Resolve-Path 'dist/ControllerPlus-"+version+"-win-x64.zip')); @($z.Entries.FullName) | ConvertTo-Json -Compress; $z.Dispose()");
 // Exactly the six files every released updater (1.9.0 onwards) knows; the driver licence is in the notices.
 const entries=JSON.parse(list);assert.deepEqual(entries.slice().sort(),['LICENSE.md','NODE-LICENSE.txt','README.txt','THIRD-PARTY-NOTICES.txt','build.json','controller-plus.exe']);
 assert((await fs.readFile('dist/win-x64/THIRD-PARTY-NOTICES.txt','utf8')).includes('Nefarius Software Solutions'));pass('ZIP has one executable and six files; the driver licence is in the notices');
 app=await launch(fixture);
 await until(()=>app.frames.some(f=>f.event==='window-ready'),'native app window title and icon');
 let tree=processes(),shell=tree.find(p=>p.ParentProcessId===app.c.pid&&p.Name==='windows-shell.exe');assert(shell);
 let browser=tree.find(p=>p.ParentProcessId===shell.ProcessId&&p.Name==='window-fixture.exe');assert(browser);
 const window=JSON.parse(execFileSync(fixture,['--inspect',String(browser.ProcessId)],{encoding:'utf8'}));assert(window.some(w=>w.visible&&w.icon&&w.title==='Controller+'));
 await fs.writeFile(path.join(root,'shell-process-tree.json'),JSON.stringify({app:app.c.pid,shell,browser,window},null,2));pass('shell child owns a separate app-mode window with Controller+ title and icon');
 execFileSync(fixture,['--minimize',String(browser.ProcessId)]);
 await app.second();await until(()=>app.frames.some(f=>f.event==='activated'),'second launch activates existing window');
 const restored=JSON.parse(execFileSync(fixture,['--inspect',String(browser.ProcessId)],{encoding:'utf8'}));assert(restored.some(w=>!w.minimized&&w.foreground));
 assert.equal(processes().filter(p=>p.Name==='window-fixture.exe').length,1);pass('second launch exits and activates the existing studio');
 await app.second(['--copy-report']);await until(()=>app.frames.some(f=>f.event==='copied'),'native report copies to clipboard');
 // The tray copies the studio's Report a problem word for word, with the driver's facts in its details.
 // The clipboard holds Windows line ends; the fixture's console output adds its own carriage return.
 const raw=execFileSync(fixture,['--clipboard'],{encoding:'utf8'}),copied=raw.replace(/\r+\n/g,'\n');await fs.writeFile(path.join(root,'tray-report.txt'),raw);
 assert.match(raw,/^To: hello@controller\.plus\r+\n/,'Windows line ends');assert.match(copied,/^To: hello@controller\.plus\nSubject: Controller\+ desktop /);assert.match(copied,/\nXbox controller driver: [a-z]/);assert.match(copied,/Windows sees the controller: (yes|not yet|not checked)/);assert.match(copied,/\nSystem: Windows (10|11|Server) \(build \d+\)/);
 assert(!copied.includes(new URL(app.ready.ownerURL).hash.slice(1)));pass('native Copy a report copies the studio report with the Xbox controller driver facts');
 execFileSync(fixture,['--close',String(browser.ProcessId)]);await pause(800);assert.equal(app.c.exitCode,null);pass('closing studio leaves input running with its tray host');
 const count=app.frames.filter(f=>f.event==='opened').length;await app.second();await until(()=>app.frames.filter(f=>f.event==='opened').length>count,'tray reopens studio');
 tree=processes();const owned=[...tree.filter(p=>p.ParentProcessId===app.c.pid||p.ParentProcessId===shell.ProcessId).map(p=>p.ProcessId),app.c.pid];
 await app.quit();app=null;await until(()=>owned.every(pid=>!processes().some(p=>p.ProcessId===pid)),'shell, helper and window all exit');pass('Quit releases core, helper, tray and studio processes');
 const chrome=[process.env.ProgramFiles,process.env['ProgramFiles(x86)']].map(p=>path.join(p||'','Google/Chrome/Application/chrome.exe'));
 let browserPath;for(const file of chrome)if((await fs.stat(file).catch(()=>null))?.isFile()){browserPath=file;break;}assert(browserPath,'Chrome installed');
 app=await launch(browserPath,true);
 const targets=await until(async()=>{try{const r=await fetch('http://127.0.0.1:49809/json/list');const t=await r.json();return t.find(t=>t.type==='page'&&t.title.includes('Controller+'))&&t;}catch{}},'headless Chrome renders packaged studio',25000);
 await fs.writeFile(path.join(root,'headless-chrome.json'),JSON.stringify(targets.map(t=>({title:t.title,type:t.type,studio:new URL(t.url).pathname==='/desktop'})),null,2));pass('real headless Chrome renders packaged studio with Controller+ title');
 // Close the dedicated headless browser via CDP before quitting the shell.
 const {WebSocket}=await import('ws');const info=await(await fetch('http://127.0.0.1:49809/json/version')).json();
 const ws=new WebSocket(info.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.once('open',r);ws.once('error',j);});ws.send(JSON.stringify({id:1,method:'Browser.close'}));await new Promise(r=>ws.once('close',r));
 await app.quit();app=null;
}catch(error){summary.error=error.stack;process.exitCode=1;console.error(error.stack);}
finally{if(app)await app.quit().catch(()=>app.c.kill());await fs.writeFile(path.join(root,'windows-golden.json'),JSON.stringify(summary,null,2));}
