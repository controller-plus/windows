// Actual packaged assets, SDK browser phone and OS input. Hosted runners only.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import {labelAudit} from '../support/label-audit.mjs';
export async function proveStudio({a,observed,root,pass,until,windows,recording=false}) {
 assert(recording && a.recording === true || process.env.GITHUB_ACTIONS==='true','Real input is restricted to hosted runners.');
 // The phone names a new mode or profile in a short notice (about 2.6 s): a press that lands on it
 // is not a control press. Like a person, press again until the computer sees it.
 const pressUntil=async(page,center,found,label)=>{
  for(let attempt=0;attempt<12;attempt++){
   await page.mouse.move(...center);await page.mouse.down();
   const end=Date.now()+1500;while(Date.now()<end){if(found())return;await new Promise(r=>setTimeout(r,40));}
   await page.mouse.up();await new Promise(r=>setTimeout(r,350));
  }
  throw new Error('Timed out: '+label);
 };
 const launch=()=>puppeteer.launch({executablePath:process.env.CHROME_PATH,headless:true,pipe:true,args:['--no-first-run','--disable-background-networking','--disable-component-update','--disable-sync','--disable-gpu','--use-mock-keychain','--password-store=basic']});
 const browser=await launch();let phoneBrowser;
 const errors=[],blocked=[],shots=[];let studio,phone,stage='launch';const step=name=>{stage=name;console.log('STUDIO '+name);};
 try {
  // Separate browser instances model two visible devices. A background tab
  // correctly pauses the SDK controller, so it cannot stand in for a phone.
  phoneBrowser=await launch();studio=await browser.newPage();phone=await phoneBrowser.newPage();step('open studio');
  for(const page of [studio,phone]){
   page.on('pageerror',e=>errors.push(e.message));await page.setRequestInterception(true);
   page.on('request',r=>{const u=new URL(r.url());if(u.origin===a.base||['blob:','data:'].includes(u.protocol))return r.continue();blocked.push(u.origin+u.pathname);return r.abort();});
  }
  await studio.setViewport({width:1280,height:900});await studio.goto(a.ownerURL,{waitUntil:'networkidle0'});
  await phone.setViewport({width:900,height:460,isMobile:true,hasTouch:true});
  await phone.evaluateOnNewDocument(()=>localStorage.setItem('tap-player-name','SDK browser phone'));
  const join=new URL((await a.status()).localJoinURL || (await a.status()).joinURL);
  const u=new URL('/join?test',a.base);u.hash=join.hash;
  step('join SDK phone');await phone.goto(u.href,{waitUntil:'networkidle0'});
  await until(async()=>(await a.status()).room.players.some(p=>p.name==='SDK browser phone'),'SDK browser phone joins',20000);
  let p=(await a.status()).room.players.find(p=>p.name==='SDK browser phone');
  step('approve SDK phone');await studio.waitForSelector('#join-dialog[open]');await studio.bringToFront();await studio.locator('#join-let-in').click();
  await phone.waitForFunction(()=>window.controllerPlusTest?.snapshot().connected,{timeout:20000});
  // A fresh browser asks separately about sharing settings. Playing must
  // still work when the player chooses Not now on the phone.
  step('decline settings access on the SDK phone');await phone.bringToFront();
  await phone.waitForSelector('#settings-consent[open] #consent-deny',{visible:true});
  await phone.tap('#consent-deny');
  await phone.waitForSelector('#settings-consent:not([open])');
  await studio.bringToFront();
  step('select SDK phone');await a.action({action:'studio-select',playerId:p.id,mode:'gamepad',id:'gamepad'});
  await studio.locator('[data-phone="'+p.id+'"]').click();
  await studio.waitForFunction(id=>{
   const stage=document.querySelector('#stage-phone');
   return stage?.dataset.phone===id&&stage.dataset.mode==='gamepad';
  },{},p.id);
  step('wait for the SDK phone gamepad');
  await phone.waitForFunction(()=>window.controllerPlusTest?.controls().some(c=>c.id==='face.south'));
  step('press SDK phone button');await phone.bringToFront();const control=await phone.evaluate(()=>window.controllerPlusTest.controls().find(c=>c.id==='face.south'));
  let pressIndex=-1;const begin=observed.length;
  try {
   await pressUntil(phone,control.center,()=>{pressIndex=observed.findIndex((f,i)=>i>=begin&&(recording?f.type==='input'&&f.buttons[0]===1:windows?f.type==='xinput'&&(f.buttons&0x1000):f.type==='evdev'&&/^Controller\+ Gamepad /.test(f.name)&&f.eventType===1&&f.code===304&&f.value===1));return pressIndex>=0;},'SDK phone press reaches native gamepad');
   await studio.waitForFunction(()=>document.querySelector('[data-control="b0"]')?.classList.contains('live'));
  } finally {await phone.mouse.up();}
  const pressed=observed[pressIndex];
  await until(()=>observed.slice(pressIndex+1).some(f=>recording?f.type==='input'&&f.player===pressed.player&&f.buttons[0]===0:windows?f.type==='xinput'&&f.index===pressed.index&&!(f.buttons&0x1000):f.type==='evdev'&&f.name===pressed.name&&f.eventType===1&&f.code===304&&f.value===0),'SDK phone release reaches native gamepad');
  pass('SDK headless browser phone joins, is visible in studio, and presses/releases '+(recording?'the recording helper':windows?'the real Xbox 360 controller':'the real uinput gamepad'));
  step('first press and screenshots');await studio.bringToFront();
  // "IT WORKS." shows for two seconds after the first press; the studio keeps the press itself.
  await until(async()=>Number.isFinite((await a.status()).room.players.find(q=>q.id===p.id)?.firstPressAt),'the studio records the first press');
  for(const [width,height] of [[900,640],[1280,900],[1440,900]]){
   await studio.setViewport({width,height});await studio.evaluate(()=>document.fonts.ready);
   const file='packaged-studio-'+width+'x'+height+'.png';await studio.screenshot({path:path.join(root,file)});
   const issues=await studio.evaluate(labelAudit);
   const text=await studio.$eval('.studio',e=>e.innerText);
   assert.doesNotMatch(text,/Accessibility|Input Monitoring|DualShock|this Mac|Mac app ID|\bCmd\b|⌘/);
   assert.equal(await studio.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'horizontal overflow');
   assert.deepEqual(issues,[],file);shots.push({file,width,height,issues});
  }
  // Play Now uses the same packaged game without fetching any game assets.
  step('offline Bumper Circuit');await studio.locator('.play-open').click();await studio.waitForSelector('#play-now:not([hidden]) canvas');
  await until(async()=>(await a.status()).playNow!==null,'offline race starts');
  await studio.screenshot({path:path.join(root,'packaged-offline-bumper.png')});
  await studio.keyboard.press('Escape');await studio.waitForSelector('#play-now[hidden]');
  pass((recording?'Source':'Packaged')+' Bumper Circuit runs offline and returns to setup');
  // One page per phone: Keys and mouse stands beside Gamepad, and the profile's line opens its list.
  // Load Arrows and Space there, press, then make the phone a gamepad again.
  const reach=async selector=>{await studio.waitForSelector(selector);await studio.$eval(selector,e=>e.scrollIntoView({block:'center'}));await studio.locator(selector).click();};
  const loaded=id=>studio.waitForFunction(id=>document.querySelector('.cartridge.in .cartridge-load')?.dataset.profile===id,{},id);
  step('load Arrows and Space');await studio.locator('[data-phone="'+p.id+'"]').click();
  assert.equal(await studio.$eval('.input-key[data-input=keys]',e=>e.disabled),false,'keys stay available while gamepads are active');
  const sends=async kind=>{await reach('.input-key[data-input='+kind+']');await studio.waitForFunction(kind=>document.querySelector('.input-key.on')?.dataset.input===kind,{},kind);};
  await sends('keys');
  if(await studio.$eval('.cartridge.in .cartridge-load',e=>e.dataset.profile)!=='arrows'){await reach('.pick[data-pick=profile] > summary');await reach('.cartridge-load[data-profile=arrows]');}
  await loaded('arrows');
  await until(async()=>(await a.status()).backend.systemEnabled,'a key profile turns on key output');
  const keyControl=await phone.evaluate(()=>window.controllerPlusTest.controls().find(c=>c.id==='face.south'));
  assert(keyControl);const keyStart=observed.length;
  let keyPress=-1;
  try{await pressUntil(phone,keyControl.center,()=>{keyPress=observed.findIndex((f,i)=>i>=keyStart&&(recording?f.type==='system'&&f.action==='key'&&f.key==='Space'&&f.down:windows?f.type==='key'&&f.vk===32&&f.down:f.type==='evdev'&&f.eventType===1&&f.code===57&&f.value===1));return keyPress>=0;},'SDK phone presses Space through the profile loaded in the studio');}finally{await phone.mouse.up();}
  await until(()=>observed.slice(keyPress+1).some(f=>recording?f.type==='system'&&f.action==='key'&&f.key==='Space'&&!f.down:windows?f.type==='key'&&f.vk===32&&!f.down:f.type==='evdev'&&f.eventType===1&&f.code===57&&f.value===0),'SDK phone releases Space');
  step('load Gamepad again');await sends('pad');await loaded('gamepad');
  await studio.waitForFunction(()=>document.querySelector('#stage-phone').dataset.mode==='gamepad');
  pass('studio loads Arrows and Space onto the phone, which sends '+(recording?'recorded':'real')+' Space, and loads the Gamepad starter back');

  // The Button deck of the app-protocol phone, and what the studio says about this computer.
  step('deck picture');if(a.connected&&!(await a.connected()))await a.connect('Deck phone');
  await a.action({action:'studio-select',playerId:a.id,mode:'deck',id:'home'});
  await studio.locator('[data-phone="'+a.id+'"]').click();
  await studio.waitForFunction(()=>document.querySelector('#stage-phone')?.dataset.mode==='deck'&&document.querySelectorAll('.deck-tile').length>0,{timeout:20000});
  for(const [width,height] of [[1280,900],[900,640]]){
   await studio.setViewport({width,height});await studio.evaluate(()=>document.fonts.ready);await new Promise(r=>setTimeout(r,400));
   const file='packaged-deck-'+width+'x'+height+'.png';await studio.screenshot({path:path.join(root,file)});
   const issues=await studio.evaluate(labelAudit);assert.deepEqual(issues,[],file);
   assert.equal(await studio.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'horizontal overflow '+file);
   const deckText=await studio.$eval('.studio',e=>e.innerText);assert.doesNotMatch(deckText,/Finder|Spotlight|Mission Control|⌘|this Mac/,file);
   shots.push({file,width,height,issues});
  }
  pass('the studio shows the Everyday deck with this computer\'s keys at two window sizes');
  step('connection details');await studio.setViewport({width:1280,height:900});
  await studio.locator('#settings-open').click();await studio.waitForSelector('#settings-dialog[open]');
  await studio.locator('#details-open').click();await studio.waitForFunction(()=>document.querySelector('#details-dialog[open] .details-facts dd'));
  const facts=await studio.$eval('#details-dialog .details-facts',e=>e.innerText);
  // The facts' labels are drawn in capitals; their words are compared as written.
  assert.match(facts,windows?/Xbox controller driver/i:/Linux session/i);assert.match(facts,windows?/Windows (10|11|Server) \(build \d+\)/:/Linux /);
  await studio.screenshot({path:path.join(root,'packaged-connection-details.png')});
  await studio.locator('#details-report').click();await studio.waitForSelector('#report-dialog[open]');
  const report=await studio.$eval('#report-body',e=>e.value);
  assert.match(report,windows?/\nXbox controller driver: [a-z]/:/\nLinux session: /);assert(!report.includes(p.name)&&!report.includes('Hosted fixture phone'),'the report leaves phone names out');
  await studio.screenshot({path:path.join(root,'packaged-report.png')});await fs.writeFile(path.join(root,'packaged-report.txt'),report);
  await studio.locator('#report-close').click();
  pass('Connection details and Report a problem show '+(windows?'the Xbox controller driver':'the Linux session')+' with the shared codes, and leave names out');

  assert.deepEqual(errors,[]);assert.deepEqual(blocked,[],'all browser assets must be bundled');
  await fs.writeFile(path.join(root,'studio-phone.json'),JSON.stringify({platform:process.platform,recording,phone:{name:p.name,id:p.id},shots,errors,blocked,nativeEvents:observed.slice(begin).filter(f=>['xinput','evdev'].includes(f.type))},null,2));
 } catch(error) {
  const state={stage,error:error.message,errors,blocked};
  if(studio&&!studio.isClosed()){state.studio=await studio.$eval('body',e=>e.innerText).catch(()=>null);await studio.screenshot({path:path.join(root,'failed-studio.png')}).catch(()=>{});}
  if(phone&&!phone.isClosed()){state.phone=await phone.evaluate(()=>{const s=window.controllerPlusTest?.snapshot();return s?{connected:s.connected,playerId:s.playerId,viewKind:s.viewKind,error:s.error}:null;}).catch(()=>null);await phone.screenshot({path:path.join(root,'failed-phone.png')}).catch(()=>{});}
  await fs.writeFile(path.join(root,'studio-phone-failure.json'),JSON.stringify(state,null,2));throw new Error(stage+': '+error.message,{cause:error});
 } finally {await Promise.all([browser.close(),phoneBrowser?.close()]);}
}
