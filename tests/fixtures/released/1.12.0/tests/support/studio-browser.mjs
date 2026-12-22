import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {setup,root,pause} from './desktop-review-fixture.mjs';
const require=createRequire(import.meta.url),puppeteer=(()=>{try{return require('puppeteer-core');}catch{return require('/opt/homebrew/lib/node_modules/puppeteer-core');}})();
// Phone state can redraw a control between querying it and dispatching a click.
// Locators wait for a visible, stable control and reacquire detached elements.
export const clickWhenReady=(page,selector)=>page.locator(selector).click();
export const focusWhenReady=(page,selector)=>page.waitForFunction(selector=>{
 const e=document.querySelector(selector);if(!e?.checkVisibility()||e.disabled)return false;
 e.focus({preventScroll:true});return document.activeElement===e;
},{},selector);
export async function studioBrowser(t){
 for(;process.platform==='darwin';){const m=execFileSync('/usr/bin/memory_pressure',[],{encoding:'utf8'}).trim().split('\n').at(-1);if(Number(m.match(/(\d+)%/)?.[1])>=25)break;await pause(1000);}
 const browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH||(process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':process.platform==='linux'?'/usr/bin/google-chrome':'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),headless:true,pipe:true,userDataDir:await fs.mkdtemp(path.join(root,'tmp','studio-regression-')),args:['--enable-automation','--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--disable-gpu','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});browser.__studioCleanups=[];t.after(async()=>{const errors=[];for(const cleanup of browser.__studioCleanups.reverse())try{await cleanup();}catch(e){errors.push(e);}await browser.close();if(errors.length)throw errors[0];});return browser;
}
export async function studioPage(t,browser,width=900,height=640,options={}){
 const c=await setup({after:fn=>browser.__studioCleanups.push(fn)},{ask:false,assets:true,...options}),page=await browser.newPage(),errors=[];browser.__studioCleanups.push(async()=>{if(!page.isClosed())await page.close();if(errors.length)throw Error(errors.join('\n'));});page.on('pageerror',e=>errors.push(e.stack||e.message));await page.setViewport({width,height});await page.setRequestInterception(true);page.on('request',r=>{const u=new URL(r.url());return u.origin===c.base||['blob:','data:'].includes(u.protocol)?r.continue():r.abort();});await page.goto(c.address.ownerURL.replace('localhost','127.0.0.1'),{waitUntil:'networkidle0'});return {...c,page};
}
