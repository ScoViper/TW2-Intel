/* TW2 Intel village inventory v0.4 — passive, local, no game commands. */
(()=>{'use strict';
if(window.tw2VillageInventory)return;
const STORE='tw2Intel.inventory.v04', MAX=1000;
const sensitive=/token|cookie|session|auth|password|email|chat|secret|key|useragent|credential|bearer/i;
let records=new Map(), seen=new Map(), attached=new WeakSet(), panel, status='Waiting for worker', lastUpdate=null;
try{const saved=JSON.parse(localStorage.getItem(STORE)||'{}');for(const v of saved.villages||[])if(v.id)records.set(String(v.id),v)}catch(_){}
function scalar(x){return typeof x==='string'||typeof x==='number'||typeof x==='boolean'}
function safeShape(obj,depth=0){if(depth>3)return '[nested]';if(Array.isArray(obj))return {kind:'array',length:obj.length,example:obj.length?safeShape(obj[0],depth+1):null};if(obj&&typeof obj==='object'){const out={};for(const [k,v] of Object.entries(obj).slice(0,40)){if(sensitive.test(k))continue;out[k]=safeShape(v,depth+1)}return out}return typeof obj}
function extractVillage(obj,hint){if(!obj||typeof obj!=='object'||Array.isArray(obj))return;const v=obj['Village/village']||obj.village||obj;const id=v.id??v.village_id??hint;const name=v.name??v.village_name;if(id==null||!name||typeof name!=='string')return;const key=String(id);if(!/^\d+$/.test(key))return;const old=records.get(key)||{id:key};const next={...old,name:name.slice(0,100),updatedAt:new Date().toISOString()};for(const k of ['x','y','province','province_id','owner_id','player_id'])if(scalar(v[k]))next[k]=v[k];records.set(key,next)}
function scan(obj,depth=0,hint){if(depth>5||!obj||typeof obj!=='object')return;if(Array.isArray(obj)){for(const x of obj.slice(0,MAX))scan(x,depth+1);return}extractVillage(obj,hint);for(const [k,v] of Object.entries(obj).slice(0,MAX)){if(sensitive.test(k))continue;if(v&&typeof v==='object')scan(v,depth+1,/^\d+$/.test(k)?k:undefined)}}
let savePending=false;function save(){savePending=false;try{localStorage.setItem(STORE,JSON.stringify({version:'0.4',villages:[...records.values()].slice(0,MAX),lastUpdate}))}catch(_){}}
function observe(msg){if(!msg||typeof msg!=='object')return;const type=String(msg.type||'unknown');if(!/village|unit|troop|army|command|provision|recruit|queue|overview|resource/i.test(type))return;seen.set(type,(seen.get(type)||0)+1);if(/village/i.test(type))scan(msg.data);lastUpdate=new Date().toISOString();if(!savePending){savePending=true;setTimeout(save,1000)}render()}
function attach(){const w=window.tw2Intel?.worker;if(!w||typeof w.addEventListener!=='function'){status='Waiting for TW2 Intel worker';render();return}if(attached.has(w))return;w.addEventListener('message',e=>{try{observe(e.data)}catch(_){}});attached.add(w);status='Connected to TW2 Intel worker';render()}
function summary(){return {version:'0.4',status,villageCount:records.size,lastUpdate,messageTypes:Object.fromEntries(seen),villages:[...records.values()].slice(0,MAX)}}
function diagnostics(){return {version:'0.4',status,villageCount:records.size,lastUpdate,messageTypes:Object.fromEntries(seen),sampleVillages:[...records.values()].slice(0,5),note:'Troop/provision parsing not yet verified. No game actions sent.'}}
function render(){if(panel&&panel.style.display!=='none')panel.querySelector('pre').textContent=JSON.stringify(diagnostics(),null,2)}
function makeDraggable(el){
    let d=false,p=0,ox=0,oy=0;el.style.cursor='move';
    el.addEventListener('pointerdown',e=>{
        if(e.button!==0)return;const r=el.getBoundingClientRect();
        el.style.left=r.left+'px';el.style.top=r.top+'px';el.style.right='auto';
        d=true;p=e.pointerId;ox=e.clientX-r.left;oy=e.clientY-r.top;
        try{el.setPointerCapture(p);}catch(_){}e.preventDefault();
    },true);
    document.addEventListener('pointermove',e=>{
        if(!d||e.pointerId!==p)return;const r=el.getBoundingClientRect();
        let l=Math.max(0,e.clientX-ox),t=Math.max(0,e.clientY-oy);
        l=Math.min(l,window.innerWidth-r.width);t=Math.min(t,window.innerHeight-r.height);
        el.style.left=l+'px';el.style.top=t+'px';el.style.right='auto';e.preventDefault();
    },{capture:true,passive:false});
    document.addEventListener('pointerup',e=>{
        if(!d||e.pointerId!==p)return;d=false;p=0;
        try{el.releasePointerCapture(p);}catch(_){}e.preventDefault();
    },true);
}
function mount(){if(document.getElementById('tw2-inventory-button'))return;const btn=document.createElement('button');btn.id='tw2-inventory-button';btn.textContent='Village Inventory';btn.style.cssText='position:fixed;bottom:270px;right:12px;z-index:2147483646;background:#31513b;color:white;padding:8px;border-radius:8px';makeDraggable(btn);panel=document.createElement('section');panel.style.cssText='display:none;position:fixed;inset:8%;overflow:auto;z-index:2147483647;background:#101923;color:white;padding:15px;border:2px solid #7ac';const h=document.createElement('strong');h.textContent='Village Inventory v0.4 — passive snapshot';const p=document.createElement('p');p.textContent='Collects observed village names and IDs. Troops and provisions require verified schemas. This module does not send commands.';const close=document.createElement('button');close.textContent='Close';close.onclick=()=>panel.style.display='none';const copy=document.createElement('button');copy.textContent='Copy diagnostics';copy.onclick=()=>{const s=JSON.stringify(diagnostics(),null,2);if(navigator.clipboard?.writeText)navigator.clipboard.writeText(s).catch(()=>prompt('Copy',s));else prompt('Copy',s)};const pre=document.createElement('pre');pre.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere';panel.append(h,p,close,document.createTextNode(' '),copy,pre);btn.onclick=()=>{attach();panel.style.display='block';render()};document.body.append(btn,panel)}
window.tw2VillageInventory={summary,diagnostics,version:'0.4'};if(document.body)mount();else document.addEventListener('DOMContentLoaded',mount,{once:true});attach();setInterval(attach,1000);
})();
