'use client';
import {useEffect,useState} from 'react';
import {STAGES,OWNERS,isOpen,inr,day,USE_API} from '../lib/store';
import {Empty,PageHead,Avatar,Lnk,DataTable,Tr,Td,STG} from './ui';
import DashboardCharts from './DashboardCharts';
import {LeadForm} from './Leads';
import {FollowModal,EstimateModal,SarvamCallModal} from './Modals';
const sum=a=>a.reduce((s,l)=>s+(+l.value||0),0);
const money=(n,c)=>n==null?'—':new Intl.NumberFormat('en-IN',{style:'currency',currency:c||'INR',maximumFractionDigits:0}).format(n);
export default function Dashboard({crm,openLead,go}){
 const {leads}=crm,t=day(),op=leads.filter(isOpen),won=leads.filter(l=>l.stage==='Won'),[ad,setAd]=useState(null),[qa,setQa]=useState(null);
 useEffect(()=>{if(!USE_API||!crm.isAdmin)return;let ok=true;crm.api('/ad-report').then(r=>{if(ok)setAd(r)}).catch(()=>{});return()=>{ok=false}},[crm.isAdmin]);
 if(!leads.length)return <><PageHead title="Dashboard"/><div className="card"><Empty t="No leads yet. Add your first lead from the Leads page."/></div></>;
 const istOf=v=>v?new Date(new Date(v).getTime()+19800000).toISOString().slice(0,10):'';
 const todayLeads=leads.filter(l=>istOf(l.createdAt||l.u)===t).length;
 const due=op.filter(l=>l.follow&&l.follow<=t).sort((a,b)=>a.follow>b.follow?1:-1),od=op.filter(l=>l.follow&&l.follow<t).length;
 const paidTotal=(crm.payments||[]).reduce((a,p)=>a+(+p.amount||0),0)||(crm.inv||[]).filter(d=>d.type==='Invoice'&&d.status==='Paid').reduce((a,d)=>a+(+d.amount||0),0);
 const S=[['Total leads',leads.length,'chart-arcs','info',()=>go('leads')],["Today's leads",todayLeads,'user-plus','primary',()=>go('leads')],['Open pipeline',inr(sum(op)),'timeline-event-exclamation','warning',()=>go('pipeline')],['Won revenue',inr(Math.max(sum(won),paidTotal)),'report-money','success',()=>go('leads',{stage:'Won'})],['Payments received',inr(paidTotal),'cash','success',()=>go('billing')],['Conversion',Math.round(won.length/leads.length*100)+'%','chart-pie','primary',()=>go('pipeline')],["Today's follow-ups",due.length-od,'calendar-time','info',()=>go('follow')],['Overdue',od,'alert-triangle','danger',()=>go('follow')]];
 const P=crm.perf||OWNERS.map(o=>{const m=leads.filter(l=>l.owner===o),w=m.filter(l=>l.stage==='Won');return{owner:o,leads:m.length,open:m.filter(isOpen).length,won:w.length,revenue:sum(w),overdue:m.filter(l=>isOpen(l)&&l.follow&&l.follow<t).length}});
 const T=ad?.totals,TD=ad?.today,ac=ad?.currency;
 return <><PageHead title="Dashboard">
   <button type="button" className="btn btn-sm btn-outline-light shadow" onClick={()=>setQa('lead')} title="Add Lead" aria-label="Add Lead"><i className="ti ti-user-plus"/></button>
   <button type="button" className="btn btn-sm btn-outline-light shadow" onClick={()=>setQa('follow')} title="Set Next Follow-up" aria-label="Set Next Follow-up"><i className="ti ti-calendar-time"/></button>
   <button type="button" className="btn btn-sm btn-outline-light shadow" onClick={()=>setQa('est')} title="Create Estimate" aria-label="Create Estimate"><i className="ti ti-file-report"/></button>
   {USE_API&&<button type="button" className="btn btn-sm btn-outline-light shadow" onClick={()=>setQa('ai')} title="Sarvam AI Calling Assistant" aria-label="Sarvam AI Calling Assistant"><i className="ti ti-sparkles text-primary"/></button>}
  </PageHead>
  <div className="stat-grid compact">{S.map(([l,v,i,c,fn])=><div key={l} className="card mb-0 crm-click" role="button" tabIndex={0} onClick={fn} onKeyDown={e=>e.key==='Enter'&&fn()}><div className="card-body d-flex align-items-center justify-content-between"><div className="min-width-0" style={{minWidth:0}}><span className="text-muted">{l}</span><h4 className="mb-0 mt-1">{v}</h4></div><span className={`avatar rounded bg-soft-${c}`}><span className={'avatar-title text-'+c}><i className={'ti ti-'+i+' fs-20'}/></span></span></div></div>)}</div>
  {T&&<><h5 className="mb-2">Meta Ads overview</h5><div className="stat-grid compact">{[['Spend',money(T.spend,ac),'report-money','warning'],['Meta leads',T.metaLeads||0,'chart-bar','info'],['CRM leads',T.adLeads,'chart-arcs','info'],['Cost per lead',money(T.cpl,ac),'target','primary'],['Won leads',T.won,'trophy','success'],...(TD?[["Today's ad spend",money(TD.spend,ac),'cash','warning'],["Today's ad leads",TD.metaLeads||0,'speakerphone','info'],["Today's cost / lead",money(TD.cpl,ac),'coin-rupee','primary']]:[])].map(([l,v,i,c])=><div key={l} className="card mb-0 crm-click" role="button" tabIndex={0} onClick={()=>go('adreport')} onKeyDown={e=>e.key==='Enter'&&go('adreport')}><div className="card-body d-flex align-items-center justify-content-between"><div className="min-width-0" style={{minWidth:0}}><span className="text-muted">{l}</span><h4 className="mb-0 mt-1">{v}</h4></div><span className={`avatar rounded bg-soft-${c}`}><span className={'avatar-title text-'+c}><i className={'ti ti-'+i+' fs-20'}/></span></span></div></div>)}</div></>}
  <DashboardCharts leads={leads} acts={crm.acts} ad={ad} go={go}/>
  <h5 className="mb-3">Team performance</h5>
  <DataTable head={['Owner','Leads','Open','Won','Revenue','Overdue']}>{P.map(r=><Tr key={r.owner} onClick={()=>go('leads',{owner:r.owner})}><Td><span className="d-flex align-items-center"><Avatar n={r.owner}/>{r.owner}</span></Td><Td>{r.leads}</Td><Td>{r.open}</Td><Td>{r.won}</Td><Td>{inr(r.revenue)}</Td><Td className={r.overdue?'text-danger fw-medium':''}>{r.overdue}</Td></Tr>)}</DataTable>
  <div className="row mt-3"><div className="col-lg-6 mb-3"><div className="card h-100"><div className="card-header"><h5 className="mb-0">Due follow-ups</h5></div><div className="card-body">{due.length?due.map(l=><div key={l.id} className="d-flex align-items-center justify-content-between mb-3 crm-click" onClick={()=>openLead(l.id)}><span className="d-flex align-items-center"><Avatar n={l.name}/><span><Lnk onClick={()=>openLead(l.id)}>{l.name}</Lnk><br/><small className="text-muted">{l.owner}</small></span></span><span className={'badge badge-soft-'+(l.follow<t?'danger':'warning')}>{l.follow<t?'Overdue':'Today'} · {l.follow}</span></div>):<Empty t="All follow-ups are up to date."/>}</div></div></div>
  <div className="col-lg-6 mb-3"><div className="card h-100"><div className="card-header"><h5 className="mb-0">Stage funnel</h5></div><div className="card-body">{STAGES.map(s=>{const n=leads.filter(l=>l.stage===s).length;return <div key={s} className="mb-3 crm-click" role="button" tabIndex={0} onClick={()=>go('leads',{stage:s})} onKeyDown={e=>e.key==='Enter'&&go('leads',{stage:s})}><div className="d-flex justify-content-between mb-1"><span><i className="ti ti-circle-filled fs-10 me-1" style={{color:STG[s][1]}}/>{s}</span><b>{n}</b></div><div className="crm-bar"><i style={{width:n/leads.length*100+'%',background:STG[s][1]}}/></div></div>})}</div></div></div></div>
  {qa==='lead'&&<LeadForm crm={crm} onClose={()=>setQa(null)}/>}
  {qa==='follow'&&<FollowModal leads={leads} crm={crm} onClose={()=>setQa(null)}/>}
  {qa==='est'&&<EstimateModal leads={leads} crm={crm} onClose={()=>setQa(null)}/>}
  {qa==='ai'&&<SarvamCallModal leads={leads} crm={crm} onClose={()=>setQa(null)}/>}
 </>}
