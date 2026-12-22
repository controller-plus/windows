import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {PROFILE_BUILT_INS, validateProfile} from './web/profile-model.mjs';
import {MAX_REMEMBERED_PHONES} from './limits.mjs';

const blank = () => ({version:1, custom:[], assignments:{}, defaults:null});
export function createProfileStore({initial=blank(),write=async()=>{},warning=''}={}) {
  let state = check(initial), pending = Promise.resolve();
  function check(s) {
    if (!s || s.version !== 1 || !Array.isArray(s.custom) || s.custom.length > 96 || !s.assignments || typeof s.assignments !== 'object' || Array.isArray(s.assignments) || Object.keys(s.assignments).length > MAX_REMEMBERED_PHONES) throw Error('Invalid profile library.');
    const custom=s.custom.map(validateProfile), all=[...PROFILE_BUILT_INS,...custom], ids=new Set(all.map(p=>p.id));
    if (ids.size !== all.length) throw Error('Profile IDs must be unique.');
    for (const [key,choices] of Object.entries(s.assignments)) {
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(key) || ['__proto__','constructor','prototype'].includes(key) || !choices || typeof choices!=='object' || Array.isArray(choices) || Object.entries(choices).some(([mode,id])=> !(['keys','deck'].includes(mode) && typeof id==='string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id)) && !all.some(p=>p.id===id && p.mode===mode))) throw Error('Invalid phone profile.');
    }
    if (s.defaults && (!['gamepad','keys','trackpad','keyboard','deck'].includes(s.defaults.mode) || typeof s.defaults.id!=='string' || s.defaults.id.length>64)) throw Error('Invalid new-phone profile.');
    return structuredClone({...s,custom});
  }
  const all = () => [...PROFILE_BUILT_INS,...state.custom];
  const get = id => structuredClone(all().find(p=>p.id===id) || null);
  function change(fn) {
    const task=pending.then(async()=>{const next=structuredClone(state), result=fn(next);const checked=check(next);await write(checked);state=checked;return result;});
    pending=task.catch(()=>{});return task;
  }
  return {
    get, warning, list:()=>structuredClone(all()), default:()=>['gamepad','keys'].includes(state.defaults?.mode)?structuredClone(state.defaults):null,
    idFor:(key,mode)=>state.assignments[key]?.[mode],
    choice(key,mode) {return get(state.assignments[key]?.[mode]) || get(PROFILE_BUILT_INS.find(p=>p.mode===mode)?.id);},
    assign(key,id) {return change(s=>{const p=get(id);if(!p)throw Error('Choose an existing profile.');if(!s.assignments[key] && Object.keys(s.assignments).length>=MAX_REMEMBERED_PHONES)delete s.assignments[Object.keys(s.assignments)[0]];s.assignments[key]={...s.assignments[key],[p.mode]:id};});},
    reference(key,mode,id) {return change(s=>{if(!['keys','deck'].includes(mode))throw Error('Choose a mode.');if(!s.assignments[key] && Object.keys(s.assignments).length>=MAX_REMEMBERED_PHONES)delete s.assignments[Object.keys(s.assignments)[0]];s.assignments[key]={...s.assignments[key],[mode]:id};});},
    setDefault(mode,id) {if(!['gamepad','keys'].includes(mode))return Promise.reject(Error('Choose a phone that is here now to allow control of this computer.'));return change(s=>s.defaults={mode,id});},
    edit(id,{config,name,copy=false,reset=false}={}) {return change(s=>{
      const source=get(id);if(!source)throw Error('Choose an existing profile.');
      const duplicate=copy || source.builtin;
      if (duplicate && s.custom.length>=96)throw Error('Keep at most 96 custom profiles.');
      const p=validateProfile({...source,id:duplicate?'s-'+crypto.randomBytes(10).toString('hex'):id,name:name || (duplicate?('My '+source.name).slice(0,40):source.name),config:reset?get(source.base).config:config || source.config});
      if(duplicate)s.custom.push(p);else s.custom[s.custom.findIndex(p=>p.id===id)]=p;
      return p;
    });},
    forget(key) {return change(s=>{delete s.assignments[key];});},
    remove(id) {return change(s=>{const p=get(id);if(!p || p.builtin)throw Error('Built-in profiles stay in the library.');s.custom=s.custom.filter(p=>p.id!==id);for(const choices of Object.values(s.assignments))if(choices[p.mode]===id)delete choices[p.mode];if(s.defaults?.id===id)s.defaults={mode:p.mode,id:p.base};});},
    flush:()=>pending,
  };
}
export async function openProfiles(directory) {
  const file=path.join(directory,'profiles.json');let initial=blank(),warning='';
  try { const stat=await fs.lstat(file);if(!stat.isFile()||stat.size>262144)throw Error('Profile library is too large.');initial=JSON.parse(await fs.readFile(file,'utf8'));createProfileStore({initial}); }
  catch(error) {if(error.code!=='ENOENT'){initial=blank();warning='Could not read profiles.json. Your saved file has been kept. Restore a readable file before saving profiles.';}}
  return createProfileStore({initial,warning,write:async state=>{
    if(warning)throw Error(warning);
    await fs.mkdir(directory,{recursive:true,mode:0o700});const temp=file+'.'+crypto.randomBytes(6).toString('hex')+'.tmp';
    try{await fs.writeFile(temp,JSON.stringify(state,null,2)+'\n',{flag:'wx',mode:0o600});await fs.rename(temp,file);}finally{await fs.rm(temp,{force:true});}
  }});
}
