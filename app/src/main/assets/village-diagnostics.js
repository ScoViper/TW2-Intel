/* TW2 Intel Village Diagnostics v0.3: passive worker message metadata only */
(()=>{'use strict';
if(window.tw2VillageDiagnostics?.version==='0.3')return;
const counts=new Map(),recent=[],attached=new WeakSet();let panel,status='Waiting for TW2 Intel worker';
const sensitive=/token|cookie|session|auth|password|email|chat|secret|key|useragent|credential/i;
function report(){return {version:'0.3',status,messageTypes:Object.fromEntries(counts),recent:recent.slice(-20)}}
function render(){if(panel)panel.querySelector('pre').textContent=JSON.stringify(report(),null,2)}
function observe(m){if(!m||typeof m!=='object')return;const type=String(m.type||'unknown');if(!/village|unit|troop|army|command|provision|recruit|queue|overview/i.test(type))return;counts.set(type,(counts.get(type)||0)+1);const data=m.data&&typeof m.data==='object'?m.data:{};recent.push({type,keys:Object.keys(data).filter(k=>!sensitive.test(k)).slice(0,35)});if(recent.length>40)recent.shift();render()}
function attach(){const worker=window.tw2Intel?.worker;if(!worker||typeof worker.addEventListener!=='function'){status='Waiting for TW2 Intel worker';render();return}if(attached.has(worker))return;worker.addEventListener('message',e=>{try{observe(e.data)}catch(_){}});attached.add(worker);status='Connected to TW2 Intel game worker';render()}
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
function mount(){if(document.getElementById('tw2-vdiag-button'))return;const btn=document.createElement('button');btn.id='tw2-vdiag-button';btn.textContent='Village Diagnostics';btn.style.cssText='position:fixed;bottom:300px;right:12px;z-index:2147483646;background:#25435a;color:white;padding:9px;border-radius:8px';makeDraggable(btn);panel=document.createElement('section');panel.style.cssText='display:none;position:fixed;inset:8%;overflow:auto;z-index:2147483647;background:#101923;color:white;padding:15px;border:2px solid #7ac';const heading=document.createElement('strong');heading.textContent='Village Diagnostics v0.3 — game worker';const note=document.createElement('p');note.textContent='Captures message types and field names only; sends no game commands.';const close=document.createElement('button');close.textContent='Close';close.onclick=()=>panel.style.display='none';const copy=document.createElement('button');copy.textContent='Copy diagnostics';copy.onclick=()=>{const s=JSON.stringify(report(),null,2);if(navigator.clipboard?.writeText)navigator.clipboard.writeText(s).catch(()=>prompt('Copy diagnostics',s));else prompt('Copy diagnostics',s)};const pre=document.createElement('pre');pre.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere';panel.append(heading,note,close,document.createTextNode(' '),copy,pre);btn.onclick=()=>{panel.style.display='block';attach();render()};document.body.append(btn,panel);render()}
window.tw2VillageDiagnostics={version:'0.3',summary:report};if(document.body)mount();else document.addEventListener('DOMContentLoaded',mount,{once:true});attach();setInterval(attach,1000);
})();
