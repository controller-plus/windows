import {deckSurface,DECK_ICONS,DECK_COLORS,keyColor} from './deck-surface.mjs';
import {normalizeSurface,layoutSurface,surfaceFit,keyGrid} from '../sdk/src/surface.mjs';
import {paintSurfaceShell,paintSurfaceLCD,paintKey} from '../sdk/web/surface-paint.mjs';
import {previewTheme} from './look-themes.mjs';
import {ALLOWED_KEYS} from './preset-model.mjs';
import {PRO_ACTIONS} from './pro-model.mjs';
const el=(tag,props={},...children)=>{const n=Object.assign(document.createElement(tag),props);n.append(...children.filter(v=>v!=null));return n;};
const button=(text,fn,cls='chip-btn')=>el('button',{type:'button',className:cls,textContent:text,onclick:()=>Promise.resolve().then(fn).catch(e=>{document.getElementById('error').textContent=e.message;})});
const uid=()=>crypto.randomUUID().replaceAll('-','').slice(0,16);
const memory=new Map();
export const comboText=(keys,os='macOS')=>(keys||[]).map(k=>({...((os==='macOS')?{cmd:'⌘',ctrl:'⌃',alt:'⌥',shift:'⇧'}:{cmd:os==='Windows'?'Win':'Super',ctrl:'Ctrl',alt:'Alt',shift:'Shift'}),Space:'Space',ArrowLeft:'←',ArrowRight:'→',ArrowUp:'↑',ArrowDown:'↓',BracketLeft:'[',BracketRight:']'})[k]||k.replace(/^Key|^Digit/,'')).join(os==='macOS'?'':' + ');
const moreDefaults={obs:{type:'obs',op:'record-toggle'},streamerbot:null,light:null,sound:null,timer:{type:'timer',id:'timer',op:'start',seconds:60},counter:{type:'counter',id:'count',op:'add',step:1},multi:{type:'multi',steps:[]},page:null,steam:{type:'steam',op:'library'}};
export function createDeckStudio({host,inspector,phone,deck,save,turnPage,request,upload,offer,beforeEdit,os='macOS',look=false,finish='classic',colour=null,lcdColour=null}){
 const showCombo=keys=>comboText(keys,os);
 let d=structuredClone(deck),state=memory.get(phone.id)||{page:0,key:null,kind:null,recording:false},drag=null,dead=false,flash='',timer;
 state.page=Math.min(state.page,d.pages.length-1);if(phone.pro!==true&&d.pages[state.page].proOwner&&!(phone.proIdentities||[]).includes(d.pages[state.page].proOwner))state.page=0;if(!memory.has(phone.id))state.key=d.pages[state.page].keys[d.id==='browser'?2:0]?.id||null;memory.set(phone.id,state);
 const events=new AbortController(),wrap=el('div',{className:'deck-art'}),canvas=el('canvas',{width:1000,height:470}),targets=el('div',{className:'deck-targets'}),pages=el('div',{className:'deck-page-tabs'});wrap.append(canvas,targets);host.append(wrap,pages);
 const fieldTimers=new Map();
 const page=()=>d.pages[state.page],key=()=>page().keys.find(k=>k.id===state.key),theme=previewTheme(finish,colour,lcdColour),ctx=canvas.getContext('2d');
 const field=(title,input)=>el('label',{className:'inspector-field'},el('span',{textContent:title}),input);
 function select(options,value,change,label){const s=el('select',{},...options.map(o=>new Option(o[1],o[0])));s.value=value;s.setAttribute('aria-label',label);s.onchange=()=>change(s.value);return s;}
 function input(value,change,label,type='text'){const i=el(type==='textarea'?'textarea':'input',{value:value||'',maxLength:type==='textarea'?1024:256});i.setAttribute('aria-label',label);i.dataset.focusKey='deck-field:'+label;const flush=()=>{clearTimeout(fieldTimers.get(i)?.timer);fieldTimers.delete(i);change(i.value);};i.onchange=flush;i.oninput=e=>{if(e.isComposing)return;clearTimeout(fieldTimers.get(i)?.timer);fieldTimers.set(i,{flush,timer:setTimeout(flush,220)});};i.addEventListener('compositionend',()=>i.oninput({isComposing:false}));return i;}
 async function edit(fn){if(!await beforeEdit())return;const before=structuredClone(d);fn();draw();const snapshot=structuredClone(d);for(const p of snapshot.pages)for(const k of p.keys)for(const slot of ['action','hold','double']){const a=k[slot];if(a&&(a.type==='streamerbot'&&!a.action||a.type==='light'&&!a.device||a.type==='sound'&&!a.file))k[slot]={type:'hotkey',keys:[]};}await save(snapshot,before).catch(()=>{});}
 function showPage(index){const target=d.pages[index];if(target.proOwner&&phone.pro!==true&&!(phone.proIdentities||[]).includes(target.proOwner))return offer('Extra pages come with Pro in the phone app.');state.page=index;state.key=null;state.kind=null;draw();renderInspector();return turnPage?.(target.id);}
 function draw(){
  const view=deckSurface(d,state.page,{pro:phone.pro===true,identities:phone.proIdentities||[]}),desc=normalizeSurface(view.surface),fit=surfaceFit(1000,470,{left:0,right:0,bottom:0}),layout=layoutSurface(desc,fit);
  ctx.resetTransform();ctx.clearRect(0,0,1000,470);ctx.scale(fit.scale,fit.scale);ctx.translate((1000/fit.scale-fit.size[0])/2,(470/fit.scale-fit.size[1])/2);paintSurfaceShell(ctx,layout,fit,theme,finish);targets.replaceChildren();
  const offset=[(1000-fit.size[0]*fit.scale)/2,(470-fit.size[1]*fit.scale)/2];
  for(const part of layout.parts){if(part.node.type==='lcd')paintSurfaceLCD(ctx,part.rect,theme,part.node,{menu:false,blink:true});if(part.node.type!=='keys')continue;
   for(const cell of keyGrid(part.node,part.rect)){
    const navigation=cell.key.event==='deck-page',k=navigation?null:page().keys.find(k=>k.id===cell.key.id),r=cell.rect;
    const full=page().keys.length>=Math.min(32,d.columns*d.rows);
    if(k||navigation||full)paintKey(ctx,cell.key,r,theme,{shape:part.node.shape,selected:k?.id===state.key,pressed:flash===k?.id,accent:'#a78bfa'});
    else {ctx.save();ctx.strokeStyle=theme.print+'80';ctx.lineWidth=2;ctx.setLineDash([8,6]);ctx.beginPath();ctx.roundRect(...r,14);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle=theme.print;ctx.font='700 30px system-ui';ctx.textAlign='center';ctx.fillText('+',r[0]+r[2]/2,r[1]+r[3]/2+10);ctx.restore();}
    if(look||!k&&!navigation&&full)continue;
    const b=button('',()=>{if(navigation)return showPage((state.page+cell.key.payload.delta+d.pages.length)%d.pages.length);state.recording=false;if(k){state.key=k.id;state.kind=null;}else{state.key=null;state.kind='choose';}renderInspector();draw();},navigation?'deck-nav':'deck-hit'+(k?.id===state.key?' selected':'')+(!k?' add-slot':''));
    b.dataset.key=navigation?cell.key.id:k?.id||'add';b.setAttribute('aria-label',navigation?(cell.key.payload.delta<0?'Previous page':'Next page'):k?k.label+' · '+(k.action.type==='hotkey'?showCombo(k.action.keys):k.action.type):'Add a button');
    Object.assign(b.style,{left:(offset[0]+r[0]*fit.scale)/10+'%',top:(offset[1]+r[1]*fit.scale)/4.7+'%',width:r[2]*fit.scale/10+'%',height:r[3]*fit.scale/4.7+'%'});
    if(navigation){targets.append(b);continue;}
    if(k){b.draggable=true;b.ondragstart=e=>{drag=k.id;e.dataTransfer.setData('text/plain',k.id);};b.ondragend=e=>{if(drag&&e.dataTransfer.dropEffect==='none'){const box=wrap.getBoundingClientRect();if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)remove(drag);}drag=null;};}
    b.ondragover=e=>e.preventDefault();b.ondrop=e=>{e.preventDefault();const id=e.dataTransfer.getData('text/plain');drag=null;edit(()=>{const from=page().keys.findIndex(k=>k.id===id);if(from<0)return;const [moving]=page().keys.splice(from,1),to=k?page().keys.findIndex(x=>x.id===k.id):page().keys.length;page().keys.splice(Math.max(0,to),0,moving);});};targets.append(b);
   }
  }
  pages.replaceChildren();if(d.pages.length>1)for(const [i,p]of d.pages.entries())pages.append(button(p.name,()=>showPage(i),'chip-btn'+(i===state.page?' on':'')));
  if(!look)pages.append(button('+ Page',()=>{if(phone.pro!==true)return offer('Extra pages come with Pro.');if(d.pages.length>=12)return;edit(()=>{d.pages.push({id:uid(),name:'Page '+(d.pages.length+1),keys:[]});state.page=d.pages.length-1;state.key=null;});},'quiet-key'));
 }
 function remove(id=state.key){if(!id)return;state.key=null;state.kind=null;edit(()=>page().keys=page().keys.filter(k=>k.id!==id));renderInspector();}
 async function kind(type){state.recording=false;
  if(type==='more'&&phone.pro!==true){state.kind='more';renderInspector();offer('Get Pro in the phone app for these actions.');return;}
  state.kind=type;state.recording=type==='shortcut';
  if(type==='more'){renderInspector();return;}
  const action=type==='shortcut'?{type:'hotkey',keys:[]}:type==='open'?{type:'open',target:{kind:'app',value:''}}:type==='text'?{type:'text',text:''}:{type:'media',key:'play-pause'};
  const k=key();if(!k&&page().keys.length>=Math.min(32,d.columns*d.rows))throw Error('This page is full. Add a page or remove a button.');if(k){await edit(()=>k.action=action);}else {const k={id:uid(),label:type==='shortcut'?'Shortcut':type==='text'?'Text':type==='open'?'Open':'Play / pause',icon:type==='shortcut'?'tab':type==='text'?'chat':type==='open'?'home':'play',action};state.key=k.id;await edit(()=>page().keys.push(k));}
  renderInspector();
 }
 function renderInspector(){if(look)return;const k=key();inspector.replaceChildren();
  const selectedPage=page(),management=el('details',{className:'deck-page-settings'},el('summary',{textContent:'Page settings'}));
  const name=input(selectedPage.name,v=>edit(()=>selectedPage.name=v.slice(0,24)),'Page name');name.maxLength=24;management.append(field('Page name',name));
  for(const [platform,title]of [os==='macOS'?['mac','Mac app ID']:os==='Windows'?['windows','Windows app']:['linux','Linux app']])management.append(field('Follow '+title,input(selectedPage.followApp?.[platform]||'',v=>edit(()=>{const follow={...selectedPage.followApp};if(v.trim())follow[platform]=v.trim();else delete follow[platform];if(Object.keys(follow).length)selectedPage.followApp=follow;else delete selectedPage.followApp;}),'Page follow '+platform)));
  const removePage=button('Remove page',()=>{if(d.pages.length===1)return;const index=d.pages.findIndex(p=>p.id===selectedPage.id),previous=d.pages[Math.max(0,index-1)===index?1:Math.max(0,index-1)].id;edit(()=>{d.pages=d.pages.filter(p=>p.id!==selectedPage.id);const retarget=a=>{if(a?.type==='page'&&a.page===selectedPage.id)a.page=previous;if(a?.type==='multi')a.steps.forEach(s=>retarget(s.action));};for(const p of d.pages)for(const k of p.keys)for(const a of [k.action,k.hold,k.double])retarget(a);state.page=d.pages.findIndex(p=>p.id===previous);state.key=null;state.kind=null;});renderInspector();});removePage.disabled=d.pages.length===1;management.append(removePage);inspector.append(management);
  const full=!k&&page().keys.length>=Math.min(32,d.columns*d.rows);
  const title=el('div',{className:'inspect-title'},el('div',{},el('h3',{textContent:k?.label||(full?'Choose a button':'Add a button')}),el('p',{textContent:full?'This page is full. Select a button above to edit it.':'What should this button do?'})));inspector.append(title);if(full)return;
  const choices=el('div',{className:'deck-kinds'});for(const [id,title,sub]of [['shortcut','Press a shortcut','Press the keys now'],['open','Open','An app, site or file'],['text','Type text','A phrase or emoji'],['media','Media','Play, volume, mic'],['more','More','OBS, lights, timers…']]){const b=button('',()=>kind(id),'kind-choice'+(state.kind===id?' on':''));b.dataset.kind=id;b.append(el('b',{textContent:title}),el('small',{textContent:sub}));if(id==='more')b.append(el('span',{className:'pro-tag',textContent:'PRO'}));choices.append(b);}inspector.append(choices);
  const fields=el('div',{className:'deck-action-fields'});inspector.append(fields);
  if(state.kind==='more'){renderMore(fields,k);return;}if(!k)return;
  const a=k.action;
  if(a.type==='hotkey')fields.append(button(state.recording?'Press a shortcut now…':showCombo(a.keys)||'Press a shortcut…',()=>{state.recording=!state.recording;renderInspector();},'btn primary record-shortcut'),el('small',{textContent:'Escape cancels.'}));
  if(a.type==='text')fields.append(field('Text',input(a.text,v=>edit(()=>a.text=v),'Text to type','textarea')));
  if(a.type==='open'){
   fields.append(field('Open',select([['app','An app'],['url','A website'],['file','A file']],a.target.kind,v=>{edit(()=>a.target={kind:v,value:''});renderInspector();},'Open kind')));
   if(a.target.kind==='app'){const apps=select([['','Choose an app on this computer…']],a.target.value,v=>edit(()=>{a.target.value=v;if(k.label==='Open')k.label=apps.selectedOptions[0].textContent.slice(0,14);}), 'Installed app');fields.append(apps);request('/api/apps').then(r=>r.json()).then(list=>{if(!apps.isConnected)return;apps.replaceChildren(new Option('Choose an app…',''),...list.map(a=>new Option(a.name,a.value)));apps.value=a.target.value;}).catch(()=>{});}
   else fields.append(field(a.target.kind==='url'?'Website address':'File path',input(a.target.value,v=>edit(()=>a.target.value=v.trim()),a.target.kind==='url'?'Website address':'File path')));
  }
  if(['media','volume','mic'].includes(a.type))fields.append(field('Media',select([['play','Play / pause'],['previous','Previous'],['next','Next'],['down','Volume down'],['up','Volume up'],['mute','Mute sound'],['mic','Mute microphone']],a.type==='media'?a.key==='play-pause'?'play':a.key:a.type==='volume'?a.op:'mic',v=>edit(()=>{k.action=v==='mic'?{type:'mic',op:'toggle'}:['up','down','mute'].includes(v)?{type:'volume',op:v}:{type:'media',key:v==='play'?'play-pause':v};}), 'Media action')));
  if(PRO_ACTIONS.has(a.type)||['page','steam'].includes(a.type))renderAdvanced(fields,k,a);
  const more=el('details',{className:'button-details'},el('summary',{textContent:'Label, icon and colour'}));
  const icon=select(DECK_ICONS.map(v=>[v,v]),k.icon||'tab',v=>edit(()=>k.icon=v),'Button icon'),color=el('input',{type:'color',value:keyColor(k)});color.setAttribute('aria-label','Button colour');color.onchange=()=>edit(()=>k.color=color.value);
  const label=input(k.label,v=>edit(()=>k.label=v.slice(0,14)),'Button label');label.maxLength=14;more.append(field('Label',label),field('Icon',icon),field('Colour',color));fields.append(more,button('Remove button',()=>remove(),'quiet-key danger'));
 }
 function renderMore(fields,k){if(phone.pro!==true){fields.append(el('p',{className:'pro-line',textContent:'Get Pro in the phone app for OBS, Streamer.bot, lights, sounds, timers, counters and several steps.'}));return;}
  const picker=select([['','Choose an action…'],['obs','OBS Studio'],['streamerbot','Streamer.bot'],['light','Key Lights'],['sound','Play a sound'],['timer','Timer'],['counter','Counter'],['multi','Several steps'],['page','Go to a page'],['steam','Steam']],k?.action?.type||'',async type=>{
   if(!type)return;if(!k){await kind('shortcut');k=key();}state.kind='more';let a=structuredClone(moreDefaults[type]);if(type==='page')a={type:'page',page:d.pages[0].id};
   if(a){await edit(()=>k.action=a);renderInspector();}else {k.action={type};renderInspector();}
  },'More action');fields.append(picker);if(k)renderAdvanced(fields,k,k.action);
 }
 function renderAdvanced(fields,k,a){
  const update=fn=>{if(phone.pro!==true&&PRO_ACTIONS.has(a.type))return offer('Get Pro in the phone app to change this action.');return edit(fn);};
  if(a.type==='obs'){
   fields.append(field('In OBS',select([['record-toggle','Start / stop recording'],['stream-toggle','Start / stop streaming'],['replay-save','Save replay'],['virtualcam-toggle','Virtual camera'],['scene','Switch scene'],['mute-toggle','Mute input'],['source-toggle','Show / hide source'],['chapter','Chapter marker'],['studio-transition','Studio transition']],a.op,v=>{const next={type:'obs',op:v,...(v==='scene'?{scene:'Scene'}:v==='mute-toggle'?{input:'Mic'}:v==='source-toggle'?{scene:'Scene',source:'Source'}:v==='chapter'?{name:'Chapter'}:{})};update(()=>k.action=next);},'OBS action')));
   for(const name of ['scene','input','source','name'])if(a[name]!==undefined)fields.append(field(name[0].toUpperCase()+name.slice(1),input(a[name],v=>update(()=>a[name]=v),'OBS '+name)));
   connection(fields,'OBS Studio','obs',4455);
  }else if(a.type==='streamerbot'){
   const actions=select([['','Choose an action…']],a.action||'',v=>{const o=actions.selectedOptions[0];update(()=>k.action={type:'streamerbot',action:v,name:o.textContent});},'Streamer.bot action');fields.append(actions);request('/api/streamerbot').then(r=>r.json()).then(s=>{actions.replaceChildren(new Option('Choose an action…',''),...(s.actions||[]).map(a=>new Option(a.name,a.id)));actions.value=a.action||'';}).catch(()=>{});connection(fields,'Streamer.bot','streamerbot',8080);
  }else if(a.type==='light'){
   const lights=select([['','Choose a light…']],a.device||'',v=>update(()=>k.action={type:'light',device:v,op:'toggle'}),'Key Light');fields.append(lights);request('/api/lights?refresh=1').then(r=>r.json()).then(s=>{const list=Array.isArray(s)?s:s.lights||[];lights.replaceChildren(new Option('Choose a light…',''),...list.map(l=>new Option(l.name,l.id)));lights.value=a.device||'';}).catch(()=>{});const address=input('',()=>{},'Light network address');fields.append(field('Light network address',address),button('Add light',async()=>{await request('/api/lights',{host:address.value.trim()});renderInspector();}));
  }else if(a.type==='sound'){
   const file=el('input',{type:'file',accept:'audio/*'});file.setAttribute('aria-label','Sound file');file.onchange=async()=>{if(!file.files[0])return;try{const result=await upload('/api/sounds',file.files[0]);update(()=>k.action={type:'sound',file:result.id,mode:'play'});}catch(e){document.getElementById('error').textContent=e.message;}};fields.append(field('Sound',file));
  }else if(a.type==='timer'||a.type==='counter'){
   fields.append(field('Name',input(a.id,v=>update(()=>a.id=v),'Saved '+a.type+' name')),field('Action',select((a.type==='timer'?['start','stop','reset']:['add','sub','reset']).map(v=>[v,v]),a.op,v=>update(()=>{a.op=v;if(v==='stop'||v==='reset'){delete a.seconds;delete a.step;}}),a.type+' action')));
   if(!['stop','reset'].includes(a.op))fields.append(field(a.type==='timer'?'Seconds':'Amount',input(a.seconds||a.step||1,v=>update(()=>a[a.type==='timer'?'seconds':'step']=Math.max(1,Math.round(Number(v)))),a.type==='timer'?'Seconds':'Amount')));
  }else if(a.type==='multi'){
   for(const [i,step]of a.steps.entries()){
    const row=el('div',{className:'macro-step'},field('Wait (ms)',input(step.delay,v=>update(()=>step.delay=Math.max(0,Math.min(10000,Math.round(Number(v))))),'Step '+(i+1)+' delay')));
    row.append(field('Action',select([['text','Type text'],['hotkey','Press a shortcut'],['media','Media'],['open','Open website'],['obs','OBS recording']],step.action.type,v=>{update(()=>step.action=v==='text'?{type:'text',text:''}:v==='hotkey'?{type:'hotkey',keys:[]}:v==='media'?{type:'media',key:'play-pause'}:v==='open'?{type:'open',target:{kind:'url',value:''}}:{type:'obs',op:'record-toggle'});renderInspector();},'Step '+(i+1)+' action')));
    if(step.action.type==='text')row.append(field('Text',input(step.action.text,v=>update(()=>step.action.text=v),'Step '+(i+1)+' text')));
    if(step.action.type==='open')row.append(field('Website',input(step.action.target.value,v=>update(()=>step.action.target.value=v),'Step '+(i+1)+' website')));
    if(step.action.type==='hotkey')row.append(button(state.recording&&state.recordStep===i?'Press the keys…':showCombo(step.action.keys)||'Press a shortcut…',()=>{state.recordStep=i;state.recording=true;renderInspector();},'btn primary'));
    row.append(button('Remove',()=>{update(()=>a.steps.splice(i,1));renderInspector();}));fields.append(row);
   }
   fields.append(button('+ Add a step',()=>{update(()=>a.steps.push({delay:0,action:{type:'text',text:''}}));renderInspector();}));
  }else if(a.type==='page')fields.append(field('Page',select(d.pages.map(p=>[p.id,p.name]),a.page,v=>update(()=>a.page=v),'Target page')));
  else if(a.type==='steam')fields.append(field('Steam',select([['library','Library'],['bigpicture','Big Picture']],a.op,v=>update(()=>a.op=v),'Steam action')));
 }
 function connection(fields,title,route,port){const more=el('details',{className:'integration-connection'},el('summary',{textContent:'Connect '+title})),address=input('127.0.0.1',()=>{},title+' address'),portIn=input(port,()=>{},title+' port'),password=el('input',{type:'password',ariaLabel:title+' password'}),status=el('span',{role:'status'});more.append(field('Address',address),field('Port',portIn),field('Password',password),button('Connect',async()=>{try{await request('/api/'+route,{host:address.value,port:Number(portIn.value),password:password.value});status.textContent='Connected';renderInspector();}catch(e){status.textContent=e.message;}}),status);fields.append(more);}
 document.addEventListener('keydown',e=>{
  if(document.querySelector('dialog[open]'))return;
  if(state.recording){e.preventDefault();e.stopImmediatePropagation();if(e.code==='Escape'){state.recording=false;renderInspector();return;}if(e.repeat||/^(Meta|Control|Alt|Shift)/.test(e.code)||!ALLOWED_KEYS.includes(e.code))return;
   const keys=[...(e.metaKey?['cmd']:[]),...(e.ctrlKey?['ctrl']:[]),...(e.altKey?['alt']:[]),...(e.shiftKey?['shift']:[]),e.code];state.recording=false;const k=key();if(!k){state.pendingShortcut=keys;return;}if(state.recordStep!=null&&k.action.type==='multi'){const i=state.recordStep;delete state.recordStep;edit(()=>k.action.steps[i].action={type:'hotkey',keys});renderInspector();return;}edit(()=>{k.action={type:'hotkey',keys};k.label=showCombo(keys).slice(0,14);k.icon=e.code==='KeyT'?'plus':e.code==='KeyW'?'cross':'tab';k.color=e.code==='KeyW'?'#ef4444':e.code==='KeyT'?'#22b46b':'#3b82f6';});renderInspector();return;
  }
  if(['Delete','Backspace'].includes(e.key)&&!e.target.closest('input,textarea,select')&&key()){e.preventDefault();remove();}
 },{capture:true,signal:events.signal});
 if(state.pendingShortcut&&key()){const keys=state.pendingShortcut;delete state.pendingShortcut;edit(()=>{key().action={type:'hotkey',keys};key().label=showCombo(keys).slice(0,14);});}
 draw();if(!look)renderInspector();
 return {monitor(frame){if(frame.page){const i=d.pages.findIndex(p=>p.id===frame.page);if(i>=0)state.page=i;}if(frame.key){flash=frame.key;draw();clearTimeout(timer);timer=setTimeout(()=>{flash='';if(!dead)draw();},180);}},destroy(){dead=true;for(const field of [...fieldTimers.values()])field.flush();events.abort();clearTimeout(timer);wrap.remove();pages.remove();}};
}
