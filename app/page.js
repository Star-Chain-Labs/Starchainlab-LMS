'use client';
import {useEffect,useState} from 'react';
import dynamic from 'next/dynamic';
import {usePathname} from 'next/navigation';
import {useCRM,USE_API,day,last10} from '../lib/store';
import {readCrmDrag,clearCrmDrag} from '../lib/drag';
import {toast} from '../lib/toast';
import {preloadPage,preloadLeadDetail,preloadCorePages} from '../lib/preload';
import {PageSkeleton,Avatar} from '../components/ui';
import Bell from '../components/Bell';
import WhatsAppIcon from '../components/WhatsAppIcon';
import HeaderSearch from '../components/HeaderSearch';
import ProfileMenu from '../components/ProfileMenu';
import Toaster from '../components/Toast';
import {installUiSounds,playSidebar,playResize,playReveal} from '../lib/sound';

const Skel=()=><PageSkeleton/>;
const retry=(fn,n=2)=>fn().catch(e=>n>0?new Promise(r=>setTimeout(r,250)).then(()=>retry(fn,n-1)):Promise.reject(e));
const Dashboard=dynamic(()=>retry(()=>import('../components/Dashboard')),{loading:Skel});
const Leads=dynamic(()=>retry(()=>import('../components/Leads')),{loading:Skel});
const Pipeline=dynamic(()=>retry(()=>import('../components/Pipeline')),{loading:Skel});
const LeadDetail=dynamic(()=>retry(()=>import('../components/LeadDetail')),{loading:Skel});
const FollowUps=dynamic(()=>retry(()=>import('../components/FollowUps')),{loading:Skel});
const Calls=dynamic(()=>retry(()=>import('../components/Calls')),{loading:Skel});
const NumberTree=dynamic(()=>retry(()=>import('../components/NumberTree')),{loading:Skel});
const Billing=dynamic(()=>retry(()=>import('../components/Billing')),{loading:Skel});
const Quotations=dynamic(()=>retry(()=>import('../components/Quotations')),{loading:Skel});
const TeamNumbers=dynamic(()=>retry(()=>import('../components/TeamNumbers')),{loading:Skel});
// const WhatsApp=dynamic(()=>retry(()=>import('../components/WhatsApp')),{loading:Skel});
const WhatsAppWeb=dynamic(()=>retry(()=>import('../components/WhatsAppWeb')),{loading:Skel});
const Gmail=dynamic(()=>retry(()=>import('../components/Gmail')),{loading:Skel});
const AdReport=dynamic(()=>retry(()=>import('../components/AdReport')),{loading:Skel});
const Integrations=dynamic(()=>retry(()=>import('../components/Integrations')),{loading:Skel});
const Trash=dynamic(()=>retry(()=>import('../components/Trash')),{loading:Skel});
const Login=dynamic(()=>retry(()=>import('../components/Login')),{loading:Skel});
const CallBar=dynamic(()=>retry(()=>import('../components/CallBar')),{ssr:false});
const EstimateModal=dynamic(()=>retry(()=>import('../components/Modals').then(m=>({default:m.EstimateModal}))),{ssr:false});
const ActModal=dynamic(()=>retry(()=>import('../components/Modals').then(m=>({default:m.ActModal}))),{ssr:false});
const NAV=[['dashboard','Dashboard','dashboard'],['leads','Leads','chart-arcs'],/* ['inbox','WhatsApp Inbox','brand-whatsapp'], */['waweb','WhatsApp Web','brand-whatsapp'],['gmail','Gmail','mail'],['pipeline','Pipeline','timeline-event-exclamation'],['follow','Follow-ups','calendar-time'],['calls','Calls','phone-call'],['tree','Number Tree','hierarchy'],['billing','Billing','file-invoice'],['quotations','Quotations','file-report'],['adreport','Ad Report','chart-bar'],['users','Team & Numbers','user-shield'],['integrations','Integrations','settings'],['trash','Trash','trash']];
const V={dashboard:Dashboard,leads:Leads,pipeline:Pipeline,follow:FollowUps,calls:Calls,tree:NumberTree,billing:Billing,quotations:Quotations,users:TeamNumbers,/* inbox:WhatsApp, */waweb:WhatsAppWeb,gmail:Gmail,adreport:AdReport,integrations:Integrations,trash:Trash};
const SLUG={dashboard:'dashboard',leads:'leads',/* inbox:'whatsapp-inbox', */waweb:'whatsapp-web',gmail:'gmail',pipeline:'pipeline',follow:'follow-ups',calls:'calls',tree:'number-tree',billing:'billing',quotations:'quotations',adreport:'ad-report',users:'team-numbers',integrations:'integrations',trash:'trash'};
const BY_SLUG=Object.fromEntries(Object.entries(SLUG).map(([k,v])=>[v,k]));
const parsePath=p=>{const s=String(p||'/').replace(/^\/+|\/+$/g,'').split('/').filter(Boolean);if(!s.length)return{pg:'dashboard',lid:null};if(s[0]==='leads'&&s[1])return{pg:'leads',lid:s[1]};return{pg:BY_SLUG[s[0]]||'dashboard',lid:null}};
export default function Page(){
 const path=usePathname(),init=parsePath(path);
 const crm=useCRM(),[pg,setPg]=useState(init.pg),[nav,setNav]=useState(false),[lid,setLid]=useState(init.lid),[flt,setFlt]=useState({}),[sideW,setSideW]=useState(252),[resizing,setResizing]=useState(false),[tip,setTip]=useState(null),[dragOver,setDragOver]=useState(null),[dropEst,setDropEst]=useState(null),[dropAct,setDropAct]=useState(null);
 useEffect(()=>{try{const w=Number(localStorage.getItem('crm_side_w'));if(w>=72&&w<=340)setSideW(w<135?72:w)}catch{}},[]);
 useEffect(()=>{const sync=()=>{const x=parsePath(window.location.pathname);setPg(x.pg);setLid(x.lid)};window.addEventListener('popstate',sync);return()=>window.removeEventListener('popstate',sync)},[]);
 useEffect(()=>installUiSounds(),[]);
 useEffect(()=>{if(!crm.loading&&!crm.needLogin)playReveal()},[pg,lid,crm.loading,crm.needLogin]);
 useEffect(()=>{preloadPage(init.pg)},[]);
 useEffect(()=>{if(!crm.loading&&!crm.needLogin)return preloadCorePages(undefined,crm.api)},[crm.loading,crm.needLogin]);
 useEffect(()=>{if(!nav)return;const k=e=>{if(e.key==='Escape'||e.key==='Esc'||e.keyCode===27)setNav(false)};document.addEventListener('keydown',k,true);return()=>document.removeEventListener('keydown',k,true)},[nav]);
 const pushUrl=u=>{if(typeof window!=='undefined'&&window.location.pathname!==u)window.history.pushState(null,'',u)};
 useEffect(()=>{
  if(crm.loading||crm.needLogin)return;
  try{
   const saved=localStorage.getItem('crm_last_path');
   if(saved&&saved!=='/'&&window.location.pathname==='/'){
    localStorage.removeItem('crm_last_path');
    const x=parsePath(saved);setPg(x.pg);setLid(x.lid);
    window.history.replaceState(null,'',saved);
   }
  }catch{}
 },[crm.loading,crm.needLogin]);
 const go=(p,f={})=>{setPg(p);setFlt(f);setLid(null);setNav(false);pushUrl('/'+(SLUG[p]||'dashboard'));if(USE_API&&p==='calls')crm.refresh?.()};
 useEffect(()=>{const h=e=>{const d=e.detail||{};go('waweb',{waPhone:d.phone||'',waName:d.name||'',waText:d.text||''})};window.addEventListener('crm-open-wa',h);return()=>window.removeEventListener('crm-open-wa',h)},[]);
 if(crm.loading)return <><Toaster/><div className="crm-login crm-boot" style={{minHeight:'100dvh',width:'100%',display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',gap:14,padding:24,textAlign:'center'}}><img src="/logo.png" alt="StarChain Labs" className="crm-login-logo"/><div className="spin"/><small className="text-muted fw-medium">Loading…</small></div></>;
 if(crm.needLogin)return <><Toaster/><Login crm={crm}/></>;
 const adm=crm.isAdmin,menu=NAV.filter(n=>adm||!['users','adreport','integrations'].includes(n[0])).filter(n=>USE_API||!['users','inbox','adreport','integrations','waweb'].includes(n[0]));
 const curPg=menu.some(m=>m[0]===pg)?pg:'dashboard';
 const openLead=id=>{if(id)preloadLeadDetail();setLid(id);if(id)pushUrl('/leads/'+id);else pushUrl('/'+(SLUG[curPg]||'dashboard'))};
 const View=V[curPg];
 const collapsed=sideW<=120;
 const setWidth=(w,fromW=sideW)=>{const n=w<=120?72:Math.min(340,Math.max(121,Math.round(w)));setSideW(n);try{localStorage.setItem('crm_side_w',String(n))}catch{}if((fromW<=120)!==(n<=120))playSidebar(n>120);return n};
 const startResize=e=>{
  if(e.button&&e.button!==0)return;
  e.preventDefault();setResizing(true);setTip(null);
  const startW=sideW;let lastSndW=startW,lastSndT=0;
  const move=ev=>{const w=Math.min(340,Math.max(72,Math.round(ev.clientX)));setSideW(w);const t=performance.now();if(Math.abs(w-lastSndW)>=12&&t-lastSndT>=95){playResize(w>lastSndW);lastSndW=w;lastSndT=t}};
  const up=ev=>{
   window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up);
   setResizing(false);
   const x=Math.round(ev.clientX);
   if(startW<=120&&x>92&&x<=150){setWidth(215,startW);return}
   setWidth(x,startW);
  };
  window.addEventListener('pointermove',move);window.addEventListener('pointerup',up);window.addEventListener('pointercancel',up);
 };
 const showTip=(e,text)=>{if(!collapsed||window.innerWidth<992)return;const r=e.currentTarget.getBoundingClientRect();setTip({text,top:r.top+r.height/2})};
 const DROP_PAGES=new Set(['leads','waweb','gmail','pipeline','follow','calls','billing','quotations','trash']);
 const ensureDraggedLead=item=>{
  if(!item)return null;
  const p10=last10(item.phone||'');
  const found=(crm.leads||[]).find(x=>(item.leadId&&x.id===item.leadId)||(p10.length===10&&last10(x.phone)===p10));
  if(found)return{lead:found,created:false};
  if(p10.length!==10)return null;
  const created=crm.addLead?.({name:item.name||p10,phone:p10,email:item.email||'',source:item.source||'WhatsApp',value:0,follow:day(1)});
  return created?{lead:created,created:true}:null;
 };
 const onDropSidebar=(e,k)=>{
  e.preventDefault();setDragOver(null);
  const item=readCrmDrag(e);clearCrmDrag();
  if(!item||!DROP_PAGES.has(k))return;
  if(k==='waweb'){
   if(!item.phone){toast.error('Phone number missing for WhatsApp');return}
   go('waweb',{waPhone:item.phone,waName:item.name});
   toast.success(`Opening WhatsApp for ${item.name||item.phone}`);
   return;
  }
  if(k==='gmail'){
   go('gmail',item.email?{composeTo:item.email,composeName:item.name}:{});
   return;
  }
  const res=ensureDraggedLead(item);
  if(!res?.lead){toast.error('Valid 10-digit phone number required');return}
  const {lead:L,created}=res;
  if(created)toast.success(`Added to Leads: ${L.name}`);
  if(k==='leads'){if(!created)openLead(L.id);return}
  if(k==='quotations'){go('quotations',{quotLeadId:L.id});return}
  if(k==='billing'){setDropEst(L);return}
  if(k==='follow'){setDropAct(L);return}
  if(k==='pipeline'){go('pipeline');return}
  if(k==='calls'){crm.startCall?.(L);go('calls');return}
  if(k==='trash'){
   if(created)return;
   if(window.confirm(`Move lead "${L.name}" to Trash?`))crm.delLead?.(L.id);
  }
 };
 const doLogout=()=>{if(!crm.pending||window.confirm(crm.pending+' change(s) have not been saved to the server yet. Logging out will discard them. Are you sure you want to log out?')){try{localStorage.setItem('crm_last_path',window.location.pathname)}catch{}crm.logout()}};
 return <div className={'main-wrapper'+(resizing?' resizing':'')+(curPg==='waweb'&&!lid?' waweb-page':'')+(curPg==='gmail'&&!lid?' gmail-page':'')} style={{'--sidenav-width':sideW+'px'}}>
  <Toaster/>
  <header className="navbar-header"><div className="page-container topbar-menu"><div className="d-flex align-items-center gap-2 flex-shrink-0"><button className="btn topbar-link d-lg-none" onClick={()=>setNav(true)} aria-label="Menu"><i className="ti ti-menu-deep fs-20"/></button><img src="/logo.png" alt="StarChain Labs" className="crm-header-logo d-lg-none"/></div>
   <HeaderSearch crm={crm} openLead={openLead} go={go}/>
   <div className="d-flex align-items-center gap-2 flex-shrink-0">{crm.busy&&<small className="text-muted">Syncing…</small>}{USE_API&&<Bell crm={crm} openLead={openLead}/>}<ProfileMenu crm={crm} go={go} onLogout={doLogout} useApi={USE_API}/></div></div></header>
  <div className={'sidebar'+(nav?' open':'')+(collapsed?' collapsed':'')} id="sidebar"><div className="sidebar-logo"><a className="logo logo-normal"><img src="/logo.png" alt="StarChain Labs" className="crm-sidebar-logo"/></a><button className="sidebar-close border-0 bg-transparent p-0 d-lg-none" onClick={()=>setNav(false)} aria-label="Close"><i className="ti ti-x"/></button></div>
   <div className="sidebar-inner"><div id="sidebar-menu" className="sidebar-menu"><ul><li className="menu-title"><span>CRM</span></li><li><ul>{menu.map(([k,l,i])=><li key={k} className="submenu"><a className={(curPg===k&&!lid?'active':'')+(dragOver===k?' border border-danger':'')} style={dragOver===k?{background:'rgba(228,31,7,0.10)',outline:'2px dashed #e41f07',outlineOffset:'-2px',borderRadius:8}:undefined} onClick={()=>go(k)} onDragOver={e=>{if(!DROP_PAGES.has(k))return;e.preventDefault();if(dragOver!==k)setDragOver(k)}} onDragLeave={()=>{if(dragOver===k)setDragOver(null)}} onDrop={e=>onDropSidebar(e,k)} onMouseEnter={e=>{preloadPage(k,crm.api);showTip(e,l)}} onTouchStart={()=>preloadPage(k,crm.api)} onMouseLeave={()=>setTip(null)} onFocus={e=>{preloadPage(k,crm.api);showTip(e,l)}} onBlur={()=>setTip(null)} role="button" tabIndex={0} aria-label={l} onKeyDown={e=>e.key==='Enter'&&go(k)}><i className={k==='inbox'||k==='waweb'?'':'ti ti-'+i}>{(k==='inbox'||k==='waweb')&&<WhatsAppIcon/>}</i><span>{l}</span></a></li>)}</ul></li></ul></div></div>
   {crm.me&&<div className="crm-side-profile"><div onMouseEnter={e=>showTip(e,`${crm.me.name} (${crm.me.role})`)} onMouseLeave={()=>setTip(null)}><Avatar n={crm.me.name}/></div><div className="min-width-0 crm-side-user" style={{flex:1}}><div className="fw-semibold text-truncate fs-14">{crm.me.name}</div><small className="text-muted text-capitalize d-block">{crm.me.role}</small></div><button type="button" className="btn btn-sm btn-outline-light shadow flex-shrink-0" onClick={doLogout} onMouseEnter={e=>showTip(e,'Logout')} onMouseLeave={()=>setTip(null)} aria-label="Logout"><i className="ti ti-arrow-bar-to-left"/></button></div>}
   <div className="crm-side-resizer" onPointerDown={startResize} onDoubleClick={()=>setWidth(collapsed?252:72)} role="separator" aria-orientation="vertical" aria-label="Resize sidebar" title="Drag to resize · Double-click to collapse/expand"/>
   <button type="button" data-sound="none" className="crm-side-toggle" onClick={()=>setWidth(collapsed?252:72)} aria-label={collapsed?'Expand sidebar':'Collapse sidebar'} title={collapsed?'Expand sidebar':'Collapse sidebar'}><i className={'ti ti-chevron-'+(collapsed?'right':'left')}/></button></div>
  {collapsed&&tip&&<div className="crm-side-tip" style={{top:tip.top,left:sideW+10}}>{tip.text}</div>}
  {nav&&<div className="sidebar-overlay" onClick={()=>setNav(false)}/>}
  <div className="page-wrapper"><div className={'content'+((curPg==='waweb'||curPg==='gmail')&&!lid?' p-0':'')}>
   {crm.offline&&<div className="alert alert-warning d-flex justify-content-between align-items-center gap-2 flex-wrap"><span><i className="ti ti-alert-triangle me-1"/>Unable to connect to the server. Working with local data{crm.pending?` (${crm.pending} change(s) pending sync)`:''}. Will retry automatically.</span><button className="btn btn-sm btn-outline-light shadow flex-shrink-0" onClick={crm.retry}><i className="ti ti-refresh me-1"/>Retry</button></div>}
   {crm.err&&<div className="alert alert-warning d-flex justify-content-between align-items-center">{crm.err}<button className="btn btn-sm border-0" onClick={()=>crm.setErr('')} aria-label="Close"><i className="ti ti-x"/></button></div>}
   <div key={lid?'lead-'+lid:curPg} className="crm-page-enter">{lid?<LeadDetail crm={crm} id={lid} go={go} back={()=>openLead(null)}/>:<View crm={crm} openLead={openLead} go={go} filter={flt} initialLeadId={curPg==='quotations'?(flt?.quotLeadId||''):''} onConsumedLead={()=>setFlt({})} openNav={()=>setNav(true)}/>}</div></div></div>{dropEst&&<EstimateModal lead={dropEst} crm={crm} forceNew onClose={()=>setDropEst(null)}/>}{dropAct&&<ActModal leads={crm.leads} lead={dropAct} onClose={()=>setDropAct(null)} onSave={(...a)=>{crm.logAct(...a);setDropAct(null)}}/>}<CallBar crm={crm} openLead={openLead}/></div>}
