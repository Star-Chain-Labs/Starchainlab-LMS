'use client';
import {useMemo,useState} from 'react';
import {isOpen,day,followDay,fmtFollow,OWNERS,STAGES,PRIORITIES,inr,last10} from '../lib/store';
import {useDebounce} from '../lib/hooks';
import {Empty,PageHead,Avatar,Lnk,Badge,Search,Pri,PriorityDropdown,PriorityIcon,DynamicSelect,PRIO_META,fmtPhone} from './ui';
import {ActModal,FollowModal} from './Modals';
import FollowUpTimelineChart from './FollowUpTimelineChart';

const PRIO_RANK={'Very Hot':4,Hot:3,Warm:2,Cold:1};

export default function FollowUps({crm,openLead}){
 const [am,setAm]=useState(null),[fm,setFm]=useState(false),[q,setQ]=useState(''),[pr,setPr]=useState(''),[ow,setOw]=useState(''),[st,setSt]=useState(''),[sort,setSort]=useState('soon');
 const dq=useDebounce(q.trim().toLowerCase(),180);
 const t=day();

 const allOpen=useMemo(()=>crm.leads.filter(l=>isOpen(l)&&l.follow),[crm.leads]);
 const stats=useMemo(()=>{
  let overdue=0,today=0,upcoming=0,hot=0;
  for(const l of allOpen){
   const d=followDay(l.follow);
   if(d<t)overdue++;else if(d===t)today++;else upcoming++;
   if(l.followPriority==='Hot'||l.followPriority==='Very Hot')hot++;
  }
  return {overdue,today,upcoming,hot};
 },[allOpen,t]);

 const filtered=useMemo(()=>{
  const out=allOpen.filter(l=>{
   if(pr==='__none__'&&l.followPriority)return false;
   if(pr&&pr!=='__none__'&&l.followPriority!==pr)return false;
   if(ow&&l.owner!==ow)return false;
   if(st&&l.stage!==st)return false;
   if(dq){
    const hay=`${l.name} ${l.phone} ${l.owner} ${l.stage} ${l.followPriority||''}`.toLowerCase();
    if(!hay.includes(dq))return false;
   }
   return true;
  });
  out.sort((a,b)=>{
   if(sort==='late')return a.follow<b.follow?1:-1;
   if(sort==='prio')return (PRIO_RANK[b.followPriority]||0)-(PRIO_RANK[a.followPriority]||0)||(a.follow>b.follow?1:-1);
   if(sort==='val')return (+b.value||0)-(+a.value||0);
   return a.follow>b.follow?1:-1;
  });
  return out;
 },[allOpen,pr,ow,st,dq,sort]);

 const hasFilter=!!(q||pr||ow||st);
 const clearFilters=()=>{setQ('');setPr('');setOw('');setSt('')};
 const overdueList=filtered.filter(l=>followDay(l.follow)<t);
 const upcomingList=filtered.filter(l=>followDay(l.follow)>=t);

 const Section=(h,a,bad)=><div className="card mb-3">
  <div className="card-header d-flex align-items-center justify-content-between flex-wrap gap-2">
   <h5 className="mb-0 d-flex align-items-center gap-2">
    <i className={'ti '+(bad?'ti-alert-circle text-danger':'ti-calendar-event text-primary')}/>
    <span>{h}</span>
    <span className={'badge badge-soft-'+(bad?'danger':'primary')}>{a.length}</span>
   </h5>
  </div>
  <div className="card-body">
   {a.length?<div style={{display:'flex',flexDirection:'column',gap:10}}>{a.map(l=>{
    const d=followDay(l.follow),isToday=d===t;
    const rowBg=PRIO_META[l.followPriority]?.rowBg;
    return <div key={l.id} className="d-flex align-items-center justify-content-between gap-3 flex-wrap p-3 rounded border crm-click" style={{background:rowBg||(bad?'#fff8f8':'#ffffff')}} onClick={()=>openLead(l.id)}>
     <div className="d-flex align-items-center min-w-0" style={{flex:'1 1 280px',minWidth:0}}>
      <Avatar n={l.name}/>
      <div className="min-w-0" style={{flex:1,minWidth:0}}>
       <div className="d-flex align-items-center gap-2 flex-wrap">
        <Lnk onClick={()=>openLead(l.id)}>{l.name}</Lnk>
        <Badge s={l.stage==='Contacted'?'Connected':l.stage}/>
        {isToday&&!bad&&<span className="badge badge-soft-warning">Today</span>}
       </div>
       <div className="d-flex align-items-center gap-2 flex-wrap mt-1 fs-12 text-muted">
        <span style={{whiteSpace:'nowrap'}}><i className="ti ti-phone me-1"/>{fmtPhone(l.phone)}</span>
        <span>·</span>
        <span style={{whiteSpace:'nowrap'}}><i className="ti ti-user me-1"/>{l.owner}</span>
        {+l.value>0&&<><span>·</span><span className="fw-semibold text-dark" style={{whiteSpace:'nowrap'}}>{inr(l.value)}</span></>}
        <span>·</span>
        <span className={bad?'text-danger fw-semibold':isToday?'text-warning fw-semibold':'text-muted'} style={{whiteSpace:'nowrap'}}>
         <i className="ti ti-calendar-due me-1"/>{fmtFollow(l.follow)}
        </span>
        {l.createdAt&&<><span>·</span><span style={{whiteSpace:'nowrap'}}><i className="ti ti-clock me-1"/>Created: {new Date(l.createdAt).toLocaleDateString('en-IN',{day:'2-digit',month:'short'})}</span></>}
       </div>
      </div>
     </div>
     <div className="d-flex align-items-center gap-2 flex-wrap flex-shrink-0" onClick={e=>e.stopPropagation()}>
      <PriorityDropdown small value={l.followPriority||''} onChange={v=>crm.updateLead(l.id,{followPriority:v})}/>
      <a href={`tel:+91${last10(l.phone)}`} onClick={()=>crm.startCall?.(l)} className="btn btn-sm btn-outline-light shadow" title="Call" aria-label={`Call ${l.name}`}><i className="ti ti-phone-call text-success"/></a>
      <button type="button" className="btn btn-sm btn-primary" style={{whiteSpace:'nowrap'}} onClick={()=>setAm(l)}><i className="ti ti-phone-check me-1"/>Call note</button>
     </div>
    </div>;
   })}</div>:<Empty t={hasFilter?'No follow-ups match the current filters.':'None.'}>{hasFilter&&<button type="button" className="btn btn-sm btn-outline-light shadow" onClick={clearFilters}>Clear filters</button>}</Empty>}
  </div>
 </div>;

 return <>
  <PageHead title="Follow-ups" count={allOpen.length}>
   <Pri i="calendar-plus" onClick={()=>setFm(true)}>Set Follow-up</Pri>
  </PageHead>

  <div className="stat-grid compact">
   <div className="card mb-0"><div className="card-body"><span className="text-muted">Overdue</span><h4 className="mb-0 text-danger">{stats.overdue}</h4></div></div>
   <div className="card mb-0"><div className="card-body"><span className="text-muted">Due Today</span><h4 className="mb-0 text-warning">{stats.today}</h4></div></div>
   <div className="card mb-0"><div className="card-body"><span className="text-muted">Upcoming</span><h4 className="mb-0 text-info">{stats.upcoming}</h4></div></div>
   <div className="card mb-0"><div className="card-body"><span className="text-muted">Hot / Very Hot</span><h4 className="mb-0 text-primary">{stats.hot}</h4></div></div>
  </div>

  <div className="card mb-3">
   <div className="card-header d-flex align-items-center justify-content-between flex-wrap gap-2 py-2">
    <h6 className="mb-0 d-flex align-items-center gap-2"><i className="ti ti-chart-area-line text-primary"/>Follow-ups Timeline (Status & Priority by Date)</h6>
    <span className="text-muted fs-11">Hover any date to inspect · Click pills to toggle lines</span>
   </div>
   <div className="card-body p-3">
    <FollowUpTimelineChart leads={filtered}/>
   </div>
  </div>

  <div className="card mb-3"><div className="card-body p-3">
   <div className="d-flex align-items-center justify-content-between gap-2 flex-wrap mb-3">
    <div style={{flex:'1 1 240px',maxWidth:360}}><Search value={q} onChange={e=>setQ(e.target.value)} ph="Search name, phone, owner…"/></div>
    <div className="d-flex align-items-center gap-2 flex-wrap">
     <DynamicSelect sm ariaLabel="Filter by owner" value={ow} onChange={setOw} options={[{value:'',label:'All owners'},...OWNERS.map(x=>({value:x,label:x}))]}/>
     <DynamicSelect sm ariaLabel="Filter by stage" value={st} onChange={setSt} options={[{value:'',label:'All stages'},...STAGES.filter(s=>s!=='Won'&&s!=='Lost').map(s=>({value:s,label:s==='Contacted'?'Connected':s}))]}/>
     <DynamicSelect sm ariaLabel="Sort follow-ups" value={sort} onChange={setSort} options={[{value:'soon',label:'Sort: Soonest'},{value:'late',label:'Sort: Latest'},{value:'prio',label:'Sort: Priority (Very Hot → Cold)'},{value:'val',label:'Sort: Deal Value'}]}/>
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

  {Section('Overdue',overdueList,true)}
  {Section('Today and upcoming',upcomingList,false)}
  {am&&<ActModal leads={crm.leads} lead={am} onClose={()=>setAm(null)} onSave={(...a)=>{crm.logAct(...a);setAm(null)}}/>}
  {fm&&<FollowModal leads={crm.leads} crm={crm} onClose={()=>setFm(false)}/>}
 </>;
}
