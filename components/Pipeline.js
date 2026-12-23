'use client';
import {useState} from 'react';
import {STAGES,OWNERS,inr,day,last10,followDay,fmtFollow} from '../lib/store';
import {StageModal,EstimateModal} from './Modals';
import {PageHead,Avatar,STG,Lnk,fmtPhone} from './ui';
export default function Pipeline({crm,openLead,go}){
 const [drag,setDrag]=useState(null),[mv,setMv]=useState(null),[est,setEst]=useState(null),[o,setO]=useState(''),t=day();
 const ls=crm.leads.filter(l=>!o||l.owner===o);
 return <><PageHead title="Pipeline"><select className="form-select w-auto" aria-label="Owner" value={o} onChange={e=>setO(e.target.value)}><option value="">All owners</option>{OWNERS.map(x=><option key={x}>{x}</option>)}</select></PageHead>
  <div className="d-flex overflow-x-auto align-items-start gap-3 pb-3">{STAGES.map(s=>{const c=ls.filter(l=>l.stage===s);return <div key={s} className="kanban-list-items p-2 rounded border" onDragOver={e=>e.preventDefault()} onDrop={()=>{const l=crm.leads.find(x=>x.id===drag);if(l&&l.stage!==s)setMv({l,to:s});setDrag(null)}}>
   <div className="card mb-0 border-0 shadow crm-click" onClick={()=>go?.('leads',{stage:s})}><div className="card-body p-2"><h6 className="d-flex align-items-center mb-1"><i className="ti ti-circle-filled fs-10 me-1" style={{color:STG[s][1]}}/>{s}</h6><span className="fw-medium">{c.length} Leads - {inr(c.reduce((a,l)=>a+(+l.value||0),0))}</span></div></div>
   <div className="kanban-drag-wrap">{c.map(l=><div key={l.id} className="card kanban-card border mb-0 mt-3 shadow crm-click" draggable onDragStart={()=>setDrag(l.id)} onClick={()=>openLead(l.id)}><div className="card-body"><div className="card-topbar mb-3 pt-1" style={{background:STG[s][1]}}/>
    <div className="d-flex align-items-center mb-3"><Avatar n={l.name}/><h6 className="fw-medium fs-14 mb-0"><Lnk onClick={()=>openLead(l.id)}>{l.name}</Lnk></h6></div>
    <p className="text-default d-flex align-items-center mb-2"><i className="ti ti-report-money text-dark me-1"/>{inr(l.value)}</p>
    <p className="text-default d-flex align-items-center justify-content-between mb-2"><span><i className="ti ti-phone text-dark me-1"/>{fmtPhone(l.phone)}</span><a href={`tel:+91${last10(l.phone)}`} onClick={e=>{e.stopPropagation();crm.startCall?.(l)}} className="btn btn-sm btn-outline-light shadow px-2 py-1" aria-label={`Call ${l.name}`} title="Call"><i className="ti ti-phone-call text-success"/></a></p>
    <p className="text-default d-flex align-items-center mb-2"><i className="ti ti-users text-dark me-1"/>{l.owner}</p>
    {l.follow&&<p className={'d-flex align-items-center mb-2 '+(followDay(l.follow)<t&&s!=='Won'&&s!=='Lost'?'text-danger':'text-default')}><i className="ti ti-calendar-due me-1"/>{fmtFollow(l.follow)}</p>}
    <div className="border-top pt-3 d-flex align-items-center gap-2" onClick={e=>e.stopPropagation()}><select className="form-select form-select-sm" style={{flex:1,minWidth:0}} aria-label="Change stage" value={l.stage} onChange={e=>setMv({l,to:e.target.value})}>{STAGES.map(x=><option key={x}>{x}</option>)}</select><button type="button" className="btn btn-sm btn-outline-light shadow flex-shrink-0" onClick={()=>setEst(l)} title="Create Estimate" aria-label="Create Estimate"><i className="ti ti-file-report"/></button></div></div></div>)}
   {!c.length&&<div className="text-center text-muted p-3">Empty</div>}</div></div>})}</div>
  {mv&&<StageModal lead={mv.l} to={mv.to} onClose={()=>setMv(null)} onSave={(n,f)=>{crm.moveStage(mv.l.id,mv.to,n,f);setMv(null)}}/>}
  {est&&<EstimateModal lead={est} crm={crm} onClose={()=>setEst(null)}/>}
 </>}
