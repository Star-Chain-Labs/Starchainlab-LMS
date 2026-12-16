'use client';
import {useState} from 'react';
import {Modal,Field} from './ui';
import {isOpen,day,USE_API} from '../lib/store';
import {playAdd,playNote} from '../lib/sound';
import {toast} from '../lib/toast';
import {waDocUrl} from '../lib/pdf';
export function StageModal({lead,to,onSave,onClose}){
 const open=to!=='Won'&&to!=='Lost',[note,setNote]=useState(''),[f,setF]=useState(''),[e,setE]=useState('');
 const go=()=>{if(!note.trim())return setE('Note is required');if(open&&!f)return setE('Next follow-up date is required');onSave(note.trim(),f)};
 return <Modal title={`${lead.name}: ${lead.stage} → ${to}`} onClose={onClose}>
  <Field l="Discussion summary *"><textarea className="form-control" rows={4} value={note} onChange={x=>setNote(x.target.value)} autoFocus/></Field>
  {open&&<Field l="Next follow-up *"><input className="form-control" type="date" min={day()} value={f} onChange={x=>setF(x.target.value)}/></Field>}
  {e&&<p className="text-danger fw-medium">{e}</p>}<button className="btn btn-primary" onClick={go}>Save Stage</button></Modal>}
export function ActModal({leads,lead,type='call',onSave,onClose}){
 const [lid,setLid]=useState(lead?.id||''),[t,setT]=useState(type),[txt,setTxt]=useState(''),[rec,setRec]=useState(''),[f,setF]=useState(''),[e,setE]=useState('');
 const L=leads.find(x=>x.id===lid),open=L&&isOpen(L);
 const go=()=>{if(!L)return setE('Select a lead');if(!txt.trim())return setE('Note is required');if(rec&&!/^https?:\/\//i.test(rec.trim()))return setE('Recording link must start with http:// or https://');if(open&&!f)return setE('Next follow-up date is required');onSave(lid,t,txt.trim(),t==='call'?rec.trim():'',open?f:'')};
 return <Modal title="Add Note" onClose={onClose}>
  {!lead&&<Field l="Lead *"><select className="form-select" value={lid} onChange={x=>setLid(x.target.value)}><option value="">Select…</option>{leads.map(l=><option key={l.id} value={l.id}>{l.name} ({l.owner})</option>)}</select></Field>}
  <Field l="Type"><select className="form-select" value={t} onChange={x=>setT(x.target.value)}><option value="call">Call</option><option value="chat">Chat</option><option value="note">Note</option></select></Field>
  <Field l="Discussion summary *"><textarea className="form-control" rows={4} value={txt} onChange={x=>setTxt(x.target.value)} autoFocus/></Field>
  {t==='call'&&<Field l="Recording link (optional)"><input className="form-control" value={rec} onChange={x=>setRec(x.target.value)} placeholder="https://drive.google.com/…"/></Field>}
  {open&&<Field l="Next follow-up *"><input className="form-control" type="date" min={day()} value={f} onChange={x=>setF(x.target.value)}/></Field>}
  {e&&<p className="text-danger fw-medium">{e}</p>}<button className="btn btn-primary" onClick={go}>Save Note</button></Modal>}
export async function sendDocAuto({doc,lead,email,crm}){
 const mail=String(email||lead?.email||'').trim();
 const targetLead=mail&&lead&&!lead.email?{...lead,email:mail}:lead;
 if(mail&&lead&&!lead.email)crm.updateLead?.(lead.id,{email:mail});
 const sentDoc=doc?.status==='Draft'?{...doc,status:'Sent'}:doc;
 if(doc?.status==='Draft')crm.setDoc?.(doc.id,{status:'Sent'});
 const wa=waDocUrl({doc:sentDoc,lead:targetLead});
 if(wa&&typeof window!=='undefined')window.open(wa,'_blank','noopener,noreferrer');
 if(USE_API&&mail)return crm.api(`/documents/${doc.id}/send`,{method:'POST',body:{to:mail}});
 return {ok:true,to:mail};
}
export function EstimateModal({lead,leads,crm,onClose}){
 const list=leads||crm?.leads||[];
 const [lid,setLid]=useState(lead?.id||'');
 const cur=lead||list.find(x=>x.id===lid);
 const existingEst=cur?(crm?.inv||[]).find(d=>d.leadId===cur.id&&d.type==='Estimate'):null;
 const existingInv=cur?(crm?.inv||[]).find(d=>d.leadId===cur.id&&d.type==='Invoice'):null;
 const existingDoc=existingEst||existingInv;
 const paidSum=cur?(crm?.payments||[]).filter(p=>p.leadId===cur.id).reduce((s,p)=>s+(+p.amount||0),0):0;
 const [amt,setAmt]=useState(existingInv?.amount||existingEst?.amount||lead?.value||''),[mail,setMail]=useState(lead?.email||''),[e,setE]=useState(''),[bz,setBz]=useState(false);
 const needMail=cur&&!cur.email;
 const newDue=Math.max(0,Math.round(+amt||0)-paidSum);
 const go=async()=>{
  if(!cur)return setE('Select a lead');
  if(!(+amt>0))return setE('Enter a valid amount');
  if(existingDoc&&+amt<paidSum)return setE(`Amount cannot be less than already paid (₹${paidSum.toLocaleString('en-IN')})`);
  const m=String(mail||cur.email||'').trim();
  if(!m||!m.includes('@'))return setE('Please enter lead email so Estimate PDF can be sent automatically');
  setBz(true);setE('');
  const doc=existingDoc
    ? crm.editDocAmount(existingDoc.id,+amt)
    : crm.addDoc({leadId:cur.id,type:'Estimate',amount:+amt,status:'Sent'});
  if(!doc){setBz(false);return}
  playAdd();
  try{await sendDocAuto({doc,lead:cur,email:m,crm});toast.success(existingDoc?'Estimate updated & due mail sent':'Estimate created & sent')}catch(x){const msg=x.msg||'Saved, but email failed';crm.setErr?.(msg);toast.error(msg)}
  setBz(false);onClose();
 };
 return <Modal title={cur?(existingDoc?`Edit Estimate — ${cur.name}`:`Create Estimate — ${cur.name}`):'Create Estimate'} onClose={()=>!bz&&onClose()}>
  {!lead&&<Field l="Lead *"><select className="form-select" value={lid} onChange={x=>{const id=x.target.value;setLid(id);const s=list.find(l=>l.id===id);const ex=(crm?.inv||[]).find(d=>d.leadId===id&&(d.type==='Invoice'||d.type==='Estimate'));setAmt(ex?.amount||s?.value||'');setMail(s?.email||'')}}><option value="">Select…</option>{list.map(l=><option key={l.id} value={l.id}>{l.name} ({l.owner})</option>)}</select></Field>}
  {existingDoc&&<div className="alert alert-info py-2 mb-3 fs-13"><div><b>Estimate already exists</b> — you can only edit the total amount.</div>{paidSum>0&&<div className="mt-1">Already Paid: <b className="text-success">₹{paidSum.toLocaleString('en-IN')}</b> · New Due: <b className="text-danger">₹{newDue.toLocaleString('en-IN')}</b></div>}</div>}
  <Field l="Total Amount (INR) *"><input className="form-control" type="number" min={Math.max(1,paidSum)} value={amt} onChange={x=>setAmt(x.target.value)} onKeyDown={x=>x.key==='Enter'&&go()} autoFocus={!!lead}/></Field>
  {needMail&&<div className="alert alert-warning py-2 mb-3"><small className="d-block fw-semibold mb-1"><i className="ti ti-alert-triangle me-1"/>Lead email is missing — enter email to auto-save &amp; send PDF:</small><input type="email" className="form-control form-control-sm" placeholder="client@example.com" value={mail} onChange={x=>setMail(x.target.value)}/></div>}
  {e&&<p className="text-danger fw-medium">{e}</p>}<button data-sound="none" className="btn btn-primary" disabled={bz} onClick={go}>{bz?'Sending Due Mail & PDF…':(existingDoc?(paidSum>0&&newDue>0?`Update & Send Due Mail (₹${newDue.toLocaleString('en-IN')})`:'Update & Send Mail'):'Create & Send Estimate')}</button></Modal>}
export function SendDocModal({doc,lead,crm,onClose,onSent}){
 const [mail,setMail]=useState(lead?.email||''),[e,setE]=useState(''),[bz,setBz]=useState(false);
 const go=async()=>{
  const m=String(mail||'').trim();
  if(!m||!m.includes('@'))return setE('Enter a valid email address');
  setBz(true);setE('');
  try{const r=await sendDocAuto({doc,lead,email:m,crm});playNote();toast.success(`${doc.type} sent to ${r.to||m}`);onSent?.(r.to||m);onClose()}
  catch(x){const msg=x.msg||'Failed to send email';setE(msg);toast.error(msg)}
  setBz(false);
 };
 return <Modal title={`Send ${doc.type} — ${lead?.name||''}`} onClose={()=>!bz&&onClose()}>
  <div className="alert alert-warning py-2 mb-3"><i className="ti ti-alert-triangle me-1"/>Email ID is missing for <b>{lead?.name}</b>. Enter email below to save it and send the {doc.type} PDF via Email &amp; WhatsApp.</div>
  <Field l="Client Email *"><input type="email" className="form-control" placeholder="client@example.com" value={mail} onChange={x=>setMail(x.target.value)} onKeyDown={x=>x.key==='Enter'&&go()} autoFocus/></Field>
  {e&&<p className="text-danger fw-medium">{e}</p>}<button data-sound="none" className="btn btn-primary" disabled={bz} onClick={go}>{bz?'Sending…':`Save Email & Send ${doc.type}`}</button></Modal>}
export function FollowModal({leads,crm,onClose}){
 const open=leads.filter(isOpen),[lid,setLid]=useState(''),[f,setF]=useState(day()),[note,setNote]=useState(''),[e,setE]=useState('');
 const go=()=>{if(!lid)return setE('Select a lead');if(!f)return setE('Select next follow-up date');if(crm.logAct(lid,'note',note.trim()||'Follow-up scheduled','',f)){playAdd();onClose()}};
 return <Modal title="Set Next Follow-up" onClose={onClose}>
  <Field l="Lead *"><select className="form-select" value={lid} onChange={x=>{setLid(x.target.value);const s=open.find(l=>l.id===x.target.value);if(s?.follow)setF(s.follow)}}><option value="">Select…</option>{open.map(l=><option key={l.id} value={l.id}>{l.name} ({l.owner})</option>)}</select></Field>
  <Field l="Next follow-up date *"><input className="form-control" type="date" min={day()} value={f} onChange={x=>setF(x.target.value)}/></Field>
  <Field l="Note (optional)"><input className="form-control" value={note} onChange={x=>setNote(x.target.value)} placeholder="Follow-up scheduled" onKeyDown={x=>x.key==='Enter'&&go()}/></Field>
  {e&&<p className="text-danger fw-medium">{e}</p>}<button data-sound="none" className="btn btn-primary" onClick={go}>Save Follow-up</button></Modal>}
function parseCsv(txt){
 const rows=[];let row=[],cur='',q=false;
 for(let i=0;i<txt.length;i++){const c=txt[i];if(q){if(c==='"'&&txt[i+1]==='"'){cur+='"';i++}else if(c==='"')q=false;else cur+=c}else if(c==='"')q=true;else if(c===','){row.push(cur.trim());cur=''}else if(c==='\n'||c==='\r'){if(c==='\r'&&txt[i+1]==='\n')i++;row.push(cur.trim());if(row.some(Boolean))rows.push(row);row=[];cur=''}else cur+=c}
 row.push(cur.trim());if(row.some(Boolean))rows.push(row);return rows;
}
export function LeadImportModal({crm,onClose}){
 const [res,setRes]=useState(null),[e,setE]=useState('');
 const onFile=async ev=>{
  const file=ev.target.files?.[0];if(!file)return;
  setE('');setRes(null);
  try{
   const txt=(await file.text()).replace(/^\ufeff/,''),rows=parseCsv(txt);
   if(rows.length<2)return setE('CSV needs a header row and at least 1 lead row.');
   const hdr=rows[0].map(h=>h.toLowerCase()),idx=(...ks)=>hdr.findIndex(h=>ks.some(k=>h.includes(k)));
   const ni=idx('name'),pi=idx('phone','mobile','number'),oi=idx('owner'),vi=idx('value','amount'),fi=idx('follow'),si=idx('source');
   if(ni<0||pi<0)return setE('CSV must have "Name" and "Phone" columns.');
   let added=0,skipped=0;
   for(const r of rows.slice(1)){
    const name=(r[ni]||'').trim(),phone=String(r[pi]||'').replace(/\D/g,'').slice(-10);
    if(!name||phone.length!==10||crm.leads.some(x=>String(x.phone||'').replace(/\D/g,'').slice(-10)===phone)){skipped++;continue}
    const ok=crm.addLead({name,phone,line:0,owner:(oi>=0&&r[oi])||crm.me?.name||'Admin',value:vi>=0?+String(r[vi]||'').replace(/[^\d.]/g,'')||0:0,follow:fi>=0?(r[fi]||'').trim():'',source:si>=0&&r[si]?r[si]:'Import'});
    if(ok)added++;else skipped++;
   }
   if(added)playAdd();
   setRes({added,skipped});
  }catch{setE('Failed to read CSV file')}
 };
 return <Modal title="Import Leads (CSV)" onClose={onClose}>
  <p className="text-muted fs-13 mb-2">Upload a <code>.csv</code> file with columns: <b>Name, Phone</b> (optional: Owner, Value, Follow-up, Source).</p>
  <input type="file" accept=".csv,text/csv" className="form-control mb-3" onChange={onFile}/>
  {e&&<p className="text-danger fw-medium mb-2">{e}</p>}
  {res&&<div className="alert alert-success py-2 mb-2">Imported <b>{res.added}</b> lead(s){res.skipped?`, skipped ${res.skipped} duplicate/invalid row(s)`:''}.</div>}
  <button type="button" className="btn btn-outline-light shadow" onClick={onClose}>Close</button>
 </Modal>;
}
