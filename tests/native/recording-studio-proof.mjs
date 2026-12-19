// Local diagnosis of the shared browser flow. No native helper is started.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {setup,until} from '../support/desktop-review-fixture.mjs';
import {proveStudio} from './studio-phone.mjs';
const cleanup=[],t={after:fn=>cleanup.push(fn)};
const events=[];let c;
 c=await setup(t,{ask:true,assets:true,platform:'linux',helperOptions:{platform:'linux',onEvent:e=>{events.push(e);if(e.type==='system-permission')queueMicrotask(()=>c?.app.helperMessage({type:'system-permission',enabled:e.enabled}));}}});
const root=process.env.STUDIO_RECORDING_PROOF_DIR;await fs.mkdir(root,{recursive:true});
try {
 c.app.helperMessage({type:'capabilities',os:'Linux',gamepadAvailable:true,systemAvailable:true});
 const p=await c.phone({name:'Recording fixture'});await c.api({action:'let-in',playerId:p.id});
 const a={recording:true,id:p.id,base:c.base,ownerURL:c.address.ownerURL.replace('localhost','127.0.0.1'),status:async()=>(await fetch(c.base+'/api/status',{headers:{Authorization:'Bearer '+c.app.ownerToken}})).json(),action:async body=>{const r=await c.api(body);assert.equal(r.status,200);return r;}};
 await proveStudio({a,observed:events,root,until,windows:false,recording:true,pass:console.log});
} finally {for(const fn of cleanup.reverse())await fn();}
