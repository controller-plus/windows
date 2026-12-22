import {mountLookPreview} from './look-preview.mjs';
import {phonePreview} from './look-options.mjs';
import {BUTTONS} from '../sdk/src/controls.mjs';
import {PAD_NAMES,TYPES,SHAPES,padConfig,phonePadLabels,identity} from './profile-model.mjs';
import {DIRECTIONS,targetLabel,supportedKeys,presetCaptions} from './preset-model.mjs';
import {facePicture} from './gamepad-editor.mjs';
import {labelCenter,bodyPath} from '../sdk/web/gamepad-layout.mjs';
const el=(tag,props={},...children)=>{const n=Object.assign(document.createElement(tag),props);n.append(...children.filter(v=>v!=null));return n;};
const button=(text,fn,cls='chip-btn')=>el('button',{type:'button',className:cls,textContent:text,onclick:fn});
const selections=new Map();
const names=['A button','B button','X button','Y button','Left shoulder','Right shoulder','Left trigger','Right trigger','Select','Start','Left stick tap','Right stick tap','D-pad up','D-pad down','D-pad left','D-pad right'];
export function createControllerHero({host,inspector,phone,mode,profile,preset,backend,save,beforeEdit,look=false,overrides={},chooseType}){
 const key=phone.id+mode,events=new AbortController();let selected=selections.get(key)??(mode==='keys'?0:-1),listening=false,lastInput={axes:[0,0,0,0],buttons:Array(16).fill(0)};
 const config=structuredClone(mode==='keys'?preset:profile.config),hits=new Map();
 const art=el('div',{className:'controller-art pad-picture'});host.append(art);
 const physicalMap=phone.profile?.buttons||identity(),logical=i=>i<16?Math.max(0,physicalMap.indexOf(i)):i;
 const label=i=>mode==='keys'?targetLabel(target(i)):config.buttons[logical(i)]<0?'Nothing':config.type==='playstation'&&config.buttons[logical(i)]<4?TYPES.playstation[config.buttons[logical(i)]]:PAD_NAMES[config.buttons[logical(i)]];
 const target=i=>i>=16?config.sticks[i-16].doubleTap:logical(i)>=12?config.dpad[logical(i)-12]:config.buttons[logical(i)];
 const setTarget=(c,i,t)=>{if(i>=16)c.sticks[i-16].doubleTap=t;else if(logical(i)>=12)c.dpad[logical(i)-12]=t;else c.buttons[logical(i)]=t;};
 const select=i=>{selected=i;selections.set(key,i);listening=false;renderInspector();for(const [id,h]of hits)h.classList.toggle('selected',id===i);};
 const options={...phonePreview(phone),...overrides,interactive:false,name:profile.name.toUpperCase(),route:mode==='keys'?'KEYS AND MOUSE':'GAME CONTROLLER',onLayout:layout};
 if(mode==='gamepad')options.mode=config.shape;
 options.view={...options.view,completeControls:true,faceLabels:phonePadLabels(mode==='gamepad'?config:{buttons:identity()},physicalMap)};
 let geometryKey='';const stop=mountLookPreview(art,options);
 function layout(g,size){
  const next=JSON.stringify([size,g.v,g.targets.map(t=>[t.id,t.center])]);if(next===geometryKey){for(const [i,h]of hits)h.classList.toggle('live',lastInput.buttons?.[i]>.5);return;}geometryKey=next;
  for(const h of hits.values())h.remove();hits.clear();if(look)return;
  const targets=g.targets;
  for(const t of targets){let i=BUTTONS.indexOf(t.id);if(t.id==='stick.left')i=10;if(t.id==='stick.right')i=11;
   if(i<0)continue;
   // The movement cap selects the stick; tap and double tap remain in its inspector.
   if(i===10||i===11){add(i===10?20:21,t.center,mode==='keys'?(config.sticks[i-10].mode==='keys'?(presetCaptions(config)?.['stick.'+(i===10?'left':'right')]||'Keys'):({mouse:'Mouse',scroll:'Scroll',off:'Off'})[config.sticks[i-10].mode]):(i===10?'Left stick':'Right stick'),g,size,true);continue;}
   add(i,t.center,label(i),g,size);
  }
  placeLabels(g,size);
 }
 function placeLabels(g,size){
  const scale=g.v.scale,point=c=>[g.v.x+c[0]*scale,g.v.y+c[1]*scale];
  const obstacles=g.targets.map(t=>{const [x,y]=point(t.center),r=t.id.startsWith('stick.')?(g.l.cap||52)*scale:t.id.startsWith('face.')?(g.l.faceRadius||t.radius||32)*scale*.8:t.id.startsWith('dpad.')?(g.l.arm||62)*scale*.28:9*size.width/720;return {x:x-r,y:y-r,w:r*2,h:r*2};});
  // SELECT/START are printed below their keys. Their names need clearance too.
  for(const c of [g.l.select,g.l.start].filter(Boolean)){
   const [x,y]=point(labelCenter(g.l,c,g.l.kind==='complete'?9:11));obstacles.push({x:x-27*scale,y:y-14*scale,w:54*scale,h:28*scale});
  }
  if(g.l.lcd){const [x,y,w,h]=g.l.lcd,[left,top]=point([x,y]);obstacles.push({x:left,y:top,w:w*scale,h:h*scale});}
  art.dataset.glyphBoxes=JSON.stringify(obstacles);
  const shell=g.l.bounds&&(g.l.grips||['console','compact'].includes(g.l.kind))?bodyPath(g.l):null,context=shell?document.createElement('canvas').getContext('2d'):null;
  const placed=[],overlap=(a,b)=>a.x<b.x+b.w+3&&a.x+a.w+3>b.x&&a.y<b.y+b.h+3&&a.y+a.h+3>b.y;
  for(const [i,h]of hits){
   const k=h.querySelector('kbd'),w=k.offsetWidth,hg=k.offsetHeight,cx=parseFloat(h.style.left)/100*size.width,cy=parseFloat(h.style.top)/100*size.height;
   const preferred=({0:[0,1],1:[1,0],2:[-1,0],3:[0,-1],4:[0,1],5:[0,1],6:[0,1],7:[0,1],8:[-1,1],9:[1,1],12:[0,-1],13:[1,0],14:[-1,0],15:[1,0],20:[1,0],21:[0,-1]})[i]||[0,1];
   const candidates=[];
   // Find the nearest clear piece of shell, keeping the entire cap in the art.
   // This also handles long key names and narrow windows without covering letters.
   for(let y=4;y<=size.height-hg-4;y+=5)for(let x=4;x<=size.width-w-4;x+=5){
    const box={x,y,w,h:hg};if(obstacles.some(o=>overlap(box,o))||placed.some(o=>overlap(box,o)))continue;
    if(i===13&&shell&&![[x,y],[x+w,y],[x,y+hg],[x+w,y+hg]].every(([px,py])=>context.isPointInPath(shell,(px-g.v.x)/scale,(py-g.v.y)/scale)))continue;
    const dx=x+w/2-cx,dy=y+hg/2-cy;
    candidates.push({box,score:dx*dx+dy*dy-(dx*preferred[0]+dy*preferred[1])*18});
   }
   candidates.sort((a,b)=>a.score-b.score);
   const box=candidates[0]?.box;if(!box)continue;placed.push(box);
   const dx=box.x+w/2-cx,dy=box.y+hg/2-cy;
   k.style.left='calc(50% + '+dx+'px)';k.style.top='calc(50% + '+dy+'px)';k.style.transform='translate(-50%,-50%)';
   const line=el('span',{className:'control-leader',ariaHidden:'true'}),angle=Math.atan2(dy,dx),radius=Math.min(h.offsetWidth,h.offsetHeight)*.46;
   const edge=Math.min(Math.abs(w/2/(Math.cos(angle)||.001)),Math.abs(hg/2/(Math.sin(angle)||.001)));
   Object.assign(line.style,{left:'calc(50% + '+Math.cos(angle)*radius+'px)',top:'calc(50% + '+Math.sin(angle)*radius+'px)',width:Math.max(0,Math.hypot(dx,dy)-radius-edge)+'px',transform:'rotate('+angle+'rad)'});h.prepend(line);
  }
 }
 function add(i,center,text,g,size,stick=false){
  const x=(g.v.x+center[0]*g.v.scale)/size.width*100,y=(g.v.y+center[1]*g.v.scale)/size.height*100;
  const b=button('',()=>select(i),'control-hit'+(selected===i?' selected':''));b.dataset.control='b'+i;b.dataset.focusKey='control:'+i;b.setAttribute('aria-label',(i>=20?(i===20?'Left':'Right')+' stick':names[i])+' · '+text);b.style.left=x+'%';b.style.top=y+'%';
  b.append(el('kbd',{textContent:text||'Off',className:!text||text==='Off'||text==='Nothing'?'off':''}));if(stick)b.classList.add('stick-hit');b.classList.toggle('live',lastInput.buttons?.[i]>.5);art.append(b);hits.set(i,b);
 }
 function commit(edit){return save(edit).catch(()=>{});}
 function assign(t){const i=selected;listening=false;return commit(c=>setTarget(c,i,t));}
 function field(title,input){return el('label',{className:'inspector-field'},el('span',{textContent:title}),input);}
 function choose(options,value,change,label){const s=el('select',{},...options.map(([v,n])=>new Option(n,v)));s.value=value;s.setAttribute('aria-label',label);s.onchange=()=>change(s.value);return s;}
 function range(title,value,change){const r=el('input',{type:'range',min:0,max:.4,step:.01,value}),out=el('output',{textContent:Math.round(value*100)+'%'});r.setAttribute('aria-label',title);r.oninput=()=>out.textContent=Math.round(r.value*100)+'%';r.onchange=()=>change(Number(r.value));return field(title,el('span',{className:'range-line'},r,out));}
 function renderInspector(){if(look)return;inspector.replaceChildren();
  if(selected>=20){const side=selected-20,stick=config.sticks[side],title=(side?'Right':'Left')+' stick';
   inspector.append(el('div',{className:'inspect-title'},el('span',{className:'control-badge',textContent:side?'R':'L'}),el('div',{},el('h3',{textContent:title}),el('p',{textContent:mode==='keys'?'Movement, tap and double tap':'Movement and direction'}))));
   const settings=el('div',{className:'inspect-fields'});
   if(mode==='keys'){
    settings.append(field('Movement',choose([['keys','Keys'],['mouse','Mouse pointer'],['scroll','Scroll'],['off','Off']],stick.mode,v=>commit(c=>c.sticks[side].mode=v),title+' mode')));
    if(stick.mode==='keys'){
     const directions=el('div',{className:'direction-keys'});DIRECTIONS.forEach((d,j)=>directions.append(button(d+' '+targetLabel(stick.directions[j]),()=>{selected=30+side*4+j;renderDirection(side,j);},'chip-btn')));settings.append(directions);
    }else if(['mouse','scroll'].includes(stick.mode)){const speed=el('input',{type:'range',min:.25,max:3,step:.25,value:stick.speed||1});speed.setAttribute('aria-label',title+' speed');speed.onchange=()=>commit(c=>c.sticks[side].speed=Number(speed.value));settings.append(field('Speed',speed));}
    settings.append(button('Tap · '+targetLabel(config.buttons[10+side]),()=>select(10+side)),button('Double tap · '+targetLabel(stick.doubleTap),()=>select(16+side)));
   }else {settings.append(range('Dead zone',stick.deadzone,v=>commit(c=>c.sticks[side].deadzone=v)));const inv=el('input',{type:'checkbox',checked:stick.invertY});inv.onchange=()=>commit(c=>c.sticks[side].invertY=inv.checked);settings.append(field('Invert up / down',inv));const sw=el('input',{type:'checkbox',checked:config.swapSticks});sw.onchange=()=>commit(c=>c.swapSticks=sw.checked);settings.append(field('Swap sticks',sw),button('Stick press · '+label(10+side),()=>select(10+side)));}
   inspector.append(settings);return;
  }
  if(mode==='gamepad'&&selected<0){
   inspector.append(el('div',{className:'inspect-title'},el('div',{},el('h3',{textContent:'Button layout'}),el('p',{textContent:'Click a control above to remap it.'}))));
   const types=el('div',{className:'types',role:'radiogroup',ariaLabel:'Controller type'});
   for(const [type,title]of [['xbox','Xbox'],['playstation','PlayStation'],['nintendo','Nintendo']]){const b=button('',()=>profile.builtin&&chooseType?chooseType(type):commit(c=>{c.type=type;c.buttons=padConfig(type).buttons;}),'type-tile'+(config.type===type?' on':''));b.dataset.type=type;b.setAttribute('role','radio');b.setAttribute('aria-checked',String(config.type===type));b.append(facePicture(type),el('b',{textContent:title}));types.append(b);}
   const settings=el('div',{className:'inspect-fields pad-feel'},field('Shape',choose(SHAPES,config.shape,v=>commit(c=>c.shape=v),'Controller shape')),range('Stick dead zone',config.sticks[0].deadzone,v=>commit(c=>c.sticks.forEach(s=>s.deadzone=v))),field('Trigger feel',choose([['linear','Linear'],['soft','Soft'],['firm','Firm']],config.triggerFeel||'linear',v=>commit(c=>c.triggerFeel=v),'Trigger feel')));
   const identity=backend.os==='macOS'?'Games see a PlayStation controller on this Mac.':backend.os==='Windows'?'Games see an Xbox 360 controller on this PC.':'Games see a generic gamepad on Linux.';
   inspector.append(types,settings,el('small',{className:'inspector-note',textContent:identity+' Button layout changes the phone’s labels.'}));return;
  }
  const title=selected<4?(options.view.faceLabels?.[BUTTONS[selected]]||PAD_NAMES[selected])+' button':selected>=16?(selected===16?'Left':'Right')+' stick double tap':names[selected];
  inspector.append(el('div',{className:'inspect-title'},el('span',{className:'control-badge',textContent:selected<4?(options.view.faceLabels?.[BUTTONS[selected]]||PAD_NAMES[selected]):selected>=12?'✛':'●'}),el('div',{},el('h3',{textContent:title}),el('p',{textContent:'Now sends '+(selected>=16?targetLabel(target(selected)):label(selected))+'.'+(mode==='keys'&&target(selected)?.type==='key'&&!supportedKeys(backend).includes(target(selected).code)?' This key is unavailable on this computer.':'')}))));
  const actions=el('div',{className:'inspect-actions'});
  if(mode==='keys'){
   const record=button(listening?'Press a key now…':'Press a key…',()=>{listening=!listening;renderInspector();},'btn primary record-key');actions.append(record);
   actions.append(field('Mouse click',choose([['','Choose…'],['0','Left click'],['1','Right click'],['2','Middle click'],['double','Double click']],'',v=>v&&assign(v==='double'?{type:'double-click'}:{type:'mouse',button:Number(v)}),'Mouse click')),button('Nothing',()=>assign(null)));
   const keys=choose([['','Or choose a key…'],...supportedKeys(backend).map(code=>[code,targetLabel({type:'key',code})])],'',code=>code&&assign({type:'key',code}),'Keys on this computer');actions.append(keys);
   if(listening)actions.append(button('Cancel',()=>{listening=false;renderInspector();}));
  }else {
   actions.append(field('Sends',choose([[-1,'Nothing'],...PAD_NAMES.map((n,i)=>[i,config.type==='playstation'&&i<4?TYPES.playstation[i]:n])],config.buttons[logical(selected)],v=>commit(c=>c.buttons[logical(selected)]=Number(v)),'Gamepad button')),button('Button layout',()=>select(-1)));
  }
  inspector.append(actions);
 }
 function renderDirection(side,j){inspector.replaceChildren(el('div',{className:'inspect-title'},el('div',{},el('h3',{textContent:(side?'Right':'Left')+' stick '+DIRECTIONS[j]}),el('p',{textContent:'Now sends '+targetLabel(config.sticks[side].directions[j])}))),button('Press a key…',()=>{listening=true;},'btn primary'),button('Back to stick',()=>select(side+20)));}
 document.addEventListener('keydown',e=>{if(!listening||document.querySelector('dialog[open]'))return;e.preventDefault();e.stopImmediatePropagation();if(e.repeat)return;if(!supportedKeys(backend).includes(e.code))return;listening=false;if(selected>=30){const n=selected-30;commit(c=>c.sticks[Math.floor(n/4)].directions[n%4]={type:'key',code:e.code});}else assign({type:'key',code:e.code});},{capture:true,signal:events.signal});
 if(!look)renderInspector();
 return {monitor(f){lastInput=f.raw||f;stop.monitor(f);const input=lastInput;for(const [i,h]of hits)h.classList.toggle('live',input.buttons?.[i]>.5);},destroy(){events.abort();stop();art.remove();}};
}
