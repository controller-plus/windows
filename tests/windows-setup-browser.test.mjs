import './support/reserved-ports.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {studioBrowser,studioPage} from './support/studio-browser.mjs';

test('Windows driver setup never covers the brand, QR code or phone list', {timeout:120000},async t=>{
 const browser=await studioBrowser(t),c=await studioPage(t,browser,1280,900,{helperOptions:{platform:'win32'}}),page=c.page;
 c.app.helperMessage({type:'capabilities',os:'Windows',gamepadAvailable:true,systemAvailable:true});await c.phone({name:'Setup phone'});await page.waitForSelector('.controller-art');
 const out=process.env.WINDOWS_SETUP_QA_DIR;if(out)await fs.mkdir(out,{recursive:true});
 for(const [width,height]of [[900,640],[1280,900],[1440,900]]){
  await page.setViewport({width,height});
  for(const state of ['missing','installing','restart-required','failed','finished']){
   c.app.helperMessage({type:'capabilities',os:'Windows',systemAvailable:true,gamepadAvailable:state==='finished',vigemBus:state==='finished'?'ready':'missing',driverInstall:state==='missing'?null:state,driverMessage:state==='failed'?'Driver setup was cancelled.':undefined});
   const expected={missing:'',installing:'Installing the bundled Xbox controller driver. Approve the Windows administrator prompt.','restart-required':'Restart Windows to finish driver setup. Keys and mouse works until then.',failed:'Driver setup was cancelled.',finished:''}[state];
   await page.waitForFunction(({expected,ready})=>document.querySelector('#backend-status').textContent===expected&&document.querySelector('#install-driver').hidden===ready,{}, {expected,ready:state==='finished'});
   const geometry=await page.evaluate(()=>{
    const b=e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom};};
    const card=b(document.querySelector('.status-card')),rail=b(document.querySelector('.rail'));
    const overlap=r=>Math.min(card.right,r.right)-Math.max(card.x,r.x)>1&&Math.min(card.bottom,r.bottom)-Math.max(card.y,r.y)>1;
    return {within:card.x>=rail.x&&card.right<=rail.right&&card.y>=rail.y&&card.bottom<=rail.bottom,overlaps:['.rail-brand .brand','.pairing-panel','.phones-card'].filter(selector=>overlap(b(document.querySelector(selector))))};
   });
   assert.equal(geometry.within,true,width+' '+state);assert.deepEqual(geometry.overlaps,[],width+' '+state);
   if(['installing','restart-required'].includes(state))assert(!await page.$('[aria-label="Install driver for Game controller"]'),'do not offer a second installer while setup is active');
   if(out)await page.screenshot({path:path.join(out,width+'x'+height+'-'+state+'.png')});
  }
 }
});
