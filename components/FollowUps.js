'use client';
import {useState} from 'react';
import {isOpen,day,followDay,fmtFollow} from '../lib/store';
import {Empty,PageHead,Avatar,Lnk} from './ui';
import {ActModal} from './Modals';
export default function FollowUps({crm,openLead}){
 const [am,setAm]=useState(null),t=day(),op=crm.leads.filter(l=>isOpen(l)&&l.follow).sort((a,b)=>a.follow>b.follow?1:-1);
 const L=(h,a,bad)=><div className="card"><div className="card-header"><h5 className="mb-0">{h} <span className={'badge badge-soft-'+(bad?'danger':'primary')+' ms-1'}>{a.length}</span></h5></div><div className="card-body">{a.length?a.map(l=><div className="d-flex align-items-center justify-content-between mb-3 crm-click" key={l.id} onClick={()=>openLead(l.id)}><span className="d-flex align-items-center"><Avatar n={l.name}/><span><Lnk onClick={()=>openLead(l.id)}>{l.name}</Lnk><br/><small className={bad?'text-danger':'text-muted'}>{l.owner} · {fmtFollow(l.follow)}</small></span></span><button className="btn btn-sm btn-primary" onClick={e=>{e.stopPropagation();setAm(l)}}><i className="ti ti-phone-check me-1"/>Call note</button></div>):<Empty t="None."/>}</div></div>;
 return <><PageHead title="Follow-ups"/>{L('Overdue',op.filter(l=>followDay(l.follow)<t),1)}{L('Today and upcoming',op.filter(l=>followDay(l.follow)>=t))}
  {am&&<ActModal leads={crm.leads} lead={am} onClose={()=>setAm(null)} onSave={(...a)=>{crm.logAct(...a);setAm(null)}}/>}</>}
