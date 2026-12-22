import {createEditQueue,applyChanges} from './edit-queue.mjs';
import {mountUpdates} from './updates.mjs';
import {Session} from '../sdk/src/index.mjs';
import {BUILT_INS,nativeReady} from './preset-model.mjs';
import {MODES} from './profile-model.mjs';
import {createControllerHero} from './controller-hero.mjs';
import {createDeckStudio} from './deck-studio.mjs';
import {createLookStudio} from './look-studio.mjs';
import {profileSide} from './profile-side.mjs';
import {previewTheme} from './look-themes.mjs';
import {mountLookPreview} from './look-preview.mjs';
import {mountPlayNow} from './play-now.mjs';

import {createJoinPrompt} from './join-prompt.mjs';
import {helpButton} from './help.mjs';

import {permissionGuide} from './permission.mjs';
import {confirmDelete} from './confirm.mjs';
const $=id=>document.getElementById(id);
const el=(tag,props={},...children)=>{const n=Object.assign(document.createElement(tag),props);n.append(...children.filter(v=>v!=null));return n;};
const button=(text,fn,cls='btn light small')=>el('button',{type:'button',className:cls,textContent:text,onclick:fn});
const params=new URLSearchParams(location.hash.slice(1));let owner=params.get('token'),room=params.get('room');
if(owner&&room){sessionStorage.setItem('tap-desktop',JSON.stringify({owner,room}));history.replaceState(null,'',location.pathname);}else try{({owner,room}=JSON.parse(sessionStorage.getItem('tap-desktop')||'{}'));}catch{}
let rows=[],remembered=[],presets=BUILT_INS,studio={profiles:[],defaults:{mode:'gamepad',id:'pad-xbox'}},decks=[],backend={},selected='',stageKey='',tab='controls',stageMap,stageView,localLink='',awayLink='',away=false,qrKey='',qrBlob;
let playNow=null,gameView,emptyPreview,firstMinuteTimer;
const celebrated=new Set();
const modeName=mode=>MODES.find(([id])=>id===mode)?.[1]||'Game controller';
const modeOf=p=>p.mode || (p.controller?.kind==='gamepad' || !p.controller ? (presets.find(q=>q.id===(p.effectivePresetId||p.profile?.presetId))?.kind==='keys'?'keys':'gamepad'):p.controller.kind);
const catalog=()=>[...studio.profiles.filter(q=>!['keys','deck'].includes(q.mode)),...presets.filter(q=>q.kind==='keys').map(q=>({...q,mode:'keys',builtin:q.id===q.base})),...decks.map(q=>({...q,mode:'deck',base:q.base||q.id,builtin:['media','browser','meetings','desktop','streaming','steam'].includes(q.id)}))];
const settingOf=(p,id)=>p.settings?.find(s=>s.id===id);
const modeColors={gamepad:'#ff5a5f',keys:'#ffc83d',trackpad:'#35d3ee',keyboard:'#4cd47a',deck:'#a78bfa'};
const colorOf=p=>modeColors[modeOf(p)];
const tag=p=>p.remembered?'—':String(p.id).toUpperCase();
const route=p=>p.connected?({local:'On this Wi-Fi',lan:'On this Wi-Fi · indirect',p2p:'Peer to peer',turn:'Through a nearby server',relay:'Through our server'}[p.route]||'On this Wi-Fi'):'Not here now';
const ping=p=>p.pingMs==null?'':(p.pingMs<1?'<1':Math.round(p.pingMs))+' ms';
const subtitle=p=>p.remembered?['Not here now',seen(p.lastSeen)].join(' · '):['Player '+p.id.replace('p',''),route(p),ping(p)].filter(Boolean).join(' · ');
const profilesFor=mode=>catalog().filter(q=>q.mode===mode).sort((a,b)=>Number(!!b.builtin)-Number(!!a.builtin));
const profileOf=(p,mode=modeOf(p))=>catalog().find(q=>q.id===(p.studioProfileId||p.profileId)&&q.mode===mode)||catalog().find(q=>q.id===(p.profile?.presetId)&&q.mode===mode)||profilesFor(mode)[0];
function allPhones(){
 const live=rows.filter(p=>p.connected),disconnected=rows.filter(p=>!p.connected&&!remembered.some(q=>q.id===p.pairingId));
 const absent=remembered.filter(p=>!live.some(q=>q.pairingId===p.id)).map(p=>({...p,id:'remembered:'+p.id,pairingId:p.id,remembered:true,connected:false,approved:true,studioProfileId:p.profileId,settings:null}));
 return [...live.filter(p=>p.approved===false),...live.filter(p=>p.approved!==false),...disconnected,...absent];
}
async function request(url,body,method){
 let response;try{response=await fetch(url,{method:method || (body?'POST':'GET'),headers:{Authorization:'Bearer '+owner,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});}catch{throw Error('Could not reach Controller+. Try again in a moment.');}
 if(!response.ok){const e=await response.json().catch(()=>({}));throw Object.assign(Error(e.message||({secure_phone_required:'Open the Controller+ app on this Wi-Fi.',phone_disconnected:'Reconnect this phone, then try again.'}[e.error])||'That change could not be saved. Try again.'),{status:response.status});}return response;
}
let roomRevision=-1,catalogRevision=-1;
function acceptRoom(room){if(!room?.players)return false;const revision=room.revision??0;if(revision<roomRevision)return false;roomRevision=revision;rows=room.players;return true;}
function accept(data){if(data.room)acceptRoom(data.room);const revision=data.revision??data.room?.revision;if(revision!=null&&revision<catalogRevision)return;if(revision!=null)catalogRevision=revision;if(data.studio)studio=data.studio;if(data.presets)presets=data.presets.presets;if(data.decks)decks=data.decks;}
const enqueueEdit=createEditQueue();
function action(body){return enqueueEdit(()=>sendAction(typeof body==='function'?body():body));}
async function sendAction(body){try{const data=await(await request('/api/action',body)).json();accept(data);$('error').textContent='';render();return data;}catch(e){$('error').textContent=e.message;throw e;}}
const safely=fn=>()=>Promise.resolve().then(fn).catch(()=>{});
function clearMonitor(){for(const id of ['left-dot','right-dot'])$(id).style.transform='translate(0px,0px)';for(const b of $('buttons').children)b.classList.remove('on');const canvas=$('surface-test');canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);}
function selectPhone(id){if(id!==selected)clearMonitor();selected=id;stageKey='';render();}
const cards=new Map(),absentDivider=el('div',{className:'absent-divider',textContent:'Not here now'}),freeSeat=el('div',{className:'free-seat'},el('span',{className:'avatar',textContent:'+'}),el('span',{},el('b',{textContent:'Free seat'}),el('small',{textContent:'Scan the code to join'})));
function phonePicture(p){const mode=modeOf(p);return el('span',{className:'pc-art role-'+mode},el('span',{className:'role-art'}));}
function phoneCard(p){let card=cards.get(p.id);if(!card){card=button('',()=>{const now=allPhones().find(q=>q.id===p.id);if(now?.approved===false)joinPrompt.open(now.id);selectPhone(p.id);},'phone-card');card.dataset.phone=p.id;card.append(el('span',{className:'avatar'}),el('span',{className:'pc-text'},el('strong'),el('small'),el('small',{className:'phone-route'})),phonePicture(p));cards.set(p.id,card);}
 card.className='phone-card'+(p.id===selected?' selected':'')+(p.approved===false&&p.connected?' waiting':'')+(!p.connected?' absent':'');card.style.setProperty('--c',colorOf(p));card.setAttribute('aria-pressed',String(p.id===selected));card.children[0].textContent=tag(p);card.children[1].children[0].textContent=p.name;card.children[1].children[1].textContent=p.approved===false?'Wants to join':modeName(modeOf(p))+' · '+(profileOf(p)?.name||'');card.children[1].children[2].textContent=p.connected?route(p)+(ping(p)?' · '+ping(p):''):seen(p.lastSeen);card.lastChild.className='phone-delay';card.lastChild.textContent=p.connected?ping(p):'';return card;}
function seen(at){if(!at)return'Reconnecting';const days=Math.floor((Date.now()-at)/86400000);return days<1?'Last here today':days===1?'Last here yesterday':'Last here '+days+' days ago';}
function renderPhones(){const phones=allPhones(),nodes=[];let divider=false;
 for(const p of phones){if(!p.connected&&!divider){nodes.push(absentDivider);divider=true;}nodes.push(phoneCard(p));}
 if(phones.filter(p=>p.connected).length<8)nodes.push(freeSeat);
 const host=$('players');if(nodes.some((n,i)=>n!==host.children[i])||nodes.length!==host.children.length){const focused=document.activeElement?.dataset.phone;host.replaceChildren(...nodes);if(focused)cards.get(focused)?.focus({preventScroll:true});}
 for(const id of cards.keys())if(!phones.some(p=>p.id===id))cards.delete(id);
 $('seat-count').textContent=rows.filter(p=>p.connected).length+' / 8';
}
function status(){$('storage-warning').textContent=(studio.warnings||[]).join(' ');const problem=rows.find(p=>(p.connected||!p.pairingId&&p.id===selected)&&p.inputProblem)?.inputProblem,waiting=rows.find(p=>p.approved===false&&p.connected),stopped=['stopped','unavailable'].includes(backend.phase),starting=backend.phase==='starting';
 const text=problem?.text || (waiting?waiting.name+' wants to join':stopped?'Computer input stopped. Reopen Controller+.':starting?'Starting computer input…':'Ready');$('backend-name').textContent=text;$('backend-status').textContent=problem?.hint || (waiting?'Check its code, then let it in.':'');$('lamp').classList.toggle('ready',!problem&&!waiting&&!stopped&&!starting);$('backend-help').dataset.help='Each phone has one mode and a saved profile. Changes save automatically. '+(problem?.hint||'');
 $('install-driver').hidden=backend.os!=='Windows'||backend.vigemBus!=='missing';$('install-driver').disabled=['installing','restart-required'].includes(backend.driverInstall);
 if(backend.os==='Windows'){const message=({installing:'Installing the bundled Xbox controller driver. Approve the Windows administrator prompt.', 'restart-required':'Restart Windows to finish driver setup. Keys and mouse works until then.',failed:backend.driverMessage||'Driver setup could not finish. Try again.'})[backend.driverInstall];if(message)$('backend-status').textContent=message;$('install-driver').textContent=backend.driverInstall==='installing'?'Installing…':'Install Xbox controller driver';}
 document.querySelector('.status-card').classList.toggle('has-details',!!$('backend-status').textContent||!$('install-driver').hidden);
}
function availability(p,mode){
 if(p.remembered)return ['trackpad','keyboard','deck'].includes(mode)&&modeOf(p)!==mode?{text:'Needs this phone here',help:'Reconnect this phone before allowing it to control your computer.',label:'Show QR',action:()=>document.querySelector('.add').scrollIntoView({block:'center'})}:null;
 if(mode==='gamepad'&&backend.os==='Windows'&&!nativeReady(backend)&&['installing','restart-required'].includes(backend.driverInstall))return{text:backend.driverInstall==='installing'?'Installing driver':'Restart Windows',help:backend.driverInstall==='installing'?'Driver setup is running. Keys and mouse works while it finishes.':'Restart Windows to finish driver setup. Keys and mouse works until then.',label:'Use Keys and mouse',action:null};
 if(mode==='gamepad'&&!nativeReady(backend))return {text:backend.os==='macOS'?'Needs macOS access':backend.os==='Linux'?'Needs input access':'Needs the driver',help:backend.os==='macOS'?'Use a signed Controller+ build with virtual gamepad access. Keys and mouse works now.':backend.os==='Windows'?'Install the Xbox controller driver. Keys and mouse works now.':'Game controller, keys and mouse all need access to /dev/uinput. Follow the Linux input setup below, then reopen Controller+.',action:backend.os==='Windows'?()=>action({action:'install-xbox-driver'}):backend.os==='Linux'?()=>document.querySelector('.linux-input-setup')?.scrollIntoView({block:'nearest'}):null,label:backend.os==='Windows'?'Install driver':backend.os==='Linux'?'Input setup':'Use Keys and mouse'};
 if(!['keys','gamepad'].includes(mode)){
  if(!p.inApp)return{text:'Needs the app',help:'Open the Controller+ app on your phone, then scan this computer’s code.',label:'Show QR',action:()=>{document.querySelector('.add').scrollIntoView({block:'center'});}};
  if(!p.secure||p.remote)return{text:'Needs the same Wi-Fi',help:'Connect the phone app directly to this computer on the same Wi-Fi. Scan the code shown here.',label:'Show QR',action:()=>document.querySelector('.add').scrollIntoView({block:'center'})};
  if(p.drawsScreens===false)return{text:'Update the phone app',help:'Update Controller+ on the phone to use this mode.',label:'Show QR',action:()=>document.querySelector('.add').scrollIntoView({block:'center'})};
 }
 if(mode!=='gamepad'&&(backend.os==='macOS'?!backend.systemEnabled:backend.systemAvailable===false))return{text:backend.os==='macOS'?'Needs macOS access':'Needs input access',help:'Allow Controller+ to press keys and move the pointer on this computer.',label:backend.os==='macOS'?'Allow access':'Input setup',action:backend.os==='macOS'?()=>action({action:'accessibility-open'}):()=>document.querySelector('.input-problem,.linux-input-setup')?.scrollIntoView({block:'nearest'})};
 return null;
}
function selectProfile(p,mode,id){return action({action:'studio-select',...identity(p),mode,id});}
const identity=p=>p.remembered?{pairing:p.pairingId}:{playerId:p.id};
function modeBar(p){const bar=el('div',{className:'mode-bar roles',role:'radiogroup','ariaLabel':'Phone mode'});
 for(const [mode,title]of MODES){const unavailable=availability(p,mode),wrap=el('div',{className:'mode-slot'}),chosen=modeOf(p)===mode;
 const b=button('',safely(()=>{const q=profilesFor(mode).find(q=>q.id===p.lastProfiles?.[mode])||profilesFor(mode)[0];return selectProfile(p,mode,q.id);}),'mode-tile role role-'+mode+(chosen?' on':''));b.dataset.mode=mode;b.dataset.focusKey='mode:'+mode;b.setAttribute('role','radio');b.setAttribute('aria-checked',String(chosen));b.disabled=!!unavailable;b.style.setProperty('--mode',modeColors[mode]);b.append(el('span',{className:'role-art'}),el('span',{className:'mode-copy'},el('b',{textContent:title}),el('small',{textContent:unavailable?.text||({gamepad:'For computer games',keys:'Each button presses a key',trackpad:'Move the pointer',keyboard:'Type on this computer',deck:'Your shortcuts, one tap'})[mode]})));wrap.append(b);
 if(unavailable){const fix=button(unavailable.label,safely(unavailable.action||(()=>selectProfile(p,'keys',profilesFor('keys')[0].id))),'mode-fix');fix.setAttribute('aria-label',unavailable.label+' for '+title);wrap.append(el('div',{className:'mode-help'},fix,helpButton(unavailable.help)));}else wrap.append(el('div',{className:'mode-help spacer','ariaHidden':'true'}));bar.append(wrap);}
 return bar;
}
const sharedReviewed=new Set(),sharedPending=new Map();
function usersOf(profile,p){return allPhones().filter(q=>q.id!==p.id && profileOf(q)?.id===profile.id).map(q=>q.name);}
async function beforeEdit(profile,p){const users=usersOf(profile,p);if(!users.length||profile.builtin||sharedReviewed.has(profile.id))return true;if(sharedPending.has(profile.id))return sharedPending.get(profile.id);const host=document.querySelector('.inspector');const pending=new Promise(resolve=>{const note=el('div',{className:'shared-edit-notice',role:'status'},el('span',{textContent:'Also on '+users.join(', ')+'. Apply this change to their phones too?'}));const done=ok=>{if(ok)sharedReviewed.add(profile.id);note.remove();resolve(ok);};note.append(button('Edit for everyone',()=>done(true),'btn primary'),button('Cancel',()=>done(false)));host.append(note);note.scrollIntoView({block:'nearest'});});sharedPending.set(profile.id,pending);try{return await pending;}finally{sharedPending.delete(profile.id);}}
let stopLook,surfaceMonitorTimer;
function offer(p,message){const line=document.querySelector('.pro-offer');if(!line)return;line.replaceChildren(el('span',{textContent:message||'Get Pro in the phone app.'}));line.hidden=false;if(p.canOpenPro)line.append(button('Open Pro on '+p.name,safely(()=>action({action:'open-pro',playerId:p.id}))));}
function dismissFirstMinute(p){
 if(p.firstMinuteDismissed)return;
 p.firstMinuteDismissed=true;
 document.querySelector('.play-offer')?.remove();document.querySelector('.hero')?.classList.remove('has-play-offer');
 action({action:'first-minute-dismiss',playerId:p.id}).catch(()=>{});
}
function syncFirstMinuteDismissal(p){
 if(!p.firstMinuteDismissed)return;
 document.querySelector('.play-offer')?.remove();document.querySelector('.hero')?.classList.remove('has-play-offer');
 const header=document.querySelector('.stage-head');
 if(header&&p.connected&&p.approved&&p.firstPressAt!=null&&!header.querySelector('.play-again'))
  header.insertBefore(button('Play now',safely(()=>action({action:'play-now-open',playerId:p.id})),'btn light small play-again'),header.lastChild);
}
function firstMinute(p,hero,strip,normal){
 hero.dataset.firstPress=String(p.firstPressAt??'');
 clearTimeout(firstMinuteTimer);
 if(!p.connected||!p.approved)return;
 const lcd=strip.querySelector('.lcdbar');lcd.setAttribute('role','status');lcd.setAttribute('aria-live','polite');lcd.textContent=normal;
 if(p.firstPressAt==null){lcd.textContent='PRESS ANY BUTTON ON YOUR PHONE';return;}
 const remaining=p.firstPressAt+2000-Date.now(),stamp=p.id+':'+p.firstPressAt;
 if(remaining>0){
  lcd.textContent='IT WORKS. PLAYER '+p.id.replace('p','')+' IS READY.';
  if(!celebrated.has(stamp)){hero.classList.add('first-press');celebrated.add(stamp);}
  firstMinuteTimer=setTimeout(()=>{if(lcd.isConnected)lcd.textContent=normal;hero.classList.remove('first-press');},remaining);
 }
 if(p.firstMinuteDismissed||tab!=='controls'||p.inputProblem)return;
 const offer=el('div',{className:'play-offer'},el('div',{},el('h3',{textContent:'Take it for a spin.'}),el('p',{textContent:'A quick race. Just steer and boost.'})),el('div',{className:'play-offer-actions'},button('Play now',safely(()=>action({action:'play-now-open',playerId:p.id})),'btn primary play-open'),button('Set up for my own games',()=>dismissFirstMinute(p),'quiet-key setup-own')));
 hero.classList.add('has-play-offer');hero.append(offer);
}
function showGame(){
 $('play-now').hidden=!playNow;
 if(!playNow){gameView?.destroy();gameView=null;return;}
 $('stage-empty').hidden=true;$('stage-phone').hidden=true;
 stageMap?.destroy();stageView?.destroy?.();stopLook?.();stageMap=stageView=null;stageKey='';
 emptyPreview?.();emptyPreview=null;
 gameView??=mountPlayNow($('play-now'),{close:safely(()=>action({action:'play-now-close'})),restart:safely(()=>action({action:'play-now-restart',playerId:rows.find(p=>p.connected&&p.approved)?.id}))});
 gameView.update(playNow);
}
function renderStage(){
 if(playNow){showGame();return;}showGame();
 const p=allPhones().find(q=>q.id===selected);$('stage-empty').hidden=!!p;$('stage-phone').hidden=!p;$('input-test').hidden=true;
 if(!p){stageMap?.destroy();stageView?.destroy?.();stopLook?.();stageMap=stageView=null;stageKey='';emptyPreview??=mountLookPreview(document.querySelector('.empty-controller'),{finish:'classic',layout:'classic',interactive:false,effects:false,name:'PLAYER 1',route:'READY TO PLAY'});return;}
 emptyPreview?.();emptyPreview=null;
 if(p.studioProfileId&&!catalog().some(q=>q.id===p.studioProfileId&&q.mode===modeOf(p)))return;
 const {pingMs,firstMinuteDismissed,firstPressAt,...steady}=p,key=JSON.stringify([steady,backend,studio,presets,decks,tab]);if(key===stageKey){
  if($('stage-connection'))$('stage-connection').textContent=subtitle(p);
  const hero=document.querySelector('.hero');
  if(hero&&hero.dataset.firstPress!==String(p.firstPressAt??''))firstMinute(p,hero,hero.querySelector('.hero-strip'),modeName(modeOf(p)).toUpperCase()+' · '+(profileOf(p)?.name||'').toUpperCase());
  syncFirstMinuteDismissal(p);return;
 }stageKey=key;
 const active=document.activeElement,focused=active?.dataset.focusKey,selection=typeof active?.selectionStart==='number'?[active.selectionStart,active.selectionEnd,active.selectionDirection]:null;stageMap?.destroy();stageView?.destroy?.();stopLook?.();stageMap=stageView=null;
 const mode=modeOf(p),profile=profileOf(p),stage=$('stage-phone');stage.style.setProperty('--mode',colorOf(p));document.querySelector('.studio').style.setProperty('--mode',colorOf(p));stage.dataset.mode=mode;
 const remove=button(p.remembered?'Forget':'Remove',safely(()=>action(p.remembered?{action:'forget',pairing:p.pairingId}:{action:'remove',playerId:p.id})),'btn light small danger');
 const header=el('header',{className:'stage-head'},el('div',{className:'stage-title'},el('h1',{textContent:p.name}),el('p',{id:'stage-connection',textContent:subtitle(p)})));
 const tabs=el('div',{className:'mode-tabs',role:'tablist',ariaLabel:'Phone settings'});
 for(const [id,name]of [['controls','Controls'],['look','Look']]){const b=button(name,()=>{tab=id;stageKey='';renderStage();},'mode-tab'+(tab===id?' on':''));b.dataset.tab=id;b.dataset.focusKey='tab:'+id;b.setAttribute('role','tab');b.setAttribute('aria-selected',String(tab===id));tabs.append(b);}header.append(tabs);
 if(p.connected&&p.approved&&p.firstMinuteDismissed&&p.firstPressAt!=null)header.append(button('Play now',safely(()=>action({action:'play-now-open',playerId:p.id})),'btn light small play-again'));
 header.append(remove);
 const hero=el('section',{className:'hero'}),strip=el('div',{className:'hero-strip'},el('span',{className:'lcdbar',textContent:modeName(mode).toUpperCase()+' · '+(profile?.name||'').toUpperCase()}),el('span',{className:'hero-hint',textContent:tab==='look'?'Choose a finish. See it on your phone.':mode==='deck'?'Click a button to edit. Drag to move.':['keys','gamepad'].includes(mode)?'Click a control to change what it sends.':'Use your phone to try the controls.'}));
 const art=el('div',{className:'hero-controller'}),inspect=el('div',{className:'inspector-content'}),inspectorShell=el('div',{className:'inspector',ariaLabel:'Selected control'},inspect),pro=el('div',{className:'pro-offer',hidden:true,role:'status'});hero.append(strip,art,inspectorShell,pro);
 const side=tab==='look'?el('aside',{className:'profile-side look-side'}):profileSide({p,mode,profile,profiles:profilesFor(mode),phones:allPhones().map(q=>({...q,profileId:profileOf(q)?.id})),action,identity:identity(p),modeName:modeName(mode),tag,os:backend.os,currentProfile:()=>profileOf(allPhones().find(q=>q.id===p.id)||p,mode),offer:text=>offer(p,text),selectProfile:id=>selectProfile(p,mode,id)}),bench=el('div',{className:'workbench'},hero,side);
 const notices=el('div',{className:'stage-notices'});if(p.approved===false)notices.append(el('div',{className:'row-note waiting'},el('b',{textContent:p.name+' wants to join'}),button('Review phone',()=>joinPrompt.open(p.id))));if(p.remembered)notices.append(el('span',{textContent:'These choices will be here when '+p.name+' returns.'}));else notices.append(...permissionGuide(p,backend,{el,action:body=>action(body).catch(()=>{}),request}));
 inspectorShell.prepend(notices);
 stage.replaceChildren(header,modeBar(p),bench);
 let savedId=profile.id;
 const save=(edit,before)=>enqueueEdit(async()=>{
  let latest=catalog().find(q=>q.id===savedId&&q.mode===mode);if(!latest)throw Error('This profile was removed. Choose another profile.');
  if(!await beforeEdit(latest,p))return;
  latest=catalog().find(q=>q.id===savedId&&q.mode===mode);if(!latest)throw Error('This profile was removed. Choose another profile.');
  let data=structuredClone(['keys','deck'].includes(mode)?latest:latest.config);
  if(typeof edit==='function')edit(data);else data=before?applyChanges(before,edit,data):{...data,...edit};
  if(mode==='keys'||mode==='deck'){delete data.mode;delete data.builtin;}
  const result=await sendAction({action:'studio-edit',...identity(p),mode,id:savedId,...(mode==='keys'?{preset:data}:mode==='deck'?{deck:data}:{config:data})});savedId=result.id;return result;
 });
 const upload=async(url,file)=>{const r=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+owner,'Content-Type':file.type||'application/octet-stream','X-Filename':file.name.replace(/[^\x20-\x7e]|[\\/]/g,'_')},body:file});if(!r.ok)throw Error('The file could not be added.');return r.json();};
 const mount=(overrides={})=>{
  stageMap?.destroy();stageView?.destroy?.();stageMap=stageView=null;art.replaceChildren();
  if(['keys','gamepad'].includes(mode))stageMap=createControllerHero({host:art,inspector:inspect,phone:p,mode,profile,preset:presets.find(q=>q.id===profile.id),backend,save,beforeEdit:()=>beforeEdit(profile,p),look:tab==='look',overrides,chooseType:type=>selectProfile(p,'gamepad','pad-'+type)});
  else if(mode==='deck')stageMap=createDeckStudio({os:backend.os,host:art,inspector:inspect,phone:p,deck:decks.find(q=>q.id===profile.id),save,turnPage:pageId=>p.remembered?Promise.resolve():action(()=>({action:'studio-page',...identity(p),mode:'deck',id:savedId,pageId})),request,upload,offer:text=>offer(p,text),beforeEdit:()=>beforeEdit(profile,p),look:tab==='look',finish:overrides.finish||settingOf(p,'finish')?.value||'classic',colour:overrides.colour||settingOf(p,'controller-color')?.value,lcdColour:overrides.lcdColour||settingOf(p,'lcd-color')?.value});
  else {
   const surfaceHost=el('div',{className:'surface-hero'});art.append(surfaceHost);
   import('../sdk/web/surface.mjs').then(async({createSurfaceView})=>{const [m,{PAD_THEMES}]=await Promise.all([import('./deck-surface.mjs'),import('../sdk/web/gamepad-paint.mjs')]);if(!surfaceHost.isConnected)return;const skin=overrides.finish||settingOf(p,'finish')?.value||'classic',previous=PAD_THEMES[skin];PAD_THEMES[skin]=previewTheme(skin,overrides.colour||settingOf(p,'controller-color')?.value,overrides.lcdColour||settingOf(p,'lcd-color')?.value);stageView=createSurfaceView({element:surfaceHost,skin,insets:()=>({left:0,right:0,bottom:0}),onEvent(){}});if(previous)PAD_THEMES[skin]=previous;else delete PAD_THEMES[skin];stageView.show(mode==='trackpad'?m.trackpadSurface({quick:true}):m.keyboardSurface({quick:true,live:true,language:profile.config.language}));});
   if(tab==='controls'){
    inspect.replaceChildren(el('div',{className:'inspect-title'},el('div',{},el('h3',{textContent:mode==='trackpad'?'Pointer speed':'Keyboard language'}),el('p',{textContent:mode==='trackpad'?'Uses this computer’s tracking curve and scroll direction.':'Each key types on this computer as you press it.'}))));
    if(mode==='trackpad'){const speed=el('input',{type:'range',min:.25,max:3,step:.25,value:profile.config.speed,ariaLabel:'Pointer speed'}),out=el('output',{textContent:profile.config.speed+'×'});speed.oninput=()=>out.textContent=speed.value+'×';speed.onchange=safely(()=>save({speed:Number(speed.value)}));inspect.append(speed,out);}
    else {const lang=el('select',{ariaLabel:'Keyboard language'},...['auto','en','tr','de','fr','es','ja','ko','zh','ar','ru'].map(id=>new Option(({auto:'Phone language',en:'English',tr:'Türkçe',de:'Deutsch',fr:'Français',es:'Español',ja:'日本語',ko:'한국어',zh:'中文',ar:'العربية',ru:'Русский'})[id],id)));lang.value=profile.config.language;lang.onchange=safely(()=>save({language:lang.value}));inspect.append(lang);}
   }
  }
 };
 if(profile){mount();if(tab==='look')stopLook=createLookStudio({phone:p,side,inspector:inspect,preview:mount,set:(id,value)=>action({action:'phone-settings',playerId:p.id,set:{[id]:value}}).catch(()=>{}),offer:text=>offer(p,text)});}
 art.addEventListener('click',e=>{if(e.target.closest('.control-hit,.deck-hit')&&p.approved&&!p.remembered)dismissFirstMinute(p);},{capture:true});
 firstMinute(p,hero,strip,modeName(mode).toUpperCase()+' · '+(profile?.name||'').toUpperCase());
 if(focused){const next=[...stage.querySelectorAll('[data-focus-key]')].find(n=>n.dataset.focusKey===focused);next?.focus({preventScroll:true});if(next&&selection&&typeof next.setSelectionRange==='function')next.setSelectionRange(...selection);}
}
function renderSettings(){const mode=$('default-mode'),picker=$('default-profile');if(!mode.options.length)for(const [id,title]of MODES.filter(([id])=>['keys','gamepad'].includes(id)))mode.append(new Option(title,id));if(document.activeElement!==mode)mode.value=studio.defaults.mode;const options=profilesFor(mode.value);picker.replaceChildren(...options.map(p=>new Option(p.name,p.id)));picker.value=options.some(q=>q.id===studio.defaults.id)?studio.defaults.id:options[0]?.id;}
function render(){const phones=allPhones();if(!phones.find(p=>p.id===selected)?.connected)clearMonitor();if(!phones.some(p=>p.id===selected))selected=phones[0]?.id||'';document.body.classList.toggle('first-open',!phones.length&&!playNow);renderPhones();status();renderStage();renderSettings();joinPrompt.update(rows);}
const joinPrompt=createJoinPrompt({request,picture:phonePicture,select:selectPhone});
async function api(method,url,body){return(await request(url,body,method)).json();}
$('rotate').onclick=safely(()=>action({action:'rotate'}));$('ask-new').onclick=safely(()=>action({action:'ask-new-phones',enabled:$('ask-new').getAttribute('aria-checked')!=='true'}));$('settings-open').onclick=()=>{$('settings-dialog').showModal();};$('settings-close').onclick=()=>$('settings-dialog').close();$('install-driver').onclick=safely(()=>action({action:'install-xbox-driver'}));
$('default-mode').onchange=()=>{const mode=$('default-mode').value;studio.defaults={mode,id:profilesFor(mode)[0]?.id};renderSettings();action({action:'studio-default',mode,id:studio.defaults.id}).catch(()=>{});};$('default-profile').onchange=safely(()=>action({action:'studio-default',mode:$('default-mode').value,id:$('default-profile').value}));
$('away').onclick=()=>{away=!away&&!!awayLink;showCode();};
async function showCode(){const key=away?awayLink:localLink;if(key===qrKey)return;qrKey=key;$('away').textContent=away?'Show the Wi-Fi code':'Phone on another network?';$('room-code').textContent=away?'ANYWHERE':room;try{const blob=URL.createObjectURL(await(await request('/api/qr'+(away?'?away=1':''))).blob());$('qr').src=blob;if(qrBlob)URL.revokeObjectURL(qrBlob);qrBlob=blob;}catch(e){$('error').textContent=e.message;}}
for(const label of ['A','B','X','Y','L','R','L2','R2','SEL','START','L3','R3','↑','↓','←','→'])$('buttons').append(el('span',{textContent:label}));
if(!owner||!room)$('error').textContent='Open this page from the Controller+ desktop app.';
else {const stop=mountUpdates({request});window.addEventListener('pagehide',stop,{once:true});const session=new Session({endpoint:location.origin.replace(/^http/,'ws')+'/ws',room,token:owner,role:'host'});
 session.on('state',f=>{if(!acceptRoom(f.room))return;playNow=f.playNow||null;render();});
 session.on('play-now',f=>{playNow=f.game;if(!gameView)renderStage();else gameView.update(playNow);});
 session.on('desktop-status',f=>{backend=f.backend;accept(f);remembered=f.phones||[];const ask=$('ask-new');ask.classList.toggle('on',f.askNewPhones);ask.setAttribute('aria-checked',String(f.askNewPhones));localLink=f.joinURL;awayLink=f.remote?.state==='ready'?f.remote.joinURL:null;$('away-wrap').hidden=!awayLink;$('phone-link').href=f.joinURL;$('reach').textContent=awayLink?'Phones can connect from other networks.':'Phones on this Wi-Fi can connect.';showCode();render();});
 session.on('input-monitor',f=>{if(f.player!==selected)return;stageMap?.monitor(f);$('left-dot').style.transform='translate('+f.axes[0]*15+'px,'+f.axes[1]*15+'px)';$('right-dot').style.transform='translate('+f.axes[2]*15+'px,'+f.axes[3]*15+'px)';[...$('buttons').children].forEach((b,i)=>b.classList.toggle('on',f.buttons[i]>.5));});
 session.on('surface-monitor',f=>{if(f.player!==selected)return;stageMap?.monitor(f);if(stageView){
   const host=document.querySelector('.surface-hero'),matches={Backspace:'backspace',Enter:'enter',Tab:'tab',Escape:'esc',ArrowLeft:'arrow-left',ArrowRight:'arrow-right',ArrowUp:'arrow-up',ArrowDown:'arrow-down'},key=matches[f.key]||f.key,target=stageView.targets().find(t=>t.id===key||t.label?.toLowerCase()===key?.toLowerCase())||stageView.targets().find(t=>t.kind==='trackpad');
   if(host&&target){host.querySelector('.surface-live')?.remove();const box=host.getBoundingClientRect(),r=target.artwork||target.rect,light=el('span',{className:'surface-live'});Object.assign(light.style,{left:r[0]-box.left+'px',top:r[1]-box.top+'px',width:r[2]+'px',height:r[3]+'px'});host.append(light);clearTimeout(surfaceMonitorTimer);surfaceMonitorTimer=setTimeout(()=>light.remove(),180);}
  }const canvas=$('surface-test'),ctx=canvas.getContext('2d');ctx.clearRect(0,0,190,50);ctx.fillStyle='#c7e39b';ctx.font='14px system-ui';ctx.fillText(f.label,8,29);});
 session.on('error',f=>$('error').textContent=f.message);session.on('disconnected',()=>$('error').textContent='Reconnecting…');session.on('welcome',()=>{$('error').textContent='';});session.connect().catch(e=>$('error').textContent=e.message);
}
