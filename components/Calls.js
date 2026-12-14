'use client';
import {useCallback,useEffect,useState} from 'react';
import {csv,USE_API,toDialogue} from '../lib/store';
import {playSync} from '../lib/sound';
import {Empty,Modal,PageHead,Btn,Pri,DataTable,Tr,Td,Lnk} from './ui';
import {ActModal} from './Modals';
export default function Calls({crm,openLead}){
 const [am,setAm]=useState(false),[bz,setBz]=useState(false),[calls,setCalls]=useState([]),[view,setView]=useState(null),[tick,setTick]=useState(0),rows=crm.acts.filter(a=>a.type==='call').sort((a,b)=>a.at<b.at?1:-1),nm=id=>crm.leads.find(l=>l.id===id)?.name||'?';
 const ldCalls=useCallback(async()=>{if(!USE_API)return;try{const r=await crm.api('/calls');setCalls(r.calls||[])}catch{}},[]);
 useEffect(()=>{ldCalls();if(!USE_API)return;const t=setInterval(()=>{crm.refresh?.();ldCalls()},8000);return()=>clearInterval(t)},[ldCalls]);
 useEffect(()=>{const hasPend=calls.some(c=>c.hasAudio&&c.status==='pending');if(!hasPend)return;const t=setInterval(()=>setTick(x=>x+1),1000);return()=>clearInterval(t)},[calls]);
 const byAct=new Map(calls.map(c=>[c.actId,c]));
 const pendLabel=c=>{const sec=Math.max(0,Math.floor((Date.now()-new Date(c.at).getTime())/1000));const rem=Math.max(5,30-(sec%30));return sec<=30?`Processing… (${30-sec}s)`:`Processing… (${sec}s, ~${rem}s)`};
 const sync=async()=>{setBz(true);try{await crm.api('/admin/run',{method:'POST',body:{task:'callyzer'}});playSync();await Promise.all([crm.refresh?.(),ldCalls()])}catch(e){crm.setErr?.(e.msg||'Sync failed')}setBz(false)};
 return <><PageHead title="Calls" count={rows.length}>{USE_API&&crm.isAdmin&&<Btn i="refresh" disabled={bz} onClick={sync}>{bz?'Syncing…':'Sync Callyzer'}</Btn>}<Btn i="package-export" onClick={()=>csv('calls.csv',[['Date','Lead','By','Note','Recording'],...rows.map(a=>[a.at,nm(a.leadId),a.by,a.text,a.rec])])}>Export</Btn><Pri i="phone-call" onClick={()=>setAm(true)}>Call note</Pri></PageHead>
  {rows.length?<DataTable head={['Date','Lead','By','Note','Recording','Summary']}>{rows.map(a=>{const c=byAct.get(a.id);return <Tr key={a.id}><Td>{new Date(a.at).toLocaleDateString('en-IN')}</Td><Td><Lnk onClick={()=>openLead(a.leadId)}>{nm(a.leadId)}</Lnk></Td><Td>{a.by}</Td><Td wrap>{a.text}</Td><Td>{a.rec?<a href={a.rec} target="_blank" rel="noopener noreferrer"><i className="ti ti-phone-call me-1"/>Listen</a>:'-'}</Td><Td>{c&&(c.summary||c.transcript||(c.hasAudio&&(c.status==='pending'||c.status==='failed')))?<button type="button" className="btn btn-sm btn-outline-light shadow" onClick={e=>{e.stopPropagation();setView(c)}}><i className="ti ti-sparkles me-1"/>{c.summary||c.transcript?'Summary':c.status==='pending'?pendLabel(c):'Error'}</button>:'-'}</Td></Tr>})}</DataTable>:<div className="card"><Empty t="No call notes yet."/></div>}
  {view&&<Modal title={`Call Summary — ${view.lead||view.clientNumber}`} onClose={()=>setView(null)}>
   <p className="text-muted fs-13 mb-3">{view.direction} · {Math.floor(view.duration/60)}m {view.duration%60}s · {new Date(view.at).toLocaleString('en-IN')}</p>
   <div className="mb-3"><h6 className="mb-2">Summary</h6>{view.summary?<div className="p-2 rounded border bg-light" style={{whiteSpace:'pre-wrap'}}>{view.summary}</div>:<p className="text-muted mb-0">{view.error||(view.status==='pending'?'Summary is being generated…':'No summary available yet.')}</p>}</div>
   <div><h6 className="mb-2">Transcription</h6>{view.transcript?<div className="p-2 rounded border bg-light" style={{maxHeight:260,overflowY:'auto'}}>{toDialogue(view.transcript).map((d,i)=><div key={i} className="mb-2"><b>{d.who}:</b> <span>{d.text}</span></div>)}</div>:<p className="text-muted mb-0">No transcription available yet.</p>}</div>
  </Modal>}
  {am&&<ActModal leads={crm.leads} onClose={()=>setAm(false)} onSave={(...a)=>{crm.logAct(...a);setAm(false)}}/>}</>}
