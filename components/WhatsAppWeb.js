'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {PageHead,Empty,Avatar,Btn} from './ui';

const when=a=>a?new Date(a).toLocaleString('en-IN',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):'';

export default function WhatsAppWeb({crm}){
 const [ses,setSes]=useState(null),[tab,setTab]=useState('chats'),[chats,setChats]=useState([]),[contacts,setContacts]=useState([]),
  [sel,setSel]=useState(null),[msgs,setMsgs]=useState([]),[q,setQ]=useState(''),[txt,setTxt]=useState(''),[er,setEr]=useState(''),[bz,setBz]=useState(false),
  end=useRef(null),selId=useRef(null);
 const on=ses?.status==='WORKING';
 selId.current=sel?.id;
 const run=useCallback(async(fn)=>{try{await fn();return true}catch(e){setEr(e.msg||'Something went wrong');return false}},[]);
 const loadSes=useCallback(()=>run(async()=>setSes(await crm.api('/wa-web/session'))),[run]);
 const loadChats=useCallback(()=>run(async()=>setChats((await crm.api('/wa-web/chats')).chats||[])),[run]);
 const loadMsgs=useCallback(()=>run(async()=>{const id=selId.current;if(!id)return;const r=await crm.api('/wa-web/messages?chatId='+encodeURIComponent(id));if(selId.current===id)setMsgs(r.messages||[])}),[run]);

 useEffect(()=>{loadSes();const t=setInterval(loadSes,on?20000:4000);return()=>clearInterval(t)},[loadSes,on]);
 useEffect(()=>{if(!on)return;loadChats();const t=setInterval(loadChats,10000);return()=>clearInterval(t)},[loadChats,on]);
 useEffect(()=>{if(on&&tab==='contacts')run(async()=>setContacts((await crm.api('/wa-web/chats?type=contacts')).contacts||[]))},[on,tab,run]);
 useEffect(()=>{setMsgs([]);if(!on||!sel?.id)return;loadMsgs();const t=setInterval(loadMsgs,5000);return()=>clearInterval(t)},[sel?.id,on,loadMsgs]);
 useEffect(()=>{end.current?.scrollIntoView?.({block:'nearest'})},[msgs.length]);

 const act=async(action,extra)=>{setEr('');setBz(true);if(await run(()=>crm.api('/wa-web/session',{method:'POST',body:{action,...extra}}))){if(action==='logout'){setSel(null);setChats([]);setContacts([])}await loadSes()}setBz(false)};
 const send=async()=>{if(!txt.trim()||bz)return;setEr('');setBz(true);if(await run(()=>crm.api('/wa-web/messages',{method:'POST',body:{chatId:sel.id,text:txt}}))){setTxt('');await loadMsgs()}setBz(false)};

 const ql=q.trim().toLowerCase(),list=(tab==='chats'?chats:contacts).filter(c=>!ql||(c.name+' '+c.id).toLowerCase().includes(ql));

 return <>
  <PageHead title="WhatsApp Web" count={on?chats.length:undefined}>
   {on&&<Btn i="logout" onClick={()=>window.confirm('Disconnect this WhatsApp account?')&&act('logout')}>Disconnect</Btn>}
  </PageHead>
  {er&&<div className="alert alert-warning d-flex justify-content-between">{er}<button className="btn btn-sm border-0" onClick={()=>setEr('')} aria-label="Close"><i className="ti ti-x"/></button></div>}
  {crm.isAdmin&&<div className="card card-body mb-3 py-2 d-flex flex-row justify-content-between align-items-center gap-2 flex-wrap">
    <small className="text-muted">WhatsApp server runs on Render. On the free plan it can restart or pause. To pay, add a card on Render and switch the service to Starter.</small>
    <a className="btn btn-primary btn-sm" href="https://dashboard.render.com/billing" target="_blank" rel="noopener noreferrer"><i className="ti ti-credit-card me-1"/>Recharge / upgrade</a>
   </div>}
  {on&&<div className="card card-body mb-3 py-2">
    <div className="form-check form-switch mb-0"><input className="form-check-input" type="checkbox" role="switch" id="waweb-ai" checked={!!ses.ai} disabled={bz} onChange={e=>act('ai',{on:e.target.checked})}/><label className="form-check-label" htmlFor="waweb-ai">AI auto-reply for my leads</label></div>
    <small className="text-muted">Messages new leads assigned to you and answers their replies. Other contacts and groups are never answered. If you reply yourself, AI stops for that lead.</small>
    {ses.ai&&ses.metaError&&<small className="text-danger">Meta lead fetch failed: {ses.metaError}</small>}
   </div>}
  {!ses?<div className="card card-body text-muted">Checking connection…</div>
  :!ses.configured?<div className="card card-body">WhatsApp Web is not set up yet. Deploy the WAHA server on Render (see render.yaml), then add WAHA_URL and WAHA_API_KEY to your environment variables and redeploy.</div>
  :!on?<div className="card card-body text-center align-items-center">
    <h5>Link your WhatsApp</h5>
    <p className="text-muted">On your phone, open WhatsApp → Linked devices → Link a device, then scan the QR code.</p>
    {ses.status==='SCAN_QR_CODE'&&ses.qr?<img src={ses.qr} alt="WhatsApp login QR code" width={264} height={264} style={{background:'#fff',padding:8}}/>
    :ses.status==='STARTING'||ses.status==='SCAN_QR_CODE'?<p className="mb-0">Preparing QR code…</p>
    :<button className="btn btn-primary" disabled={bz} onClick={()=>act('start')}>Show QR code</button>}
   </div>
  :<div className="wa-wrap card mb-0">
    <div className="wa-list">
     <div className="wa-side-top">
      <small className="text-muted d-block mb-2">Connected: {ses.me?.name} {ses.me?.phone&&'+'+ses.me.phone}</small>
      <div className="wa-search-box mb-2"><i className="ti ti-search text-muted"/><input placeholder="Search" value={q} onChange={e=>setQ(e.target.value)}/></div>
      <div className="wa-pills">{[['chats','Chats'],['contacts','Contacts']].map(([k,l])=><button key={k} type="button" className={'wa-pill'+(tab===k?' active':'')} onClick={()=>setTab(k)}>{l}</button>)}</div>
     </div>
     <div className="wa-scroll">
      {list.map(c=><div key={c.id} className={'wa-item'+(sel?.id===c.id?' active':'')} role="button" tabIndex={0} onClick={()=>setSel(c)} onKeyDown={e=>e.key==='Enter'&&setSel(c)}>
        <Avatar n={c.name}/><div className="wa-t"><div className="fw-semibold text-truncate">{c.name}</div><small className="text-muted d-block text-truncate">{tab==='chats'?c.last:c.id.split('@')[0]}</small></div>
        {c.at?<span className="wa-time">{when(c.at)}</span>:null}</div>)}
      {!list.length&&<div className="p-3 text-muted text-center">Nothing here yet. The first sync can take a few minutes.</div>}
     </div>
    </div>
    <div className="wa-chat">
     {!sel?<div className="wa-empty"><Empty>Select a chat to read messages</Empty></div>:<>
      <div className="wa-head fw-semibold">{sel.name}</div>
      <div className="wa-msgs">{msgs.map(m=><div key={m.id} className={'wa-msg'+(m.out?' out':'')}>{m.body}<div className="wa-msg-meta">{when(m.at)}</div></div>)}<div ref={end}/></div>
      <div className="wa-send d-flex gap-2"><input className="form-control wa-input" placeholder="Type a message" value={txt} onChange={e=>setTxt(e.target.value)} onKeyDown={e=>e.key==='Enter'&&send()}/><button className="btn btn-primary wa-send-btn" disabled={bz} onClick={send} aria-label="Send"><i className="ti ti-send"/></button></div>
     </>}
    </div>
   </div>}
 </>}
