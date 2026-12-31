// The 1.11 modal editor became the 1.12 inspector and then the one-page editor under the picture.
// Its rejected-name, ordered rename/copy/delete and concurrent-field cases live in
// studio-profile-order.test.mjs and studio-edit-order.test.mjs.
import './support/reserved-ports.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {studioBrowser,studioPage,reach,clickWhenReady} from './support/studio-browser.mjs';
import {until} from './support/desktop-review-fixture.mjs';

test('the editor records Tab and a gamepad button swap without losing either edit', {timeout:60000}, async t=>{
 const browser=await studioBrowser(t),c=await studioPage(t,browser,1280,900),p=await c.phone(),page=c.page;
 const sends=(control,value)=>page.waitForFunction((c,v)=>document.querySelector('.control-hit[data-control='+c+'] kbd')?.dataset.sends===v,{},control,value);
 await page.waitForSelector('[data-control="b0"]');await reach(page,'[data-control="b0"]');await reach(page,'.kind-tile[data-kind=key]');
 await page.waitForSelector('.key-target.listening');await page.keyboard.press('Tab');await sends('b0','key:Tab');
 p.input([0]);await until(()=>c.events.some(e=>e.key==='Tab'&&e.down));p.input([]);
 c.app.helperMessage({type:'capabilities',os:'Windows',gamepadAvailable:true,gamepadBackend:'Xbox 360 (ViGEmBus)',vigemBus:'ready'});
 await c.api({action:'studio-select',playerId:p.id,mode:'gamepad',id:'gamepad'});await page.waitForFunction(()=>document.querySelector('#stage-phone').dataset.mode==='gamepad');
 for(const [button,target]of [['b0','1'],['b1','0']]){await reach(page,'[data-control="'+button+'"]');await reach(page,'.pad-picker .pad-target[data-pad="'+target+'"]');await sends(button,'pad:'+target);}
 const s=await(await fetch(c.base+'/api/status',{headers:{Authorization:'Bearer '+c.app.ownerToken}})).json(),phone=s.room.players.find(q=>q.id===p.id);
 const profile=s.presets.presets.find(q=>q.id===phone.effectivePresetId);
 assert.deepEqual(profile.buttons.slice(0,2).map(b=>b?.type==='pad'?b.button:b),[1,0],'both edits are saved');
});

test('the current studio explains direct-app restrictions and names the phone receiving control', {timeout:60000},async t=>{
 const browser=await studioBrowser(t),c=await studioPage(t,browser,1280,900),page=c.page,p=await c.phone({name:'Named phone'});
 await page.waitForSelector('[data-control="b0"]');await c.api({action:'studio-select',playerId:p.id,mode:'deck',id:'browser'});await page.waitForSelector('.deck-tile');
 assert.match(await page.$eval('.stage',e=>e.innerText),/Named phone/);
 const web=await c.phone({secure:false,platform:'web',version:'1.12.0',name:'Browser phone'});
 await page.waitForSelector('[data-phone="'+web.id+'"]');await clickWhenReady(page,'[data-phone="'+web.id+'"]');
 await page.waitForFunction(()=>document.querySelector('.mode-tile[data-mode="deck"]')?.disabled===true);
 // The line stays short: the button beside each name shows the code, its question mark says why (Needs the app).
 assert.deepEqual(await page.$$eval('.mode-slot:has(.mode-tile:disabled) .mode-fix',fixes=>fixes.map(f=>f.getAttribute('aria-label'))),['Show QR, Trackpad','Show QR, Keyboard','Show QR, Button deck']);
 assert.equal(await page.$$eval('.mode-slot:has(.mode-tile:disabled) .mode-help .help',e=>e.length),3);
});
