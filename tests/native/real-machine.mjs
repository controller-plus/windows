import {proveStudio} from './studio-phone.mjs';
import {proveDeck} from './deck-proof.mjs';
import {usageReceiver,proveUsage,proveSilence} from './usage-proof.mjs';
// Real system input is permitted only on the disposable GitHub-hosted runners.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import {WebSocket} from 'ws';
import {localIdentity} from '../../runtime/identity.mjs';
import { XBOX_DRIVER_FILE, XBOX_DRIVER_SHA256 } from '../../runtime/windows-driver.mjs';
import crypto from 'node:crypto';

assert.equal(process.env.GITHUB_ACTIONS,'true','This test posts real input; run it only on GitHub hosted machines.');
assert(['linux','win32'].includes(process.platform));
const windows=process.platform==='win32', extension=windows?'.exe':'', target=process.env.CONTROLLER_PLUS_TEST_TARGET||(windows?'win-x64':'linux-'+process.arch);
const root=path.resolve('build/real-machine');await fs.mkdir(root,{recursive:true});
const summary={platform:process.platform,checks:[],defects:[]}, children=new Set(), sockets=new Set();
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label,timeout=10000){const end=Date.now()+timeout;while(Date.now()<end){if(await fn())return;await pause(20);}throw Error('Timed out: '+label);}
function pass(label){console.log('PASS '+label);summary.checks.push(label);}
function child(file,args=[],options={}){const c=spawn(file,args,{stdio:['pipe','pipe','pipe'],windowsHide:true,...options});children.add(c);c.on('error',e=>{c.failure=e.message;});c.on('close',()=>children.delete(c));return c;}
function lines(stream,handle){let buffer='';stream.on('data',chunk=>{buffer+=chunk;for(let i;(i=buffer.indexOf('\n'))>=0;){const line=buffer.slice(0,i).trim();buffer=buffer.slice(i+1);if(line)handle(line);}});}
function json(c,handle){lines(c.stdout,line=>{try{handle(JSON.parse(line));}catch(error){if(error instanceof SyntaxError)console.log('Non-JSON helper output');else throw error;}});}
async function stop(c){if(!c||c.exitCode!==null)return;c.stdin.end();await Promise.race([new Promise(r=>c.once('close',r)),pause(1200)]);if(c.exitCode===null)c.kill();}
const observer=child(path.resolve('build/native-observer'+extension)), observed=[];
json(observer,f=>{observed.push(f);void fs.appendFile(path.join(root,'native-events.jsonl'),JSON.stringify(f)+'\n');});
lines(observer.stderr,line=>console.log('Observer: '+line));
const version=JSON.parse(await fs.readFile('package.json','utf8')).version;
const keyEvent=(records,code,down,extended)=>records.some(f=>windows?f.type==='key'&&f.vk===code&&f.down===down&&(extended===undefined||f.extended===extended):f.type==='evdev'&&f.eventType===1&&f.code===code&&f.value===(down?1:0));
const keyHeld=(records,code)=>windows?records.some(f=>f.type==='async-key'&&f.vk===code&&f.down):keyEvent(records,code,true);
// The observer takes the foreground. A shell overlay that kept it (Windows Search can) is closed with
// Escape and the observer asks again, a few times, before this counts as a failure.
async function focus(){for(let attempt=0;attempt<6;attempt++){const start=observed.length;observer.stdin.write('clear\n');await until(()=>observed.slice(start).some(f=>f.type==='cleared'),'the observer answers');if(!windows||observed.slice(start).find(f=>f.type==='cleared').focused){await pause(100);return;}if(attempt<5){observer.stdin.write('escape\n');await pause(700);}}throw Error('Timed out: verified foreground text receiver');}
async function check(label,fn){try{await fn();}catch(error){summary.defects.push(label+': '+error.message);console.error(error.stack);}}
async function helper(){const frames=[],c=child(path.resolve('build/package/'+target+'/controller-input-helper'+extension));json(c,f=>{frames.push(f);void fs.appendFile(path.join(root,'helper.jsonl'),JSON.stringify(f)+'\n');});lines(c.stderr,line=>console.log('Helper: '+line));await until(()=>frames.some(f=>f.type==='capabilities'),'helper probe');return {c,frames,send:f=>c.stdin.write(JSON.stringify(f)+'\n')};}
// Windows reserves some high ports for Hyper-V. Probe the actual bind address,
// while staying inside the same allowed test range as the local checks.
let nextNativePort=48000;
async function availableNativePort(){
 while(nextNativePort<=49999){
  const port=nextNativePort++;if(port===48210||port>=48600&&port<=48699)continue;
  const server=net.createServer();
  const free=await new Promise((resolve,reject)=>{server.once('error',error=>['EACCES','EADDRINUSE'].includes(error.code)?resolve(false):reject(error));server.listen({port,host:'0.0.0.0',exclusive:true},()=>server.close(()=>resolve(true)));});
  if(free)return port;
 }
 throw Error('No available native-test port in the allowed range.');
}
let usage;
async function app(phase){
 const state=await fs.mkdtemp(path.join(os.tmpdir(),'controller-real-')),httpPort=await availableNativePort(),tlsPort=await availableNativePort();
 await fs.writeFile(path.join(root,phase+'-ports.json'),JSON.stringify({httpPort,tlsPort}));
 // Usage data goes to this run's own receiver, never to controller.plus.
 const c=child(path.resolve('dist/'+target+'/controller-plus'+extension),['--headless','--json'],{env:{...usage.env(process.env),CONTROLLER_PLUS_STATE_DIR:state,CONTROLLER_PLUS_PORT:String(httpPort),CONTROLLER_PLUS_TLS_PORT:String(tlsPort),CONTROLLER_PLUS_REMOTE:'0',CONTROLLER_PLUS_NO_PAIRINGS:'1'}});
 let ready;json(c,f=>{if(f.type==='ready')ready=f;else if(f.type==='error')console.log('App error: '+f.code);});
 lines(c.stderr,line=>{void fs.appendFile(path.join(root,'app-stderr.log'),line+'\n');});
 await until(()=>ready||c.failure||c.exitCode!==null,'packaged app start',20000);assert(ready,'Packaged app exited before ready: '+(c.failure||c.exitCode));
 const owner=new URL(ready.ownerURL),token=new URLSearchParams(owner.hash.slice(1)).get('token');assert(token,'owner token');
 const base='http://127.0.0.1:'+ready.port,headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
 const status=async()=>{const r=await fetch(base+'/api/status',{headers});assert.equal(r.status,200);return r.json();};
 const action=async body=>{const r=await fetch(base+'/api/action',{method:'POST',headers,body:JSON.stringify(body)});assert.equal(r.status,200,'Owner action '+body.action+' HTTP '+r.status);return r.json();};
 const page=await fetch(base+'/desktop');assert.equal(page.status,200);assert.match(await page.text(),/Controller\+/);pass(phase+': packaged app serves studio');
 await until(async()=>!!(await status()).backend.os,'packaged helper capabilities');const backend=(await status()).backend;
 console.log(phase+' probe '+JSON.stringify(backend));await fs.writeFile(path.join(root,phase+'-probe.json'),JSON.stringify(backend,null,2));
 const identity=await localIdentity(state);
 // An app-protocol phone on the encrypted local connection (the deck needs one). A phone the
 // computer stopped hearing from (it drops one after 5 s of silence) can be replaced by a new one.
 const a={c,state,status,action,frames:[],id:null,input:()=>{},event:()=>{},backend,ownerURL:ready.ownerURL.replace('localhost','127.0.0.1'),headers,base};
 let ws;
 a.connect=async(name='Hosted fixture phone')=>{
  const join=new URL((await status()).joinURL),params=new URLSearchParams(join.hash.slice(1)),frames=[];
  ws=new WebSocket('wss://127.0.0.1:'+ready.tlsPort+'/ws',{ca:identity.cert});sockets.add(ws);const socket=ws;
  ws.on('error',()=>{});ws.on('message',raw=>{let f;try{f=JSON.parse(raw);}catch{return;}frames.push(f);if(f.type==='ping')socket.send(JSON.stringify({v:1,type:'pong',at:f.at}));});
  await new Promise((r,j)=>{ws.once('open',r);ws.once('error',j);});
  ws.send(JSON.stringify({v:1,type:'hello',role:'player',room:params.get('room')||join.pathname.split('/').at(-1),token:params.get('token'),name,app:{platform:'ios',version:'1.11.0'},features:['surface-quick','surface-keyboard-live']}));
  await until(()=>frames.some(f=>f.type==='welcome'),'phone welcome');const id=frames.find(f=>f.type==='welcome').playerId;let seq=0;
  await action({action:'let-in',playerId:id});
  Object.assign(a,{frames,id,input:(ids=[],axes=[0,0,0,0])=>socket.send(JSON.stringify({v:1,type:'input',seq:++seq,axes,buttons:Array.from({length:16},(_,i)=>ids.includes(i)?1:0)})),event:(event,payload)=>socket.send(JSON.stringify({v:1,type:'event',event,payload}))});
  return a;
 };
 a.connected=async()=>ws?.readyState===1&&(await status()).room.players.some(p=>p.id===a.id&&p.connected!==false);
 a.close=async()=>{ws?.terminate();sockets.delete(ws);await stop(c);await fs.rm(state,{recursive:true,force:true});};
 await a.connect();
 return a;
}
async function controls(a,phase){
 if(windows&&!a.backend.gamepadAvailable){
  const player=(await a.status()).room.players.find(p=>p.id===a.id);
  if(player.effectivePresetId==='arrows'){
   // A phone nobody chose for starts on Arrows and Space where no gamepad can be made.
   let start=observed.length;a.input([0]);await until(()=>keyHeld(observed.slice(start),32),'Arrows and Space by default');a.input();await pause(100);pass(phase+': without the driver a new phone starts on Arrows and Space, and A presses Space');
  }else{
   // A phone set to the Gamepad profile keeps it: its gamepad buttons do nothing and its page says why (D2).
   assert.equal(player.effectivePresetId,'gamepad');assert.equal(player.inputProblem?.code,'gamepad');
   const start=observed.length;a.input([0]);await pause(400);a.input();await pause(100);assert(!observed.slice(start).some(f=>f.type==='key'&&f.down),'a gamepad button presses no key');
   const d=await(await fetch(a.base+'/api/diagnostics',{headers:a.headers})).json();assert(d.phones.find(q=>q.player===Number(a.id.slice(1)))?.codes.some(c=>c.code==='D2'),'the phone shows D2');
   pass(phase+': without the driver the Gamepad profile stays, its buttons press nothing, and the phone shows D2');
  }
 }
 await a.action({action:'mode',playerId:a.id,presetId:'arrows'});await until(async()=>(await a.status()).backend.systemEnabled,'system permission');await pause(300);
 let start=observed.length;a.input([0]);await until(()=>keyHeld(observed.slice(start),windows?32:57),'mapped Space press');a.input();await until(()=>keyEvent(observed.slice(start),windows?32:57,false),'mapped Space release');pass(phase+': phone Keys and mouse presses and releases Space');
 await a.action({action:'controller',playerId:a.id,kind:'trackpad'});await pause(150);start=observed.length;a.event('trackpad-touch',{fingers:1});a.event('pointer',{dx:37,dy:19});
 await until(()=>observed.slice(start).some(f=>windows?f.type==='pointer':f.type==='evdev'&&f.eventType===2&&f.code===0&&f.value===37),'trackpad pointer movement');a.event('trackpad-touch',{fingers:0});pass(phase+': phone trackpad moves native pointer');
 // 21 steps of 8 finger points, down and to the right: 4.2 notches, 40 points each. The page follows the finger.
 start=observed.length;a.event('trackpad-touch',{fingers:2});for(let i=0;i<21;i++){a.event('scroll',{dx:8*1.7/3,dy:8*1.7/3});await pause(8);}a.event('trackpad-touch',{fingers:0});
 const turned=sideways=>observed.slice(start).reduce((sum,f)=>sum+(windows?f.type==='wheel'&&f.horizontal===sideways?f.delta/120:0:f.type==='evdev'&&f.eventType===2&&f.code===(sideways?6:8)?f.value:0),0);
 const swiped=()=>Math.abs(turned(false)-4)<=.25&&Math.abs(turned(true)+4)<=.25;
 await until(swiped,'a swipe turns the wheel by its length');await pause(300);assert(swiped(),'the wheel turned '+turned(false)+' up and '+turned(true)+' sideways');pass(phase+': a two-finger swipe scrolls by its length, up and sideways');
 await a.action({action:'controller',playerId:a.id,kind:'keyboard'});await until(()=>a.frames.some(f=>f.type==='view'&&f.view?.surface?.id==='desktop/keyboard'),'keyboard surface');await focus();start=observed.length;
 a.event('keyboard-input',{deleteBefore:0,text:'real'});a.event('keyboard-input',{deleteBefore:0,text:' phone'});
 await until(()=>observed.slice(start).some(f=>f.type==='text'&&f.value==='real phone'),'two queued live typing edits arrive');pass(phase+': two queued live typing edits reach focused OS window');
 start=observed.length;a.event('keyboard-input',{deleteBefore:1,text:windows?'!':''});
 await until(()=>windows?observed.slice(start).some(f=>f.type==='text'&&f.value==='real phon!'):keyEvent(observed.slice(start),14,true),'atomic edit deletion');
 start=observed.length;a.event('trackpad-key',{key:'enter'});await until(()=>keyEvent(observed.slice(start),windows?13:28,true),'typing utility Enter after edit acknowledgement');pass(phase+': atomic deletion and acknowledged utility tap');
}
async function gamepad(a,phase){
 assert.equal(a.backend.gamepadAvailable,true,'Native gamepad backend is unavailable');
 await a.action({action:'controller',playerId:a.id,kind:'gamepad'});await a.action({action:'mode',playerId:a.id,presetId:'gamepad'});a.input();
 if(!windows){await until(()=>observed.some(f=>f.type==='device'&&f.name==='Controller+ Gamepad 1'),'uinput gamepad device');const caps=observed.filter(f=>f.type==='device'&&f.name==='Controller+ Gamepad 1').at(-1);assert.deepEqual(caps.keys,[304,305,307,308,310,311,312,313,314,315,317,318]);assert.deepEqual(caps.axes.map(x=>x.code),[0,1,2,3,4,5,16,17]);assert(caps.axes.some(x=>x.code===0&&x.min===-32767&&x.max===32767));}
 await pause(300);const start=observed.length;let alive=true;const timer=setInterval(()=>{if(alive)a.input([0],[.75,-.5,0,0]);},80);try{
  await until(()=>observed.slice(start).some(f=>windows?f.type==='xinput'&&(f.buttons&0x1000)&&f.lx>20000:f.type==='evdev'&&f.name==='Controller+ Gamepad 1'&&f.eventType===1&&f.code===304&&f.value===1),'native gamepad button');
  if(!windows)await until(()=>observed.slice(start).some(f=>f.type==='evdev'&&f.name==='Controller+ Gamepad 1'&&f.eventType===3&&f.code===0&&f.value>20000),'native gamepad stick');
 }finally{alive=false;clearInterval(timer);a.input();}
 pass(phase+': native gamepad enumerates with expected controls and reports button and stick');
}
async function extendedKeys(){
 const h=await helper();try{
  const caps=h.frames.find(f=>f.type==='capabilities');console.log('standalone probe '+JSON.stringify(caps));
  const names=['Delete','Home','End','PageUp','PageDown','MetaLeft','MetaRight','Backslash','CapsLock',...Array.from({length:10},(_,i)=>'Numpad'+i),'NumpadDecimal','NumpadMultiply','NumpadAdd','NumpadSubtract','NumpadDivide','NumpadEnter',...(windows?[]:['NumpadEqual']),'NumLock'];
  const linux=[111,102,107,104,109,125,126,43,58,82,79,80,81,75,76,77,71,72,73,83,55,78,74,98,96,117,69];
  const win=[46,36,35,33,34,91,92,220,20,96,97,98,99,100,101,102,103,104,105,110,106,107,109,111,13,144];
  for(const name of names)assert(caps.supportedKeys.includes(name),'probe key '+name);
  h.send({type:'system-permission',enabled:true});await until(()=>h.frames.some(f=>f.type==='system-permission'&&f.enabled),'standalone permission');await pause(500);
  for(let i=0;i<names.length;i++){
   const start=observed.length;h.send({type:'system',action:'key',key:names[i],down:true});await pause(55);h.send({type:'system',action:'key',key:names[i],down:false});
   const ext=windows&&['Delete','Home','End','PageUp','PageDown','MetaLeft','MetaRight','NumpadDivide','NumpadEnter','NumLock'].includes(names[i]);
   await until(()=>keyEvent(observed.slice(start),windows?win[i]:linux[i],true,windows?ext:undefined)&&keyEvent(observed.slice(start),windows?win[i]:linux[i],false,windows?ext:undefined),'native key '+names[i]);
  }
  pass('all advertised extra keys emit native press and release events');
  const hotkeyStart=observed.length;h.send({type:'system',action:'hotkey',keys:['MetaRight','KeyQ']});
  await until(()=>keyEvent(observed.slice(hotkeyStart),windows?92:126,true,windows?true:undefined)&&keyEvent(observed.slice(hotkeyStart),windows?81:16,true)&&keyEvent(observed.slice(hotkeyStart),windows?92:126,false,windows?true:undefined),'right Meta hotkey');pass('right Meta acts as a modifier in native hotkeys');
  let start=observed.length;h.send({type:'system',action:'key',key:'Enter',down:true});h.send({type:'system',action:'key',key:'NumpadEnter',down:true});h.send({type:'system',action:'key',key:'NumpadEnter',down:false});await pause(80);h.send({type:'system',action:'release'});
  await until(()=>keyEvent(observed.slice(start),windows?13:28,false,windows?false:undefined),'main Enter remains held until release');pass('main Enter and keypad Enter have independent native holds');
  h.send({type:'system',action:'edit',delete:0,text:'',typingId:7001});h.send({type:'system',action:'tap',key:'Tab',typingId:7002});
  await until(()=>h.frames.some(f=>f.type==='typing-ack'&&f.typingId===7002),'typing acknowledgement');assert.deepEqual(h.frames.filter(f=>f.type==='typing-ack').map(f=>f.typingId),[7001,7002]);pass('helper acknowledges edit and tap in execution order');
  if(windows){
   await focus();start=observed.length;h.send({type:'system',action:'text',text:'one\n\ttwo'});
   await until(()=>keyEvent(observed.slice(start),13,true)&&keyEvent(observed.slice(start),9,true)&&observed.slice(start).some(f=>f.type==='text'&&f.value==='one\r\n\ttwo'),'typed line break and tab');pass('a line break and a tab in typed text press Enter and Tab');
   // How long a phone's press waits in the helper: commands at uneven moments, answered at once.
   const answer=async frame=>{const from=h.frames.length,at=performance.now();h.send(frame);while(!h.frames.slice(from).some(f=>f.type==='front-app')){assert(performance.now()-at<5000,'the helper answers');await new Promise(r=>setImmediate(r));}return performance.now()-at;};
   const waits=[];for(let i=0;i<150;i++){await pause(3+i*7%23);waits.push(await answer({type:'front-app'}));}
   waits.sort((x,y)=>x-y);const middle=waits[75],slow=waits[142];console.log('helper answers: median '+middle.toFixed(2)+' ms, 95 of 100 within '+slow.toFixed(2)+' ms');
   assert(middle<5,'a press waits '+middle.toFixed(1)+' ms in the helper');pass('a press waits '+middle.toFixed(1)+' ms in the helper (median of 150)');
   // Opening an app: it opens, and the helper goes on with everybody's input meanwhile.
   const running=()=>execFileSync('tasklist',['/FI','IMAGENAME eq winver.exe','/NH'],{encoding:'utf8',windowsHide:true}).includes('winver.exe');
   assert(!running(),'winver is not open yet');h.send({type:'open',target:process.env.SystemRoot+'\\System32\\winver.exe'});const during=await answer({type:'front-app'});
   await until(running,'the opened app runs');execFileSync('taskkill',['/IM','winver.exe','/F'],{windowsHide:true});
   console.log('helper answers while an app opens: '+during.toFixed(2)+' ms');
   assert(during<100,'the helper stood still for '+during.toFixed(0)+' ms while an app opened');pass('an app opens while the helper goes on (answer after '+during.toFixed(1)+' ms)');
  }
 }finally{await stop(h.c);}
}
async function driver(a){
 const installer=await fs.readFile(path.resolve('third-party/vigembus',XBOX_DRIVER_FILE));
 assert.equal(crypto.createHash('sha256').update(installer).digest('hex'),XBOX_DRIVER_SHA256);
 pass('bundled original installer is present with its pinned hash');
 const response=await fetch(a.base+'/api/action',{method:'POST',headers:a.headers,body:JSON.stringify({action:'install-xbox-driver'})});
 const result=await response.json();
 const logs=path.join(a.state,'windows-driver');
 for(const name of ['result.json','install.log']) await fs.copyFile(path.join(logs,name),path.join(root,'driver-'+name)).catch(()=>{});
 summary.driver={http:response.status,...result};
 if(!response.ok){
  const details=JSON.parse((await fs.readFile(path.join(logs,'result.json'),'utf8').catch(()=>'{}')).replace(/^\uFEFF/,''));
  if(details.windows?.productType>1&&details.exitCode===1603){summary.driver.expectedRestriction='Official installer refuses Windows Server';pass('Windows Server restriction is explained and Keys and mouse remains available');}
  else summary.defects.push('ViGEmBus installer: '+(result.message||response.status));
 }
 else pass('official bundled driver installs through the running app owner action');
 await pause(1500);a.backend=(await a.status()).backend;
 await fs.writeFile(path.join(root,'after-driver-probe.json'),JSON.stringify(a.backend,null,2));
 // One report, the studio's and the tray's: the shared codes plus the driver's facts, never a path or token.
 const report=await fetch(a.base+'/api/report',{headers:a.headers});assert.equal(report.status,200);
 const {body}=await report.json();assert(!body.includes(a.state));assert(!body.includes(a.headers.Authorization.slice(7)));
 assert.match(body,/\nXbox controller driver: (installed|not installed|installed but not answering|not supported by this Windows); last setup (finished|finished, restart Windows to complete it|did not finish)/);
 assert.match(body,/\nSystem: Windows (10|11|Server) \(build \d+\), /);
 await fs.writeFile(path.join(root,'ControllerPlus-report.txt'),body);pass('the report names the Xbox controller driver, its last setup and the Windows edition, without paths or tokens');
}

try{
 await until(()=>observed.some(f=>f.type==='ready'),'native observer ready');
 usage=await usageReceiver(await availableNativePort());
 const test=child(path.resolve('dist/'+target+'/controller-plus'+extension),['--self-test']);let self='',selfError='';test.stdout.on('data',c=>self+=c);test.stderr.on('data',c=>selfError+=c);const code=await new Promise(r=>test.once('close',r));
 await fs.writeFile(path.join(root,'self-test.json'),JSON.stringify({code,stdout:self,stderr:selfError},null,2));
 await check('packaged self-test',async()=>{assert.equal(code,0,selfError||self);assert.equal(JSON.parse(self.trim()).ok,true);pass('built app embedded assets and helper self-test');});
 const deckProof=process.env.CONTROLLER_PLUS_DECK_PROOF==='full'?'all':'media',lock=process.env.CONTROLLER_PLUS_DECK_LOCK==='1';
 const a=await app(windows?'before-driver':'linux');try{
  await check('controls before driver',()=>controls(a,windows?'before-driver':'linux'));
  if(!windows||a.backend.gamepadAvailable)await gamepad(a,windows?'existing-driver':'linux');
  if(windows){
   await a.action({action:'controller',playerId:a.id,kind:'gamepad'});await a.action({action:'mode',playerId:a.id,presetId:'gamepad'});
   await driver(a);
   await check('usage silence',()=>proveSilence({a,receiver:usage,pass,label:'the app ran its controls, gamepad and driver setup'}));
   if(a.backend.gamepadAvailable){
    await check('gamepad after driver',()=>gamepad(a,'after-driver without app restart'));
    await a.action({action:'check-controller'});
    await until(async()=>(await a.status()).backend.controllerCheck?.confirmed,'Windows XInput confirms this Controller+ target');
    await fs.writeFile(path.join(root,'controller-check.json'),JSON.stringify((await a.status()).backend.controllerCheck,null,2));
    pass('helper matches its own target to a Windows XInput slot');
    await check('SDK browser phone and studio',()=>proveStudio({a,observed,root,pass,until,windows}));
   }else{await check('fallback after driver',()=>controls(a,'after-driver fallback'));if(!summary.driver.expectedRestriction)summary.defects.push('ViGEmBus unavailable after installer: '+a.backend.vigemBus);}
   await check('usage data',()=>proveUsage({a,receiver:usage,root,pass,until,os:'windows',version,secrets:['SDK browser phone','Hosted fixture phone',a.headers.Authorization.slice(7),a.state]}));
   await check('button deck',()=>proveDeck({a,observed,root,pass,until,windows,keyEvent,observer,focus,label:'deck',keys:deckProof,follow:deckProof==='all'}));
  }
 }finally{await a.close();}
 // The standalone helper presses Win and Win+Q, which leave Windows' own menus in front.
 await check('extended keys',()=>extendedKeys());
 // Last of all, in a session of its own: Lock locks this Windows session. Only a real machine can
 // show that: GitHub's hosted runner has no lock screen even for Windows' own LockWorkStation.
 if(windows&&!lock&&deckProof==='all'){summary.notChecked=['deck lock: this runner has no lock screen (GitHub-hosted); CONTROLLER_PLUS_DECK_LOCK=1 checks Lock on a real Windows machine'];console.log('NOT CHECKED '+summary.notChecked[0]);}
 if(windows&&lock){const l=await app('lock');try{await check('deck lock',()=>proveDeck({a:l,observed,root,pass,until,windows,keyEvent,observer,focus:null,label:'deck-lock',keys:'none',lock:true}));}finally{await l.close();}
  // Without a lock screen, record Windows' own answer to LockWorkStation from the helper.
  if(summary.defects.some(d=>d.startsWith('deck lock'))){const h=await helper();try{h.send({type:'system-permission',enabled:true});await until(()=>h.frames.some(f=>f.type==='system-permission'&&f.enabled),'standalone permission');h.send({type:'system',action:'hotkey',keys:['win','KeyL']});await pause(2000);summary.lockAnswer=h.frames.filter(f=>['system-locked','error'].includes(f.type));}finally{await stop(h.c);}
  // What may keep this runner from locking: the lock policy and the kind of session the job runs in.
  const script="foreach($k in 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\System','HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System'){'{0} DisableLockWorkstation={1}' -f $k,(Get-ItemProperty -Path $k -Name DisableLockWorkstation -ErrorAction SilentlyContinue).DisableLockWorkstation}; 'session {0}' -f (Get-Process -Id $PID).SessionId; (query session 2>&1|Out-String).Trim()";
  try{summary.lockContext=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:20000}).trim().split(/\r?\n/);}catch(e){summary.lockContext=['could not read: '+e.message];}
  // Whether this runner locks at all: Windows' own entry point, outside Controller+.
  try{execFileSync('rundll32.exe',['user32.dll,LockWorkStation'],{windowsHide:true,timeout:15000});await pause(10000);summary.lockByRundll32=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command','[bool](Get-Process LogonUI -ErrorAction SilentlyContinue)'],{encoding:'utf8',windowsHide:true,timeout:15000}).trim()==='True'?'locked (LogonUI running)':'no lock screen after 10 s';}catch(e){summary.lockByRundll32='could not run: '+e.message;}}
 }
 if(summary.defects.length)process.exitCode=1;
}catch(error){console.error(error.stack);summary.defects.push(error.message);process.exitCode=1;}
finally{for(const ws of sockets)ws.terminate();for(const c of [...children])await stop(c);await usage?.close();await fs.writeFile(path.join(root,'summary.json'),JSON.stringify(summary,null,2));console.log(JSON.stringify(summary,null,2));}
