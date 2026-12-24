'use client';
import {useMemo,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {crmCache} from '../lib/waCache';
import {inr,csv,USE_API} from '../lib/store';
import {usePagination} from '../lib/hooks';
import {preloadLeadDetail} from '../lib/preload';
import {playNote} from '../lib/sound';
import {Badge,Empty,PageHead,Btn,Pri,DataTable,Tr,Td,Lnk,PaginationBar} from './ui';
import {EstimateModal,SendDocModal,sendDocAuto} from './Modals';
import DocPreview from './DocPreview';
import PaymentVerifications from './PaymentVerifications';
import PaymentDetailModal from './PaymentDetailModal';
export default function Billing({crm,openLead}){
 const [nw,setNw]=useState(false),[edLead,setEdLead]=useState(null),[ask,setAsk]=useState(null),[prv,setPrv]=useState(null),[payDetail,setPayDetail]=useState(null),[e,setE]=useState(''),[msg,setMsg]=useState(''),[sending,setSending]=useState(''),[flt,setFlt]=useState('');
 const {data:reqData}=useQuery({queryKey:['paymentRequests','all'],queryFn:()=>crm.api('/payments/requests')},crmCache);
 const reqByUtr=useMemo(()=>{const m=new Map();for(const r of reqData?.requests||[])if(r.utr&&!m.has(r.utr))m.set(r.utr,r);return m},[reqData]);
 const reqByLead=useMemo(()=>{const m=new Map();for(const r of reqData?.requests||[])if(r.leadId&&!m.has(r.leadId))m.set(r.leadId,r);return m},[reqData]);
 const leadById=useMemo(()=>new Map((crm.leads||[]).map(l=>[l.id,l])),[crm.leads]);
 const payByLead=useMemo(()=>{const m=new Map();for(const p of crm.payments||[]){const c=m.get(p.leadId)||{total:0,latest:p};c.total+=+p.amount||0;m.set(p.leadId,c)}return m},[crm.payments]);
 const paidTotal=useMemo(()=>(crm.payments||[]).reduce((a,p)=>a+(+p.amount||0),0),[crm.payments]);
 const lead=id=>leadById.get(id),T=(t,f=()=>1)=>crm.inv.filter(d=>d.type===t&&f(d)).reduce((a,d)=>a+(+d.amount||0),0);
 const F=[['Estimate',T('Estimate'),'file-report','warning','Estimate'],['Invoice (billed)',T('Invoice'),'file-invoice','info','Invoice'],['Payment received',paidTotal||T('Invoice',d=>d.status==='Paid'),'report-money','success','Paid']];
 const rows=crm.inv.filter(d=>!flt||(flt==='Paid'?d.type==='Invoice'&&d.status==='Paid':d.type===flt));
 const sendMail=async d=>{
  const L=lead(d.leadId);
  if(!L?.email){setAsk({doc:d,lead:L});return}
  if(!USE_API){await sendDocAuto({doc:d,lead:L,email:L.email,crm});setMsg(`PDF downloaded & WhatsApp opened for ${L.name}`);return}
  setSending(d.id);setE('');setMsg('');
  try{const r=await sendDocAuto({doc:d,lead:L,email:L.email,crm});playNote();setMsg(`${d.type} PDF sent to ${r?.to||L.email} & WhatsApp opened`)}
  catch(x){setE(x.msg||'Failed to send email')}
  setSending('');
 };
 const act=d=>{const L=lead(d.leadId);
  const pv=<button type="button" className="btn btn-sm btn-outline-light shadow d-inline-flex align-items-center justify-content-center" onClick={e=>{e.stopPropagation();setPrv({doc:d,lead:L})}} title="Preview PDF" aria-label="Preview PDF"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg></button>;
  const ed=<button type="button" className="btn btn-sm btn-outline-light shadow" onClick={e=>{e.stopPropagation();if(L)setEdLead(L)}} title="Edit Amount & Send Due Mail" aria-label="Edit Amount"><i className="ti ti-edit"/></button>;
  if(d.type==='Estimate'){if(d.status==='Draft')return <div className="d-flex gap-2 flex-wrap">{pv}{ed}<button className="btn btn-sm btn-outline-light shadow" onClick={e=>{e.stopPropagation();const sent={...d,status:'Sent'};crm.setDoc(d.id,{status:'Sent'});setPrv({doc:sent,lead:L});sendMail(sent)}}>Mark as Sent</button></div>;
   if(d.status==='Sent')return <div className="d-flex gap-2 flex-wrap">{pv}{ed}<button type="button" className="btn btn-sm btn-primary" onClick={e=>{e.stopPropagation();setE('');const inv=crm.toInvoice(d.id);if(inv&&L){setPrv({doc:inv,lead:L});setMsg(`Invoice ${inv.id} created for ${L.name}.`);sendMail(inv)}}}>Create Invoice</button></div>;
   return <div className="d-flex gap-2 flex-wrap">{pv}{ed}</div>}
  return <div className="d-flex gap-2 flex-wrap">{pv}{ed}{d.status!=='Paid'&&<button className="btn btn-sm btn-success" onClick={e=>{e.stopPropagation();crm.setDoc(d.id,{status:'Paid',paidAt:new Date().toISOString()})}}>Mark as Paid</button>}<button type="button" className="btn btn-sm btn-outline-light shadow" disabled={sending===d.id} onClick={e=>{e.stopPropagation();sendMail(d)}}><i className="ti ti-mail me-1"/>{sending===d.id?(d.status==='Paid'?'Resending…':'Sending…'):(d.status==='Paid'?'Resend Invoice':'Send Invoice')}</button></div>};
 const invRows=useMemo(()=>rows.filter(d=>d.type==='Invoice'),[rows]),estRows=useMemo(()=>rows.filter(d=>d.type==='Estimate'),[rows]);
 const invPg=usePagination(invRows,15),estPg=usePagination(estRows,15),payPg=usePagination(crm.payments||[],15);
 const docTable=pg=><><DataTable head={['Lead','Amount','Status','Action']}>{pg.pagedItems.map(d=>{const pi=payByLead.get(d.leadId),paid=pi?.total||0,due=Math.max(0,(+d.amount||0)-paid);return <Tr key={d.id} onClick={()=>openLead(d.leadId)}><Td><span onMouseEnter={preloadLeadDetail} onTouchStart={preloadLeadDetail}><Lnk onClick={()=>openLead(d.leadId)}>{lead(d.leadId)?.name||'?'}</Lnk></span></Td><Td><b>{inr(d.amount)}</b>{paid>0&&due>0&&<><small className="d-block text-success">Paid: {inr(paid)}</small><small className="d-block text-danger fw-semibold">Due: {inr(due)}</small></>}</Td><Td><Badge s={d.status}/>{pi?.latest?.note&&<small className="d-block text-muted">{pi.latest.note}</small>}</Td><Td>{act(d)}</Td></Tr>})}</DataTable><PaginationBar page={pg.page} totalPages={pg.totalPages} total={pg.total} pageSize={pg.pageSize} onPage={pg.setPage} onPageSize={pg.setPageSize}/></>;
 return <><PageHead title="Billing" count={rows.length}><Btn i="package-export" onClick={()=>csv('billing.csv',[['Type','Lead','Amount','Status','Date'],...rows.map(d=>[d.type,lead(d.leadId)?.name,d.amount,d.status,d.at])])}>Export</Btn><Pri onClick={()=>setNw(true)}>Estimate</Pri></PageHead>
  {e&&<p className="text-danger fw-medium">{e}</p>}{msg&&<div className="alert alert-success py-2">{msg}</div>}
  <div className="stat-grid">{F.map(([l,v,i,c,fk],k)=><div key={l} className={'card mb-0 crm-click'+(flt===fk?' border-primary':'')} role="button" tabIndex={0} onClick={()=>setFlt(flt===fk?'':fk)} onKeyDown={e=>e.key==='Enter'&&setFlt(flt===fk?'':fk)}><div className="card-body d-flex align-items-center justify-content-between"><div><span className="text-muted fs-13">{k+1}. {l}</span><h4 className="mb-0 mt-1">{inr(v)}</h4></div><span className={`avatar rounded bg-soft-${c}`}><span className={'avatar-title text-'+c}><i className={'ti ti-'+i+' fs-20'}/></span></span></div></div>)}</div>
  <PaymentVerifications crm={crm} openLead={openLead}/>
  {(!flt||flt==='Invoice'||flt==='Paid')&&<div className="card mt-3 mb-0"><div className="card-header d-flex justify-content-between align-items-center"><h5 className="mb-0">Invoices ({invRows.length})</h5></div><div className="card-body p-0">{invRows.length?docTable(invPg):<Empty t="No invoices yet."/>}</div></div>}
  {(!flt||flt==='Estimate')&&<div className="card mt-3 mb-0"><div className="card-header d-flex justify-content-between align-items-center"><h5 className="mb-0">Estimates ({estRows.length})</h5></div><div className="card-body p-0">{estRows.length?docTable(estPg):<Empty t="No estimates yet."/>}</div></div>}
  {(crm.payments||[]).length>0&&<div className="card mt-3 mb-0"><div className="card-header"><h5 className="mb-0">Recent Payments ({crm.payments.length})</h5></div><div className="card-body p-0"><DataTable head={['Lead','Amount','Status','UTR No.','Method','When']}>{payPg.pagedItems.map(p=>{const utr=p.note?.match(/UTR:\s*([A-Za-z0-9_-]+)/i)?.[1]||'';const req=(utr&&reqByUtr.get(utr))||reqByLead.get(p.leadId)||null;return <Tr key={p.id} onClick={()=>openLead(p.leadId)}><Td><span onMouseEnter={preloadLeadDetail} onTouchStart={preloadLeadDetail}><Lnk onClick={()=>openLead(p.leadId)}>{lead(p.leadId)?.name||'?'}</Lnk></span></Td><Td><b className="text-success">{inr(p.amount)}</b></Td><Td><span className="badge badge-soft-success">Approved</span></Td><Td>{utr?<button type="button" className="btn btn-link btn-sm p-0 fw-semibold text-primary text-decoration-underline" onClick={ev=>{ev.stopPropagation();setPayDetail({lead:lead(p.leadId),req,lp0:p,status:'Approved',utr,amount:p.amount})}}>{utr}</button>:<span className="text-muted">-</span>}</Td><Td><span className="badge badge-soft-info">{p.method}</span></Td><Td>{new Date(p.at).toLocaleString('en-IN')}</Td></Tr>})}</DataTable><PaginationBar page={payPg.page} totalPages={payPg.totalPages} total={payPg.total} pageSize={payPg.pageSize} onPage={payPg.setPage} onPageSize={payPg.setPageSize}/></div></div>}
  <PaymentDetailModal detail={payDetail} onClose={()=>setPayDetail(null)} onOpenLead={openLead}/>
  {nw&&<EstimateModal leads={crm.leads} crm={crm} onClose={()=>setNw(false)}/>}
  {edLead&&<EstimateModal lead={edLead} crm={crm} onClose={()=>setEdLead(null)}/>}
  {ask&&<SendDocModal doc={ask.doc} lead={ask.lead} crm={crm} onClose={()=>setAsk(null)} onSent={to=>setMsg(`${ask.doc.type} PDF sent to ${to} & WhatsApp opened`)}/>}
  {prv&&<DocPreview doc={prv.doc} lead={prv.lead} crm={crm} onClose={()=>setPrv(null)}/>}
 </>}
