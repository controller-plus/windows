import {FINISHES,FREE_FINISHES,finishName,proSetting,legacySettingAllowed} from './look-model.mjs';
import {previewSound} from './look-preview.mjs';
const el=(tag,props={},...children)=>{const n=Object.assign(document.createElement(tag),props);n.append(...children.filter(v=>v!=null));return n;};
const button=(text,fn,cls='chip-btn')=>el('button',{type:'button',className:cls,textContent:text,onclick:fn});
export function createLookStudio({phone,side,inspector,preview,set,offer}){
 let timer,dead=false;const supported=id=>!phone.settingsKeys||phone.settingsKeys.includes(id),value=id=>phone.settings?.find(s=>s.id===id)?.value;
 const note=el('div',{className:'look-message',role:'status'}),fields=el('div',{className:'look-fields'});
 inspector.append(el('div',{className:'inspect-title'},el('div',{},el('h3',{textContent:'Make it yours'}),el('p',{textContent:'Choose a finish. Try its effects and sounds.'}))),fields,note);
 const options={finish:'finish',layout:'layout',triggers:'triggers','pixel-fx':'pixelFX',effects:'effects','controller-color':'colour','lcd-color':'lcdColour'};
 function apply(id,next,title){clearTimeout(timer);const pro=inspector.closest('.hero').querySelector('.pro-offer');if(pro)pro.hidden=true;preview({[options[id]||id]:id==='effects'?next!=='off':next});
  const row=phone.settings?.find(s=>s.id===id),can=row&&(row.type==='color'||row.options?.some(([v])=>v===next))&&supported(id)&&phone.connected&&phone.approved!==false;
  const locked=proSetting(id,next)&&phone.pro!==true&&!legacySettingAllowed(phone,id,next);
  if(locked||!can){if(locked)offer('Preview · Get Pro in the phone app to use '+title+'.');note.replaceChildren(el('span',{textContent:locked?'Preview · Get Pro in the phone app to use '+title+'.':!phone.connected?'Reconnect this phone to change its look.':'Update the phone app to use '+title+'.'}));if(locked)note.replaceChildren();timer=setTimeout(()=>{if(!dead){preview({});note.textContent='';for(const tile of gallery.children){const on=tile.dataset.finish===value('finish');tile.classList.toggle('on',on);tile.setAttribute('aria-checked',String(on));}for(const input of fields.querySelectorAll('[data-setting-id]'))input.value=value(input.dataset.settingId);if(locked)offer('Preview ended · Get Pro in the phone app to use '+title+'.');}},4000);return;}
  note.textContent='';set(id,next);
 }
 const gallery=el('div',{className:'finish-gallery',role:'radiogroup',ariaLabel:'Controller finish'});
 const known=phone.settings?.find(s=>s.id==='finish')?.options?.map(([id])=>id)||[],finishes=[...new Set([...FINISHES,...known])].sort((a,b)=>Number(FREE_FINISHES.has(b))-Number(FREE_FINISHES.has(a)));
 side.append(el('h4',{textContent:'FINISHES'}),el('p',{className:'side-hint',textContent:'Changes show on this phone at once.'}),gallery);
 for(const id of finishes){const name=finishName(id),b=button('',()=>{for(const t of gallery.children){t.classList.toggle('on',t===b);t.setAttribute('aria-checked',String(t===b));}apply('finish',id,name);},'finish-tile'+(value('finish')===id?' on':''));b.dataset.finish=id;b.setAttribute('role','radio');b.setAttribute('aria-checked',String(value('finish')===id));b.append(el('img',{src:'/web/look/finish/'+(id==='classic_dual'?'classic':id)+'.webp',alt:'',loading:'lazy'}),el('span',{textContent:name}));if(!FREE_FINISHES.has(id))b.append(el('span',{className:'pro-tag',textContent:'PRO'}));gallery.append(b);}
 const ids=['layout','triggers','effects','pixel-fx','button-sound','sound-pack','labels','button-haptics','game-rumble','game-sounds','controller-color','lcd-color','controller-colour','lcd-colour'];
 for(const id of ids){const row=phone.settings?.find(s=>s.id===id);if(!row||!supported(id))continue;
  const title=id==='button-haptics'?'Button vibration':row.title,label=el('label',{className:'inspector-field'},el('span',{textContent:title}));
  const input=row.type==='color'?el('input',{type:'color',value:row.value}):el('select',{},...row.options.map(([v,n])=>new Option(n+(proSetting(id,v)?' · Pro':''),v)));input.setAttribute('aria-label',title);input.dataset.settingId=id;input.value=row.value;input.onchange=()=>{if(id==='button-sound'||id==='sound-pack')previewSound(input.value).catch(()=>{});apply(id,input.value,title);};label.append(input);fields.append(label);
 }
 if(!fields.children.length)fields.append(el('p',{textContent:'Open the phone app to change effects, sounds and LCD colours.'}));
 return ()=>{dead=true;clearTimeout(timer);};
}
