// What the one-page studio and the deck say on Windows and Linux: each computer's own words for
// keys and shortcuts, its own gamepad, its own setup, and nothing written for a Mac.
import './support/reserved-ports.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {studioBrowser,studioPage,reach} from './support/studio-browser.mjs';
import {setup} from './support/desktop-review-fixture.mjs';
import {shortcutText,catalog,everydayPages} from '../runtime/web/deck-catalog.mjs';
import {keyLabel,modifierLabel,noGamepadText} from '../runtime/web/preset-model.mjs';
import {controlGrant} from '../runtime/web/permission.mjs';
import {OPTION_HELP,PLATFORM_HELP} from '../runtime/web/option-help.mjs';

// This repository's own computer: its key tables name the Command key Win (Windows) or Super (Linux).
const {name}=JSON.parse(await fs.readFile(new URL('../package.json',import.meta.url),'utf8'));
const META=name==='controller-plus-windows'?'Win':'Super';
const MAC_WORDS=/Accessibility|Input Monitoring|DualShock|this Mac|Mac app ID|Finder|Spotlight|Mission Control|\bCmd\b|⌘/;

test('shortcut, key and help words match the receiving computer',()=>{
 assert.equal(shortcutText(['ctrl','shift','KeyT'],'win32'),'Ctrl+Shift+T');
 assert.equal(shortcutText(['cmd','KeyT'],'win32'),'Win+T');
 assert.equal(shortcutText(['win','shift','KeyS'],'win32'),'Win+Shift+S');
 assert.equal(shortcutText(['ctrl','shift','Escape'],'win32'),'Ctrl+Shift+Esc');
 assert.equal(shortcutText(['cmd','KeyT'],'linux'),'Super+T');
 assert.equal(shortcutText(['win','KeyL'],'linux'),'Super+L');
 assert.equal(shortcutText(['ctrl','Enter'],'linux'),'Ctrl+Enter');
 assert.equal(shortcutText(['Backspace'],'win32'),'Backspace');
 assert.equal(shortcutText(['cmd','shift','KeyT'],'darwin'),'⇧⌘T','a Mac keeps its glyphs');
 assert.equal(keyLabel('MetaLeft'),'Left '+META);assert.equal(modifierLabel('MetaRight'),META);
 assert.equal(controlGrant('Mia’s phone','Linux'),'This lets Mia’s phone move the pointer and type on this computer.');
 assert.match(noGamepadText('Windows'),/Xbox controller driver/);
 assert.match(PLATFORM_HELP.Windows['record-key'],/Shift or Win with it/);assert.match(PLATFORM_HELP.Linux['record-key'],/Shift or Super with it/);
 for(const id of ['follow-app','page-follow','pick-front-app','deck-pages'])assert.match(PLATFORM_HELP.Linux[id],/X11 session/,id);
 assert.match(OPTION_HELP['mode-linux'],/\/dev\/uinput/);assert.match(OPTION_HELP['mode-windows'],/Install Xbox controller driver/);
 // Every shelf entry that shows on a PC names PC things and has a PC shortcut.
 for(const platform of ['win32','linux'])for(const e of catalog(platform)){
  assert.doesNotMatch(e.name+' '+e.key.label,MAC_WORDS,platform+' '+e.id);
  if(e.key.action.type==='hotkey')assert.doesNotMatch(shortcutText(e.key.action.keys,platform),/⌘|⌥|⌃|⇧|Cmd/,platform+' '+e.id);
 }
 assert.deepEqual(everydayPages('win32').map(p=>p.id),['home','browser','files']);
 assert.deepEqual(everydayPages('linux').map(p=>p.id),['home','browser','files']);
});

test('Windows and Linux studio pages show their own controller, keys, deck and setup',{timeout:120000},async t=>{
 const browser=await studioBrowser(t);
 for(const os of ['Windows','Linux']){
  const platform=os==='Windows'?'win32':'linux';
  const c=await studioPage(t,browser,1280,900,{platform,helperOptions:{platform}}),page=c.page;
  c.app.helperMessage({type:'capabilities',os,gamepadAvailable:true,gamepadBackend:os==='Windows'?'Xbox 360 (ViGEmBus)':'uinput',vigemBus:os==='Windows'?'ready':undefined,systemAvailable:true,textInput:true});
  c.app.helperMessage({type:'system-permission',enabled:false});
  const p=await c.phone({name:'Platform phone'});await c.api({action:'studio-select',playerId:p.id,mode:'gamepad',id:'gamepad'});
  // What games see, in this computer's words.
  await page.waitForFunction(()=>[...document.querySelectorAll('.inspector-note')].some(n=>/Games see/.test(n.textContent)));
  const seen=await page.$$eval('.inspector-note',ns=>ns.map(n=>n.textContent).find(t=>/Games see/.test(t)));
  assert.match(seen,os==='Windows'?/Games see an Xbox 360 controller on this PC\./:/Games see a generic gamepad on Linux\./);
  // Idle key output is not a missing permission: key profiles stay available while gamepads are active.
  assert.equal(await page.$eval('.input-key[data-input=keys]',e=>e.disabled),false,'idle system output must not block playing with keys');
  // The key editor names the Win or Super key.
  await reach(page,'[data-control="b0"]');await reach(page,'.kind-tile[data-kind=key]');await page.waitForSelector('.key-hint');
  assert.match(await page.$eval('.key-hint',e=>e.textContent),new RegExp('Ctrl, Alt, Shift or '+(os==='Windows'?'Win':'Super')+' with the key'));
  await page.keyboard.press('Escape');
  assert.doesNotMatch(await page.$eval('.studio',e=>e.innerText),MAC_WORDS);
  // The Everyday deck: this computer's Home keys, shortcuts in its words, and its app pages.
  c.app.helperMessage({type:'system-permission',enabled:true});
  await c.api({action:'studio-select',playerId:p.id,mode:'deck',id:'home'});await page.waitForSelector('.deck-tile');
  await page.waitForSelector('.deck-hit[data-key=lock]');
  assert.match(await page.$eval('.deck-hit[data-key=lock]',e=>e.getAttribute('aria-label')),os==='Windows'?/Win\+L$/:/Super\+L$/);
  assert.deepEqual(await page.$$eval('.deck-page[data-page]',es=>es.map(e=>e.dataset.page)),['home','browser','files']);
  assert.doesNotMatch(await page.$eval('.studio',e=>e.innerText),MAC_WORDS);
  if(os==='Linux'){
   // Live typing needs X11: the Keyboard says so; without /dev/uinput the setup guide shows.
   c.app.helperMessage({type:'capabilities',textInput:false});
   await page.waitForFunction(()=>document.querySelector('.mode-tile[data-mode="keyboard"]')?.disabled);
   assert.equal(await page.$eval('.mode-slot:has([data-mode=keyboard]) .mode-fix',e=>e.getAttribute('aria-label')),'Use Controller, Keyboard');
   assert.match(await page.$eval('.mode-tile[data-mode="keyboard"]',e=>e.textContent),/Needs X11/);
   c.app.helperMessage({type:'capabilities',textInput:true,gamepadAvailable:false,systemAvailable:false});
   await c.api({action:'studio-select',playerId:p.id,mode:'gamepad',id:'gamepad'});
   await page.waitForSelector('.linux-input-setup');await reach(page,'.linux-input-setup summary');
   assert.match(await page.$eval('.linux-input-setup',e=>e.innerText),/KERNEL=="uinput"/);
   assert.doesNotMatch(await page.$eval('#stage-phone',e=>e.innerText),/Use Arrows and Space|keys and the mouse work/i,'without /dev/uinput no key profile is offered as a way out');
  }else{
   // No driver: Install Xbox controller driver, in the status and beside the gamepad notice.
   c.app.helperMessage({type:'capabilities',gamepadAvailable:false,systemAvailable:true,vigemBus:'missing'});
   await c.api({action:'studio-select',playerId:p.id,mode:'gamepad',id:'gamepad'});
   await page.waitForSelector('#install-driver:not([hidden])');assert.equal(await page.$eval('#install-driver',e=>e.textContent),'Install Xbox controller driver');
   await page.waitForFunction(()=>/Install Xbox controller driver/.test(document.querySelector('#stage-phone')?.innerText||''));
   assert.match(await page.$eval('#stage-phone',e=>e.innerText),/This PC needs the Xbox controller driver/);
  }
  await page.close();await c.app.close();
 }
});

test('disabling system output does not revoke Windows or Linux input capability',async t=>{
 for(const os of ['Windows','Linux']){
 const c=await setup(t,{ask:false,helperOptions:{platform:os==='Windows'?'win32':'linux'}});
 c.app.helperMessage({type:'capabilities',os,systemAvailable:true,gamepadAvailable:true});
 c.app.helperMessage({type:'system-permission',enabled:false});
 assert.equal(c.app.getBackend().systemAvailable,true);
 assert.equal(c.app.getBackend().systemEnabled,false);
 assert.equal(c.app.getBackend().gamepadAvailable,true);
 c.app.helperMessage({type:'capabilities',systemAvailable:false});
 c.app.helperMessage({type:'system-permission',enabled:true});
 assert.equal(c.app.getBackend().systemAvailable,true,'successful input acknowledgement proves access is available');
 // Key output off for a moment (it is switched on when a phone needs it) is not the system refusing:
 // no "system" problem, so no D1 in the studio, the report or usage data. A Mac's Accessibility still is.
 const p=await c.phone({name:'Keys phone'});await c.api({action:'studio-select',playerId:p.id,mode:'gamepad',id:'arrows'});
 c.app.helperMessage({type:'system-permission',enabled:false});
 const problem=async()=>(await(await fetch(c.base+'/api/status',{headers:{Authorization:'Bearer '+c.app.ownerToken}})).json()).room.players.find(q=>q.id===p.id).inputProblem?.code;
 assert.notEqual(await problem(),'system',os);
 c.app.helperMessage({type:'capabilities',os:'macOS'});c.app.helperMessage({type:'system-permission',enabled:false});
 assert.equal(await problem(),'accessibility','a Mac without Accessibility still says so');
 }
});
