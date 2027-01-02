'use client';
import {waCache} from './waCache';
import {useEffect,useRef,useState} from 'react';
import {playLead,playNote,playToggle,playDownload,playSync,playLogin,playLogout} from './sound';
import {toast} from './toast';
export const API_BASE=process.env.NEXT_PUBLIC_API_BASE||'/api';
const API=API_BASE.replace(/\/+$/,''),ON=true;
export const USE_API=true;
export const STAGES=['New','Not Connected','Contacted','Interested','Proposal','Won','Lost'];
export const PRIORITIES=['Cold','Warm','Hot','Very Hot'];
export const OWNERS=[]; // server ke active agents se load hota hai
export const LINES=[]; // server ke wa_numbers se load hota hai
export const isOpen=l=>l.stage!=='Won'&&l.stage!=='Lost';
export const inr=n=>'₹'+(+n||0).toLocaleString('en-IN');
export const day=(n=0)=>new Date(Date.now()+19800000+n*864e5).toISOString().slice(0,10); // India (IST) date
export const followDay=v=>String(v||'').trim().slice(0,10);
export const followTime=v=>{const s=String(v||'').trim().replace(' ','T');return s.includes('T')?s.split('T')[1].slice(0,5):''};
export const joinFollow=(d,tm)=>d?(tm?`${d}T${tm}`:d):'';
export const fmtFollow=v=>{const d=followDay(v),tm=followTime(v);if(!d)return'';if(!tm)return d;const[hh,mm]=tm.split(':').map(Number);const ap=hh>=12?'PM':'AM',h12=(hh%12)||12;return`${d} · ${h12}:${String(mm).padStart(2,'0')} ${ap}`};
export const uid=p=>p+Math.random().toString(36).slice(2,8);
export const last10=s=>String(s||'').replace(/\D/g,'').slice(-10);
export const toDialogue=t=>{const s=String(t||'').trim();if(!s)return[];const lines=s.split(/\n+/).map(x=>x.trim()).filter(Boolean),parts=lines.length>1?lines:(s.match(/[^.!?।]+[.!?।]?/g)||[s]).map(x=>x.trim()).filter(Boolean);return parts.map((p,i)=>{const m=p.match(/^(person\s*\d+|speaker\s*\d+|agent|customer)\s*:\s*(.*)$/i);return m?{who:m[1],text:m[2]}:{who:`Person ${(i%2)+1}`,text:p}})};
const KA='scl_crm_api_v1',KC='scl_active_call',now=()=>Date.now(),iso=()=>new Date().toISOString();
export function csv(name,rows){const q=v=>{v=String(v??'');if(/^[=+\-@]/.test(v))v="'"+v;return '"'+v.replace(/"/g,'""')+'"'};const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+rows.map(r=>r.map(q).join(',')).join('\n')],{type:'text/csv'}));a.download=name;a.click();URL.revokeObjectURL(a.href);playDownload()}
const EMPTY={leads:[],acts:[],inv:[],payments:[],ads:[],url:'',auto:false,last:''};
const put=(a,x)=>!x?a:a.some(y=>y.id===x.id)?a.map(y=>y.id===x.id?x:y):[x,...a];
const absorb=(s,k,r)=>k==='addLead'||k==='moveStage'||k==='updateLead'?{...s,leads:put(s.leads,r.lead),acts:put(s.acts,r.act)}:k==='logAct'?{...s,acts:put(s.acts,r.act),leads:put(s.leads,r.lead)}:k==='toInvoice'?{...s,inv:put(put(s.inv,r.estimate),r.invoice),payments:(s.payments||[]).map(p=>p.documentId===r.estimate?.id?{...p,documentId:r.invoice?.id}:p)}:k==='editDocAmount'?{...s,inv:put(put(put(s.inv,r.estimate),r.invoice),r.doc),leads:r.lead?put(s.leads,r.lead):s.leads,acts:r.act?put(s.acts,r.act):s.acts}:k==='addPayment'?{...s,payments:put(s.payments||[],r.payment),inv:put(put(s.inv,r.estimate),r.doc),acts:put(s.acts,r.act),leads:r.lead?put(s.leads,r.lead):s.leads}:{...s,inv:put(s.inv,r.doc),leads:r.lead?put(s.leads,r.lead):s.leads,payments:r.payment?put(s.payments||[],r.payment):(s.payments||[]),acts:r.act?put(s.acts,r.act):s.acts};
const fromServer=d=>{const ow=d.owners?.length?d.owners:d.me?.name?[d.me.name]:[];if(ow.length)OWNERS.splice(0,OWNERS.length,...ow);if(Array.isArray(d.lines))LINES.splice(0,LINES.length,...d.lines);return{leads:d.leads,acts:d.acts,inv:d.inv,payments:d.payments||[],me:d.me,impersonatingBy:d.impersonatingBy||null,perf:d.perf,ads:d.ads||[],numbers:d.numbers||[],url:d.settings?.configured?'connected':'',auto:!!d.settings?.auto,last:d.settings?.last?new Date(d.settings.last).toLocaleTimeString():''}};
// Server call: net=true matlab offline/server down (queue me rakho), auth=true matlab login chahiye, baaki = rules/validation error (saaf message)
const INFLIGHT=new Map();
async function call(path,{method='GET',body}={},retried=false){
 if(method==='GET'&&!body&&!retried&&INFLIGHT.has(path))return INFLIGHT.get(path);
 const exec=(async()=>{
  let r;try{r=await fetch(API+path,{method,credentials:'include',cache:'no-store',headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined})}catch{
   if(method==='GET'&&!retried){await new Promise(x=>setTimeout(x,600));return call(path,{method,body},true)}
   throw{net:true,msg:'Unable to connect to the server'}
  }
  let j=null;try{j=await r.json()}catch{}
  if(r.ok)return j||{};
  const msg=j?.error||j?.reason||'Server error ('+r.status+')';
  if(r.status===401)throw{auth:true,msg,status:401};
  if(r.status===502||r.status===503||r.status===504){
   if(method==='GET'&&!retried){await new Promise(x=>setTimeout(x,600));return call(path,{method,body},true)}
   throw{net:true,msg,status:r.status};
  }
  throw{msg,status:r.status};
 })();
 if(method==='GET'&&!body&&!retried){INFLIGHT.set(path,exec);try{return await exec}finally{INFLIGHT.delete(path)}}
 return exec}
export function useCRM(){
 const [st,setSt]=useState(null),[err,setErr]=useState(''),[busy,setBusy]=useState(false),[offline,setOffline]=useState(false),[needLogin,setNeedLogin]=useState(false),[pending,setPending]=useState(0),[activeCall,setActiveCall]=useState(null),ref=useRef(null);ref.current=st;
 const saveCall=v=>{setActiveCall(v);try{if(v)localStorage.setItem(KC,JSON.stringify(v));else localStorage.removeItem(KC)}catch{}};
 const startCall=l=>saveCall({leadId:l.id,name:l.name,phone:l.phone,lead:l,startedAt:now(),status:'calling',duration:0});
 const endCall=()=>setActiveCall(c=>{if(!c||c.status==='ended')return c;const n={...c,status:'ended',duration:Math.max(0,Math.floor((now()-c.startedAt)/1000))};try{localStorage.setItem(KC,JSON.stringify(n))}catch{}return n});
 const clearCall=()=>saveCall(null);
 const qr=useRef([]),fl=useRef(false),flPromise=useRef(null),offR=useRef(false),failN=useRef(0),loadGen=useRef(0),qset=f=>{qr.current=f(qr.current);setPending(qr.current.length)};
 const load=async()=>{const g=loadGen.current;try{const d=await call('/state');if(g!==loadGen.current||qr.current.length)return false;failN.current=0;setSt(fromServer(d));setOffline(false);setNeedLogin(false);return true}catch(e){if(e.auth)setNeedLogin(true);else{failN.current++;if(failN.current>=2||(typeof navigator!=='undefined'&&!navigator.onLine)){setOffline(true);offR.current=true}}return false}};
 const OK_MSG={addLead:'Lead created successfully',updateLead:'Lead updated successfully',moveStage:'Lead stage updated',logAct:'Activity note saved',setDoc:'Document status updated',toInvoice:'Invoice created',editDocAmount:'Estimate updated',addPayment:'Payment recorded'};
 const flush=()=>{
  if(!ON)return Promise.resolve();
  if(flPromise.current)return flPromise.current;
  if(!qr.current.length)return Promise.resolve();
  flPromise.current=(async()=>{
   fl.current=true;let rej=false;
   try{while(qr.current.length){const op=qr.current[0];
    try{const r=await call(op.path,{method:op.method,body:op.body});setSt(s=>s&&absorb(s,op.kind,r));qset(q=>q.slice(1));setOffline(false);if(OK_MSG[op.kind]&&!op.silent)toast.success(OK_MSG[op.kind])}
    catch(e){if(e.auth){setNeedLogin(true);offR.current=true;break}if(e.net){setOffline(true);offR.current=true;break}qset(q=>q.slice(1));rej=true;setErr(e.msg);toast.error(e.msg||'Action failed')}}}
   finally{fl.current=false;flPromise.current=null}
   if(!qr.current.length&&(rej||offR.current)){offR.current=false;await load()}
  })();
  return flPromise.current;
 };
 useEffect(()=>{
  try{const r=localStorage.getItem(KC);if(r)setActiveCall(JSON.parse(r))}catch{}
  let c=null;try{const raw=localStorage.getItem(KA);if(raw){c=JSON.parse(raw);if(!(c&&c.me&&Array.isArray(c.leads)&&Array.isArray(c.acts)&&Array.isArray(c.inv)))throw 0}}catch{c=null;setErr('Saved cache was corrupted; fetching fresh data from the server.')}
  (async()=>{
   const cached=()=>{OWNERS.splice(0,OWNERS.length,...(c.owners||OWNERS));qset(()=>Array.isArray(c.queue)?c.queue:[]);setSt(c)};
   if(c&&!c.queue?.length)cached();
   try{const d=await call('/state');
    if(c&&c.me.id===d.me.id&&c.queue?.length){cached();setSt(s=>({...fromServer(d),leads:s.leads,acts:s.acts,inv:s.inv,ads:s.ads||[]}));offR.current=true;setTimeout(flush,0)}else setSt(fromServer(d))}
   catch(e){if(e.auth){if(c)cached();else setSt(EMPTY);setNeedLogin(true)}
    else if(c){cached();setOffline(true);offR.current=true}
    else{setSt(EMPTY);setNeedLogin(true);setErr('Unable to connect to the server. Please check your internet connection.')}}})()},[]);
 useEffect(()=>{if(!st)return;const t=setTimeout(()=>{try{if(!ON)localStorage.setItem(KA,JSON.stringify(st));else if(st.me&&!needLogin)localStorage.setItem(KA,JSON.stringify({me:st.me,impersonatingBy:st.impersonatingBy||null,owners:[...OWNERS],leads:st.leads,acts:st.acts,inv:st.inv,ads:st.ads,perf:st.perf,url:st.url,auto:st.auto,last:st.last,queue:qr.current}))}catch{}},350);return()=>clearTimeout(t)},[st,pending,needLogin]);
 useEffect(()=>{if(!ON)return;const ms=offline?15000:st?.auto?5000:30000;const t=setInterval(()=>{if(qr.current.length)flush();else if(ref.current?.me)load()},ms),on=()=>flush(),onStore=e=>{if(e.key===KA&&!e.newValue){setSt(EMPTY);setNeedLogin(true)}};window.addEventListener('online',on);window.addEventListener('storage',onStore);return()=>{clearInterval(t);window.removeEventListener('online',on);window.removeEventListener('storage',onStore)}},[offline,needLogin,st?.auto]);
 const by=(s,leadId)=>ON?(s.me?.name||''):(s.leads.find(l=>l.id===leadId)?.owner||'');
 const mk=(s,leadId,type,text,rec,id)=>({id:id||uid('a'),leadId,type,text,rec:rec||'',by:by(s,leadId),at:iso(),u:now()});
 const fail=m=>{setErr(m);toast.error(m);return false};
 const push=(op,fn)=>{setSt(fn);if(ON){qset(q=>[...q,{qid:uid('q'),...op}]);setTimeout(flush,0)}return true};
 const sync=async()=>{const s=ref.current;if(!ON||s?.me?.role!=='admin'||!s.url)return;setBusy(true);
  try{const r=await call('/sync',{method:'POST',body:{}});await load();playSync();const msg=r.skippedCount?`Sync complete. ${r.skippedCount} sheet row(s) were skipped due to validation rules: ${r.skipped.slice(0,3).join('; ')}`:'';setErr(msg);toast.success(r.skippedCount?`Sheet synced (${r.skippedCount} skipped)`:'Google Sheet synced')}
  catch(e){const m=e.msg||'Google Sheet sync failed. Your data is safe and will retry later.';setErr(m);toast.error(m)}
  setBusy(false)};
 const A={
  addLead:l=>{const s=ref.current,p=last10(l.phone);
   if(!String(l.name||'').trim())return fail('Enter a name');if(p.length!==10)return fail('Enter a 10-digit phone number');
   const d=s.leads.find(x=>last10(x.phone)===p);if(d)return fail(`This number already exists: ${d.name} (${d.owner})`);
   const {_silent,...leadFields}=l;
   const id=uid('l'),owner=ON&&s.me?.role==='sales'?s.me.name:leadFields.owner,email=String(leadFields.email||'').trim(),lead={...leadFields,id,owner,email,phone:p,stage:'New',follow:leadFields.follow||'',followPriority:leadFields.followPriority||'',source:leadFields.source||'Manual',createdAt:iso(),u:now()},a=mk({...s,leads:[lead]},id,'note','Lead added');
   playLead();
   const ok=push({kind:'addLead',silent:!!_silent,path:'/leads',method:'POST',body:{id,name:lead.name,phone:p,email,line:+leadFields.line||0,owner,value:+leadFields.value||0,follow:lead.follow,followPriority:lead.followPriority,source:leadFields.source||'Manual'}},s=>({...s,leads:[lead,...s.leads],acts:[a,...s.acts]}));
   return ok?lead:null},
  updateLead:(id,patch)=>{const s=ref.current,o=s.leads.find(l=>l.id===id);if(!o)return fail('Lead not found');
   const body={};
   if('name' in patch){if(!String(patch.name||'').trim())return fail('Enter a name');body.name=String(patch.name).trim()}
   if('phone' in patch){const p=last10(patch.phone);if(p.length!==10)return fail('Enter a 10-digit phone number');const d=s.leads.find(x=>x.id!==id&&last10(x.phone)===p);if(d)return fail(`This number already exists: ${d.name} (${d.owner})`);body.phone=p}
   if('email' in patch)body.email=String(patch.email||'').trim();
   if('value' in patch)body.value=+patch.value||0;
   if('owner' in patch&&(!ON||s.me?.role==='admin'))body.owner=patch.owner;
   if('follow' in patch&&patch.follow)body.follow=patch.follow;
   if('followPriority' in patch)body.followPriority=patch.followPriority||'';
   if('optedOut' in patch)body.optedOut=!!patch.optedOut;
   if('aiWaPaused' in patch)body.aiWaPaused=!!patch.aiWaPaused;
   if(!Object.keys(body).length)return true;
   const a=mk(s,id,'note',`Lead updated: ${Object.keys(body).join(', ')}`);
   return push({kind:'updateLead',path:`/leads/${id}`,method:'PATCH',body},s=>({...s,leads:s.leads.map(l=>l.id===id?{...l,...body,u:now()}:l),acts:[a,...s.acts]}))},
  deleteLead:async id=>{const s=ref.current,o=s.leads.find(l=>l.id===id);if(!o)return fail('Lead not found');
   loadGen.current++;
   try{await call(`/leads/${id}`,{method:'DELETE'});loadGen.current++;setSt(st=>st?{...st,leads:st.leads.filter(l=>l.id!==id),acts:st.acts.filter(a=>a.leadId!==id),inv:st.inv.filter(d=>d.leadId!==id)}:st);return true}
   catch(e){return fail(e.msg||'Failed to delete lead')}},
  moveStage:(id,to,note,follow,followPriority)=>{const s=ref.current,o=s.leads.find(l=>l.id===id);if(!o)return fail('Lead not found');
   const open=to!=='Won'&&to!=='Lost',n=String(note||'').trim();
   if(!n)return fail('Note is required');if(open&&!follow)return fail('Next follow-up date is required');
   const a=mk(s,id,'stage',`${o.stage} → ${to}: ${n}`),f=open?follow:'';
   const pr=followPriority!==undefined&&followPriority!==''?followPriority:undefined;
   return push({kind:'moveStage',path:`/leads/${id}/stage`,method:'POST',body:{to,note:n,follow:f,...(pr!==undefined?{followPriority:pr}:{}),actId:a.id}},s=>({...s,leads:s.leads.map(l=>l.id===id?{...l,stage:to,follow:f,...(pr!==undefined?{followPriority:pr}:{}),u:now()}:l),acts:[a,...s.acts]}))},
  logAct:(id,type,text,rec,follow,followPriority)=>{const s=ref.current,L=s.leads.find(l=>l.id===id);if(!L)return fail('Lead not found');
   const n=String(text||'').trim(),r=type==='call'?String(rec||'').trim():'',open=isOpen(L);
   if(!n)return fail('Note is required');if(r&&!/^https?:\/\//i.test(r))return fail('Recording link must start with http:// or https://');if(open&&!follow)return fail('Next follow-up date is required');
   const a=mk(s,id,type,n,r);
   const pr=open&&followPriority!==undefined&&followPriority!==''?followPriority:undefined;
   playNote();
   return push({kind:'logAct',path:'/activities',method:'POST',body:{id:a.id,leadId:id,type,text:n,rec:r,follow:open?follow:'',...(pr!==undefined?{followPriority:pr}:{})}},s=>({...s,leads:open?s.leads.map(l=>l.id===id?{...l,follow,...(pr!==undefined?{followPriority:pr}:{}),u:now()}:l):s.leads,acts:[a,...s.acts]}))},
  addDoc:d=>{const s=ref.current,L=s.leads.find(l=>l.id===d.leadId);if(!L)return null;
   if(!(+d.amount>0)){fail('Enter a valid amount');return null}if(d.type==='Invoice'&&L.stage!=='Won'){fail('An invoice can only be created when the lead is Won');return null}
   const doc={id:uid('d'),status:'Draft',at:iso(),paidAt:'',...d,amount:+d.amount,u:now()};
   push({kind:'addDoc',path:'/documents',method:'POST',body:{id:doc.id,leadId:doc.leadId,type:doc.type,amount:doc.amount,status:doc.status}},s=>({...s,inv:[doc,...s.inv],leads:s.leads.map(l=>l.id===doc.leadId&&!(Number(l.value)>0)?{...l,value:doc.amount,u:now()}:l)}));
   return doc},
  editDocAmount:(id,newAmt)=>{const s=ref.current,d=s.inv.find(x=>x.id===id),amt=Math.round(+newAmt||0);
   if(!d)return null;
   if(!(amt>0)){fail('Enter a valid amount');return null}
   const paid=(s.payments||[]).filter(p=>p.leadId===d.leadId).reduce((a,p)=>a+(+p.amount||0),0);
   if(amt<paid){fail(`Amount cannot be less than already paid (₹${paid.toLocaleString('en-IN')})`);return null}
   const due=amt-paid,isPaid=due===0;
   const est=s.inv.find(x=>x.leadId===d.leadId&&x.type==='Estimate'),inv=s.inv.find(x=>x.leadId===d.leadId&&x.type==='Invoice');
   const a=mk(s,d.leadId,'note',`Estimate updated to ₹${amt.toLocaleString('en-IN')}${paid>0?` (Paid: ₹${paid.toLocaleString('en-IN')}, Due: ₹${due.toLocaleString('en-IN')})`:''}`);
   push({kind:'editDocAmount',path:`/documents/${id}`,method:'PATCH',body:{amount:amt}},st=>({...st,inv:st.inv.map(x=>x.leadId!==d.leadId?x:x.type==='Estimate'?{...x,amount:amt,status:x.status==='Converted'?'Converted':'Sent',u:now()}:x.type==='Invoice'?{...x,amount:amt,status:isPaid?'Paid':'Sent',paidAt:isPaid?(x.paidAt||iso()):'',u:now()}:x),leads:st.leads.map(l=>l.id===d.leadId?{...l,value:amt,u:now()}:l),acts:[a,...st.acts]}));
   const target=inv||est||d;
   return {...target,amount:amt,status:inv?(isPaid?'Paid':'Sent'):(target.status==='Converted'?'Converted':'Sent')}},
  setDoc:(id,p)=>{if(p.status==='Converted')return fail('Use "Create Invoice" to convert an estimate to an invoice');
   if(p.status==='Paid'){const cur=ref.current?.inv?.find(d=>d.id===id);const L=cur?ref.current?.leads?.find(l=>l.id===cur.leadId):null;if(cur&&typeof window!=='undefined')window.dispatchEvent(new CustomEvent('crm:notify',{detail:{leadId:cur.leadId,text:`Payment ₹${Number(cur.amount||0).toLocaleString('en-IN')} received for ${L?.name||'Lead'} (Invoice Paid)`}}))}
   return push({kind:'setDoc',path:`/documents/${id}`,method:'PATCH',body:{status:p.status}},s=>{const cur=s.inv.find(d=>d.id===id);const paid=cur?(s.payments||[]).filter(x=>x.documentId===id).reduce((a,x)=>a+(+x.amount||0),0):0;const rem=cur?Math.max(0,(+cur.amount||0)-paid):0;const np=p.status==='Paid'&&cur&&rem>0?{id:uid('p'),leadId:cur.leadId,documentId:id,amount:rem,method:'Other',note:'Marked as Paid',byName:s.me?.name||'Team',at:iso(),u:now()}:null;const na=p.status==='Paid'&&cur?mk(s,cur.leadId,'note',`Payment ₹${(rem>0?rem:cur.amount).toLocaleString('en-IN')} received (Marked as Paid) — Invoice Paid`):null;return{...s,inv:s.inv.map(d=>d.id===id?{...d,...p,u:now()}:d),leads:p.status==='Paid'&&cur?s.leads.map(l=>l.id===cur.leadId?{...l,stage:'Won',follow:'',u:now()}:l):s.leads,payments:np?[np,...(s.payments||[])]:(s.payments||[]),acts:na?[na,...s.acts]:s.acts}})},
  toInvoice:id=>{const s=ref.current,e=s.inv.find(d=>d.id===id);if(!e||e.type!=='Estimate')return null;
   if(e.status!=='Sent'){fail('Mark the estimate as Sent first');return null}
   const paid=(s.payments||[]).filter(p=>p.documentId===id).reduce((a,p)=>a+(+p.amount||0),0);
   const isPaid=paid>=e.amount,inv={id:uid('d'),leadId:e.leadId,type:'Invoice',amount:e.amount,status:isPaid?'Paid':'Sent',at:iso(),paidAt:isPaid?iso():'',u:now()};
   push({kind:'toInvoice',path:`/documents/${id}/invoice`,method:'POST',body:{invoiceId:inv.id}},s=>({...s,inv:[inv,...s.inv.map(d=>d.id===id?{...d,status:'Converted',u:now()}:d)],payments:(s.payments||[]).map(p=>p.documentId===id?{...p,documentId:inv.id}:p)}));
   return inv},
  addPayment:({documentId,amount,method='UPI',note=''})=>{const s=ref.current,d=s.inv.find(x=>x.id===documentId),amt=Math.round(+amount||0);
   if(!d||d.status==='Converted')return fail('Document not found or already converted');
   if(d.status==='Draft')return fail(`Mark the ${d.type.toLowerCase()} as Sent first`);
   if(!(amt>0))return fail('Enter a valid payment amount');
   const paid=(s.payments||[]).filter(p=>p.documentId===documentId).reduce((a,p)=>a+(+p.amount||0),0),left=d.amount-paid;
   if(amt>left)return fail(`Payment exceeds remaining balance (₹${left})`);
   const pay={id:uid('p'),leadId:d.leadId,documentId,amount:amt,method,note,byName:s.me?.name||'Team',at:iso(),u:now()};
   const full=amt===left;
   const a=mk(s,d.leadId,'note',`Payment ₹${amt.toLocaleString('en-IN')} via ${method}${note?` (${note})`:''} — ${full?(d.type==='Estimate'?'Invoice Generated & Paid':'Invoice Paid'):`₹${left-amt} remaining`}`);
   playNote();
   if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('crm:notify',{detail:{leadId:d.leadId,text:`Payment ₹${amt.toLocaleString('en-IN')} received (${note||method})`}}));
   return push({kind:'addPayment',path:'/payments',method:'POST',body:{id:pay.id,documentId,amount:amt,method,note}},s=>({...s,payments:[pay,...(s.payments||[])],inv:full?s.inv.map(x=>x.id===documentId?{...x,status:d.type==='Estimate'?'Converted':'Paid',paidAt:d.type==='Invoice'?iso():x.paidAt,u:now()}:x):s.inv,leads:full?s.leads.map(l=>l.id===d.leadId?{...l,stage:'Won',follow:'',u:now()}:l):s.leads,acts:[a,...s.acts]}))},
  setCfg:async p=>{if(!ON||!('auto' in p))return;try{const r=await call('/settings',{method:'PUT',body:{auto:p.auto}});setSt(s=>({...s,auto:!!r.auto}));playToggle(!!r.auto);setErr('')}catch(e){setErr(e.msg||'Failed to save setting')}},
  reset:()=>{setErr('');load()},
  login:async(email,password,totpCode='')=>{const r=await call('/auth/login',{method:'POST',body:totpCode?{email,totpCode}:{email,password}});
   playLogin();
   if(qr.current.length&&ref.current?.me?.id===r.user.id){setNeedLogin(false);setOffline(false);setErr('');offR.current=true;flush();return}
   qset(()=>[]);const d=await call('/state');setSt(fromServer(d));setNeedLogin(false);setOffline(false);setErr('')},
  logout:async()=>{playLogout();waCache.clear();let r=null;try{r=await call('/auth/logout',{method:'POST',body:{}})}catch{}qset(()=>[]);try{localStorage.removeItem(KA);['waweb_ses','waweb_chats','waweb_colors','waweb_groups'].forEach(k=>sessionStorage.removeItem(k))}catch{}if(r?.restoredAdmin){setSt(null);setOffline(false);setNeedLogin(false);if(typeof window!=='undefined')window.location.assign('/dashboard');return}setSt(EMPTY);setOffline(false);setNeedLogin(true)},
  retry:()=>{flush();if(!qr.current.length)load()},refresh:load,flush,
  api:async(p,o)=>{try{return await call(p,o)}catch(e){if(e?.auth&&/Authentication required/i.test(e.msg||'')){try{localStorage.removeItem(KA)}catch{}setNeedLogin(true)}throw e}},
  sync,setErr};
 const me=st?.me;
 return {...(st||{}),loading:!st,err,busy,offline,pending,needLogin,me,impersonatingBy:st?.impersonatingBy||null,isAdmin:!ON||me?.role==='admin',perf:ON&&me?.role==='sales'?st?.perf:undefined,activeCall,startCall,endCall,clearCall,...A};
}
