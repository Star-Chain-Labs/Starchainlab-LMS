'use client';
import {useMemo,useState} from 'react';
import {STAGES,OWNERS,PRIORITIES,inr,day,isOpen,last10,followDay,fmtFollow} from '../lib/store';
import {useDebounce} from '../lib/hooks';
import {StageModal,EstimateModal,ActModal} from './Modals';
import {PageHead,Avatar,STG,Lnk,Search,fmtPhone,PriorityDropdown,PriorityIcon,DynamicSelect,LeadContextMenu,PRIO_META} from './ui';

const istDateOf=iso=>iso?new Date(new Date(iso).getTime()+19800000).toISOString().slice(0,10):'';

export default function Pipeline({crm,openLead,go}){
 const [drag,setDrag]=useState(null),[mv,setMv]=useState(null),[est,setEst]=useState(null),[noteL,setNoteL]=useState(null),[ctxMenu,setCtxMenu]=useState(null);
 const [q,setQ]=useState(''),[o,setO]=useState(''),[pr,setPr]=useState(''),[dt,setDt]=useState('');
 const dq=useDebounce(q.trim().toLowerCase(),160);
 const t=day();

 const connectedIds=useMemo(()=>{
  const ids=new Set();
  for(const a of (crm.acts||[])){if(a.type==='call'||a.type==='chat')ids.add(a.leadId)}
  for(const l of crm.leads){if(l.aiCallOutcome||(l.aiCallStatus&&l.aiCallStatus!=='failed'))ids.add(l.id)}
  return ids;
 },[crm.acts,crm.leads]);

 const ls=useMemo(()=>{
  const nowMs=Date.now();
  const yestStr=day(-1);
  const monthPrefix=t.slice(0,7);
  return crm.leads.filter(l=>{
   if(o&&l.owner!==o)return false;
   if(pr==='__none__'&&l.followPriority)return false;
   if(pr&&pr!=='__none__'&&l.followPriority!==pr)return false;
   if(dq){
    const hay=`${l.name} ${l.phone} ${l.email||''} ${l.owner} ${l.followPriority||''}`.toLowerCase();
    if(!hay.includes(dq))return false;
   }
   if(dt){
    const cMs=l.createdAt?Date.parse(l.createdAt):0;
    const cDay=istDateOf(l.createdAt);
    if(dt==='today'&&cDay!==t)return false;
    if(dt==='yesterday'&&cDay!==yestStr)return false;
    if(dt==='7d'&&(!cMs||nowMs-cMs>7*86400000))return false;
    if(dt==='30d'&&(!cMs||nowMs-cMs>30*86400000))return false;
    if(dt==='month'&&!cDay.startsWith(monthPrefix))return false;
    if(dt==='fu_overdue'&&(!isOpen(l)||!l.follow||followDay(l.follow)>=t))return false;
    if(dt==='fu_today'&&(!isOpen(l)||followDay(l.follow)!==t))return false;
   }
   return true;
  });
 },[crm.leads,o,pr,dq,dt,t]);

 const hasFilter=!!(q||o||pr||dt);
 const clearFilters=()=>{setQ('');setO('');setPr('');setDt('')};

 const colOf=l=>{
  if(l.stage==='New'){
   const created=istDateOf(l.createdAt);
   if(!created||created===t)return 'New';
   return connectedIds.has(l.id)?'Contacted':'Not Connected';
  }
  return l.stage;
 };
 const groups=[
  {title:'Assignment',icon:'inbox',color:'#0284c7',bg:'#f0f9ff',border:'#bae6fd',cols:[{key:'New',label:'New (Today)'}]},
  {title:'WIP (Work In Progress)',icon:'progress-check',color:'#d97706',bg:'#fffbeb',border:'#fde68a',cols:[{key:'Contacted',label:'Connected'},{key:'Not Connected',label:'Not Connected'}]},
  {title:'Pipeline',icon:'layout-kanban',color:'#e41f07',bg:'#fef2f2',border:'#fecaca',cols:['Interested','Proposal','Won','Lost'].map(s=>({key:s,label:s}))},
 ];
 return <><PageHead title="Pipeline" count={ls.length}/>
  <div className="card mb-3"><div className="card-body p-3">
   <div className="d-flex align-items-center justify-content-between gap-2 flex-wrap mb-3">
    <div style={{flex:'1 1 240px',maxWidth:360}}><Search value={q} onChange={e=>setQ(e.target.value)} ph="Search name, phone, email, owner…"/></div>
    <div className="d-flex align-items-center gap-2 flex-wrap">
     <DynamicSelect sm ariaLabel="Owner" value={o} onChange={setO} options={[{value:'',label:'All owners'},...OWNERS.map(x=>({value:x,label:x}))]}/>
     <DynamicSelect sm ariaLabel="Date filter" value={dt} onChange={setDt} options={[
      {value:'',label:'Date: All time'},
      {value:'today',label:'Created: Today'},
      {value:'yesterday',label:'Created: Yesterday'},
      {value:'7d',label:'Created: Last 7 days'},
      {value:'30d',label:'Created: Last 30 days'},
      {value:'month',label:'Created: This month'},
      {value:'fu_overdue',label:'Follow-up: Overdue'},
      {value:'fu_today',label:'Follow-up: Due Today'},
     ]}/>
     {hasFilter&&<button type="button" className="btn btn-sm btn-outline-light shadow" onClick={clearFilters}><i className="ti ti-x me-1"/>Reset</button>}
    </div>
   </div>
   <div className="d-flex align-items-center gap-2 flex-wrap">
    <span className="text-muted fs-12 fw-medium me-1">Priority:</span>
    <button type="button" className={'btn btn-sm '+(pr===''?'btn-primary':'btn-outline-light')} onClick={()=>setPr('')}>All</button>
    {PRIORITIES.map(p=>{
     const m=PRIO_META[p],active=pr===p;
     return <button key={p} type="button" className="btn btn-sm d-inline-flex align-items-center gap-1" style={{background:active?m.color:m.bg,color:active?'#fff':m.color,border:`1px solid ${m.color}55`,fontWeight:600}} onClick={()=>setPr(active?'':p)}>
      <PriorityIcon p={p} color={active?'#fff':m.color} size={13}/>{p}
     </button>;
    })}
    <button type="button" className={'btn btn-sm '+(pr==='__none__'?'btn-secondary':'btn-outline-light')} onClick={()=>setPr(pr==='__none__'?'':'__none__')}>Unset</button>
   </div>
  </div></div>
  <div className="d-flex overflow-x-auto align-items-start gap-3 pb-3">{groups.map(g=>{
   const gLeads=ls.filter(l=>g.cols.some(col=>col.key===colOf(l)));
   const gVal=gLeads.reduce((a,l)=>a+(+l.value||0),0);
   return <div key={g.title} className="p-2 rounded border flex-shrink-0" style={{display:'flex',flexDirection:'column',gap:10,background:'#f8fafc'}}>
    <div className="px-3 py-2 rounded d-flex align-items-center justify-content-between gap-3" style={{background:g.bg,border:`1px solid ${g.border}`}}>
     <span className="fw-bold fs-12 text-uppercase d-inline-flex align-items-center gap-2" style={{color:g.color,letterSpacing:'0.04em'}}>
      <i className={'ti ti-'+g.icon}/>{g.title}
     </span>
     <span className="badge" style={{background:'#fff',color:g.color,border:`1px solid ${g.border}`,fontWeight:600}}>{gLeads.length} · {inr(gVal)}</span>
    </div>
    <div style={{display:'flex',alignItems:'flex-start',gap:12}}>{g.cols.map(({key:s,label})=>{const c=ls.filter(l=>colOf(l)===s);return <div key={s} className="kanban-list-items p-2 rounded border bg-white" onDragOver={e=>e.preventDefault()} onDrop={()=>{const l=crm.leads.find(x=>x.id===drag);if(l&&l.stage!==s)setMv({l,to:s});setDrag(null)}}>
     <div className="card mb-0 border-0 shadow-sm crm-click" onClick={()=>go?.('leads',{stage:s})}><div className="card-body p-2"><h6 className="d-flex align-items-center mb-1"><i className="ti ti-circle-filled fs-10 me-1" style={{color:STG[s]?.[1]||'#64748b'}}/>{label}</h6><span className="fw-medium fs-12 text-muted">{c.length} Leads - {inr(c.reduce((a,l)=>a+(+l.value||0),0))}</span></div></div>
     <div className="kanban-drag-wrap">{c.map(l=>{const rowBg=PRIO_META[l.followPriority]?.rowBg;return <div key={l.id} className="card kanban-card border mb-0 mt-3 shadow-sm crm-click" style={rowBg?{backgroundColor:rowBg}:undefined} draggable onDragStart={()=>setDrag(l.id)} onClick={()=>openLead(l.id)} onContextMenu={e=>{e.preventDefault();setCtxMenu({lead:l,x:e.clientX,y:e.clientY})}}><div className="card-body"><div className="card-topbar mb-3 pt-1" style={{background:STG[s]?.[1]||'#64748b'}}/>
      <div className="d-flex align-items-center justify-content-between gap-2 mb-3"><div className="d-flex align-items-center min-w-0" style={{flex:'1 1 0',overflow:'hidden'}}><Avatar n={l.name}/><h6 className="fw-medium fs-14 mb-0 text-truncate"><Lnk onClick={()=>openLead(l.id)}>{l.name}</Lnk></h6></div><PriorityDropdown small value={l.followPriority||''} onChange={v=>crm.updateLead(l.id,{followPriority:v})}/></div>
      <p className="text-default d-flex align-items-center mb-2"><i className="ti ti-report-money text-dark me-1"/>{inr(l.value)}</p>
      <p className="text-default d-flex align-items-center justify-content-between mb-2"><span><i className="ti ti-phone text-dark me-1"/>{fmtPhone(l.phone)}</span><a href={`tel:+91${last10(l.phone)}`} onClick={e=>{e.stopPropagation();crm.startCall?.(l)}} className="btn btn-sm btn-outline-light shadow px-2 py-1" aria-label={`Call ${l.name}`} title="Call"><i className="ti ti-phone-call text-success"/></a></p>
      <p className="text-default d-flex align-items-center mb-2"><i className="ti ti-users text-dark me-1"/>{l.owner}</p>
      {l.follow&&<p className={'d-flex align-items-center mb-2 '+(followDay(l.follow)<t&&s!=='Won'&&s!=='Lost'?'text-danger':'text-default')}><i className="ti ti-calendar-due me-1"/>{fmtFollow(l.follow)}</p>}
      {l.createdAt&&<p className="text-muted d-flex align-items-center fs-12 mb-2"><i className="ti ti-clock me-1"/>Created: {new Date(l.createdAt).toLocaleDateString('en-IN',{day:'2-digit',month:'short'})} · {new Date(l.createdAt).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'})}</p>}
      <div className="border-top pt-3 d-flex align-items-center gap-2" onClick={e=>e.stopPropagation()}><DynamicSelect sm style={{flex:1,minWidth:0}} ariaLabel="Change stage" value={s} onChange={to=>{if(to!==l.stage)setMv({l,to})}} options={STAGES.map(x=>({value:x,label:x==='Contacted'?'Connected (WIP)':x}))}/><button type="button" className="btn btn-sm btn-outline-light shadow flex-shrink-0" onClick={()=>setEst(l)} title="Create Estimate" aria-label="Create Estimate"><i className="ti ti-file-report"/></button></div></div></div>})}
     {!c.length&&<div className="text-center text-muted p-3">Empty</div>}</div></div>})}</div>
   </div>;
  })}</div>
  {mv&&<StageModal lead={mv.l} to={mv.to} onClose={()=>setMv(null)} onSave={(n,f,pr)=>{crm.moveStage(mv.l.id,mv.to,n,f,pr);setMv(null)}}/>}
  {est&&<EstimateModal lead={est} crm={crm} onClose={()=>setEst(null)}/>}
  {noteL&&<ActModal leads={crm.leads} lead={noteL} onClose={()=>setNoteL(null)} onSave={(...a)=>{crm.logAct(...a);setNoteL(null)}}/>}
  <LeadContextMenu menu={ctxMenu} onClose={()=>setCtxMenu(null)} crm={crm} openLead={openLead} onNote={l=>setNoteL(l)} onEstimate={l=>setEst(l)}/>
 </>}
