'use client';
import {useMemo,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {crmCache} from '../lib/waCache';
import {inr,csv} from '../lib/store';
import {usePagination} from '../lib/hooks';
import {preloadLeadDetail} from '../lib/preload';
import {Badge,Empty,PageHead,Btn,Pri,DataTable,Tr,Td,PaginationBar} from './ui';
import {EstimateModal} from './Modals';
import DocPreview from './DocPreview';
import PaymentVerifications from './PaymentVerifications';
import PaymentDetailModal from './PaymentDetailModal';
export default function Billing({crm,openLead}){
 const [nw,setNw]=useState(false),[edLead,setEdLead]=useState(null),[prv,setPrv]=useState(null),[payDetail,setPayDetail]=useState(null),[flt,setFlt]=useState('');
 const {data:reqData}=useQuery({queryKey:['paymentRequests','all'],queryFn:()=>crm.api('/payments/requests')},crmCache);
 const reqByUtr=useMemo(()=>{const m=new Map();for(const r of reqData?.requests||[])if(r.utr&&!m.has(r.utr))m.set(r.utr,r);return m},[reqData]);
 const reqByLead=useMemo(()=>{const m=new Map();for(const r of reqData?.requests||[])if(r.leadId&&!m.has(r.leadId))m.set(r.leadId,r);return m},[reqData]);
 const leadById=useMemo(()=>new Map((crm.leads||[]).map(l=>[l.id,l])),[crm.leads]);
 const payByLead=useMemo(()=>{const m=new Map();for(const p of crm.payments||[]){const c=m.get(p.leadId)||{total:0,latest:p};c.total+=+p.amount||0;m.set(p.leadId,c)}return m},[crm.payments]);
 const paidTotal=useMemo(()=>(crm.payments||[]).reduce((a,p)=>a+(+p.amount||0),0),[crm.payments]);
 const lead=id=>leadById.get(id),T=(t,f=()=>1)=>crm.inv.filter(d=>d.type===t&&f(d)).reduce((a,d)=>a+(+d.amount||0),0);
 const F=[['Estimate',T('Estimate'),'file-report','warning','Estimate'],['Invoice (billed)',T('Invoice'),'file-invoice','info','Invoice'],['Payment received',paidTotal||T('Invoice',d=>d.status==='Paid'),'report-money','success','Paid']];
 const rows=crm.inv.filter(d=>!flt||(flt==='Paid'?d.type==='Invoice'&&d.status==='Paid':d.type===flt));
 const act=d=>{const L=lead(d.leadId);
  const pv=<button type="button" className="btn btn-sm btn-outline-light shadow d-inline-flex align-items-center gap-1" onClick={ev=>{ev.stopPropagation();setPrv({doc:d,lead:L})}} title="View PDF"><i className="ti ti-file-type-pdf text-danger"/>PDF</button>;
  if(d.type==='Estimate'){
   return <div className="d-flex gap-2 flex-wrap">{pv}<button type="button" className="btn btn-sm btn-outline-primary" onClick={ev=>{ev.stopPropagation();if(L)setEdLead(L)}}><i className="ti ti-plus me-1"/>Create New Estimate</button></div>;
  }
  return <div className="d-flex gap-2 flex-wrap">{pv}</div>;
 };
 const invRows=useMemo(()=>rows.filter(d=>d.type==='Invoice'),[rows]),estRows=useMemo(()=>rows.filter(d=>d.type==='Estimate'),[rows]);
 const invPayRows=useMemo(()=>{
  const payByDoc=new Map();
  for(const p of crm.payments||[]){
   const arr=payByDoc.get(p.documentId)||[];
   arr.push(p);
   payByDoc.set(p.documentId,arr);
  }
  const invIds=new Set(invRows.map(d=>d.id));
  const list=invRows.map(d=>{
   const docPays=(payByDoc.get(d.id)||[]).sort((a,b)=>new Date(b.at||0)-new Date(a.at||0));
   const lp=docPays[0]||null;
   const pi=payByLead.get(d.leadId);
   const paid=pi?.total||0;
   const due=Math.max(0,(+d.amount||0)-paid);
   const utr=(lp?.note||pi?.latest?.note||'').match(/UTR:\s*([A-Za-z0-9_-]+)/i)?.[1]||'';
   const req=(utr&&reqByUtr.get(utr))||reqByLead.get(d.leadId)||null;
   return {key:'inv-'+d.id,kind:'Invoice',doc:d,leadId:d.leadId,amount:+d.amount||0,paid,due,status:d.status,utr,method:lp?.method||(utr?'UPI':'-'),at:d.at,req,lp0:lp||pi?.latest||null};
  });
  for(const p of crm.payments||[]){
   if(invIds.has(p.documentId))continue;
   const utr=p.note?.match(/UTR:\s*([A-Za-z0-9_-]+)/i)?.[1]||'';
   const req=(utr&&reqByUtr.get(utr))||reqByLead.get(p.leadId)||null;
   list.push({key:'pay-'+p.id,kind:'Payment',doc:null,leadId:p.leadId,amount:+p.amount||0,paid:+p.amount||0,due:0,status:'Approved',utr,method:p.method||'UPI',at:p.at,req,lp0:p});
  }
  return list.sort((a,b)=>new Date(b.at||0).getTime()-new Date(a.at||0).getTime());
 },[invRows,crm.payments,payByLead,reqByUtr,reqByLead]);
 const invPg=usePagination(invPayRows,15),estPg=usePagination(estRows,15);
 const estTable=pg=><><DataTable head={['Lead','Amount','Status','UTR No.','Action']}>{pg.pagedItems.map(d=>{const pi=payByLead.get(d.leadId),paid=pi?.total||0,due=Math.max(0,(+d.amount||0)-paid);const utr=pi?.latest?.note?.match(/UTR:\s*([A-Za-z0-9_-]+)/i)?.[1]||'';const req=(utr&&reqByUtr.get(utr))||reqByLead.get(d.leadId)||null;return <Tr key={d.id} onClick={()=>openLead(d.leadId)}><Td><span onMouseEnter={preloadLeadDetail} onTouchStart={preloadLeadDetail}><a href={`/leads/${d.leadId}`} className="fw-semibold text-primary text-decoration-underline" onClick={ev=>{ev.preventDefault();ev.stopPropagation();openLead(d.leadId)}}>{lead(d.leadId)?.name||'?'}</a></span></Td><Td><b>{inr(d.amount)}</b>{paid>0&&due>0&&<><small className="d-block text-success">Paid: {inr(paid)}</small><small className="d-block text-danger fw-semibold">Due: {inr(due)}</small></>}</Td><Td><Badge s={d.status}/></Td><Td>{utr?<button type="button" className="btn btn-link btn-sm p-0 fw-semibold text-primary text-decoration-underline" onClick={ev=>{ev.stopPropagation();setPayDetail({lead:lead(d.leadId),req,lp0:pi?.latest,status:req?.status||'Approved',utr,amount:pi?.latest?.amount||paid})}}>{utr}</button>:<span className="text-muted">-</span>}</Td><Td>{act(d)}</Td></Tr>})}</DataTable><PaginationBar page={pg.page} totalPages={pg.totalPages} total={pg.total} pageSize={pg.pageSize} onPage={pg.setPage} onPageSize={pg.setPageSize}/></>;
 return <><PageHead title="Billing" count={rows.length}><Btn i="package-export" onClick={()=>csv('billing.csv',[['Type','Lead','Amount','Status','Date'],...rows.map(d=>[d.type,lead(d.leadId)?.name,d.amount,d.status,d.at])])}>Export</Btn><Pri onClick={()=>setNw(true)}>Estimate</Pri></PageHead>
  <div className="stat-grid">{F.map(([l,v,i,c,fk],k)=><div key={l} className={'card mb-0 crm-click'+(flt===fk?' border-primary':'')} role="button" tabIndex={0} onClick={()=>setFlt(flt===fk?'':fk)} onKeyDown={e=>e.key==='Enter'&&setFlt(flt===fk?'':fk)}><div className="card-body d-flex align-items-center justify-content-between"><div><span className="text-muted fs-13">{k+1}. {l}</span><h4 className="mb-0 mt-1">{inr(v)}</h4></div><span className={`avatar rounded bg-soft-${c}`}><span className={'avatar-title text-'+c}><i className={'ti ti-'+i+' fs-20'}/></span></span></div></div>)}</div>
  <PaymentVerifications crm={crm} openLead={openLead}/>
  {(!flt||flt==='Invoice'||flt==='Paid')&&<div className="card mt-3 mb-0"><div className="card-header d-flex justify-content-between align-items-center"><h5 className="mb-0">Invoices &amp; Payments ({invPayRows.length})</h5></div><div className="card-body p-0">{invPayRows.length?<><DataTable head={['Lead','Type','Amount','Status','UTR No.','Method & Date','Action']}>{invPg.pagedItems.map(r=>{const L=lead(r.leadId);return <Tr key={r.key} onClick={()=>openLead(r.leadId)}><Td><span onMouseEnter={preloadLeadDetail} onTouchStart={preloadLeadDetail}><a href={`/leads/${r.leadId}`} className="fw-semibold text-primary text-decoration-underline" onClick={ev=>{ev.preventDefault();ev.stopPropagation();openLead(r.leadId)}}>{L?.name||'?'}</a></span></Td><Td><Badge s={r.kind==='Invoice'?'Invoice':'Paid'}/></Td><Td><b>{inr(r.amount)}</b>{r.kind==='Invoice'&&r.paid>0&&r.due>0&&<><small className="d-block text-success">Paid: {inr(r.paid)}</small><small className="d-block text-danger fw-semibold">Due: {inr(r.due)}</small></>}</Td><Td><Badge s={r.status}/></Td><Td>{r.utr?<button type="button" className="btn btn-link btn-sm p-0 fw-semibold text-primary text-decoration-underline" onClick={ev=>{ev.stopPropagation();setPayDetail({lead:L,req:r.req,lp0:r.lp0,status:r.req?.status||'Approved',utr:r.utr,amount:r.lp0?.amount||r.paid||r.amount})}}>{r.utr}</button>:<span className="text-muted">-</span>}</Td><Td><span className="badge badge-soft-info me-1">{r.method}</span><small className="d-block text-muted">{r.at?new Date(r.at).toLocaleString('en-IN'):'-'}</small></Td><Td>{r.doc?<button type="button" className="btn btn-sm btn-outline-light shadow d-inline-flex align-items-center gap-1" onClick={ev=>{ev.stopPropagation();setPrv({doc:r.doc,lead:L})}} title="View PDF"><i className="ti ti-file-type-pdf text-danger"/>PDF</button>:<button type="button" className="btn btn-sm btn-outline-primary" onClick={ev=>{ev.stopPropagation();setPayDetail({lead:L,req:r.req,lp0:r.lp0,status:r.status,utr:r.utr,amount:r.amount})}}>View</button>}</Td></Tr>})}</DataTable><PaginationBar page={invPg.page} totalPages={invPg.totalPages} total={invPg.total} pageSize={invPg.pageSize} onPage={invPg.setPage} onPageSize={invPg.setPageSize}/></>:<Empty t="No invoices or payments yet."/>}</div></div>}
  {(!flt||flt==='Estimate')&&<div className="card mt-3 mb-0"><div className="card-header d-flex justify-content-between align-items-center"><h5 className="mb-0">Estimates ({estRows.length})</h5></div><div className="card-body p-0">{estRows.length?estTable(estPg):<Empty t="No estimates yet."/>}</div></div>}
  <PaymentDetailModal detail={payDetail} onClose={()=>setPayDetail(null)} onOpenLead={openLead}/>
  {nw&&<EstimateModal leads={crm.leads} crm={crm} onClose={()=>setNw(false)}/>}
  {edLead&&<EstimateModal lead={edLead} crm={crm} onClose={()=>setEdLead(null)}/>}
  {prv&&<DocPreview doc={prv.doc} lead={prv.lead} crm={crm} onClose={()=>setPrv(null)}/>}
 </>}
