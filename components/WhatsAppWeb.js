'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {Avatar} from './ui';
import WhatsAppIcon from './WhatsAppIcon';

const when=a=>a?new Date(a).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',hour12:true}):'';
const dayOf=a=>a?new Date(a).toLocaleDateString('en-IN',{day:'2-digit',month:'2-digit',year:'numeric'}):'';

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

 const act=async(action,extra)=>{setEr('');setBz(true);if(await run(()=>crm.api('/wa-web/session',{method:'POST',body:{action,...extra}}))){await loadSes()}setBz(false)};
 const openChat=c=>{setSel(c);if(c?.unread)setChats(prev=>prev.map(x=>x.id===c.id?{...x,unread:0}:x))};
 const send=async()=>{if(!txt.trim()||bz)return;setEr('');setBz(true);if(await run(()=>crm.api('/wa-web/messages',{method:'POST',body:{chatId:sel.id,text:txt}}))){setTxt('');await loadMsgs()}setBz(false)};

 const ql=q.trim().toLowerCase(),base=tab==='contacts'?contacts:tab==='unread'?chats.filter(c=>c.unread>0):chats,list=base.filter(c=>!ql||(c.name+' '+c.id).toLowerCase().includes(ql));
 const unreadChats=chats.filter(c=>c.unread>0).length;
 const phoneOf=id=>id?String(id).split('@')[0]:'';

 return <>
  {er&&<div className="alert alert-warning d-flex justify-content-between m-2">{er}<button className="btn btn-sm border-0" onClick={()=>setEr('')} aria-label="Close"><i className="ti ti-x"/></button></div>}
  {!ses?<div className="p-4 text-muted">Checking connection…</div>
  :!ses.configured?<div className="p-4">WhatsApp Web is not set up yet. Deploy the WAHA server on Render (see render.yaml), then add WAHA_URL and WAHA_API_KEY to your environment variables and redeploy.</div>
  :!on?<div className="d-flex flex-column justify-content-center align-items-center text-center p-4" style={{minHeight:'calc(100vh - 70px)',background:'#fff'}}>
    <WhatsAppIcon style={{width:52,height:52,marginBottom:12}}/>
    <h5>Link your WhatsApp</h5>
    <p className="text-muted">On your phone, open WhatsApp → Linked devices → Link a device, then scan the QR code.</p>
    {ses.status==='SCAN_QR_CODE'&&ses.qr?<img src={ses.qr} alt="WhatsApp login QR code" width={264} height={264} style={{background:'#fff',padding:8,borderRadius:8,border:'1px solid #e9edef'}}/>
    :ses.status==='STARTING'||ses.status==='SCAN_QR_CODE'?<p className="mb-0">Preparing QR code…</p>
    :<button className="btn btn-primary" disabled={bz} onClick={()=>act('start')}>Show QR code</button>}
   </div>
  :<div className="wa-wrap wa-web-full mb-0">
    <div className="wa-list">
     <div className="wa-side-top">
      <div className="wa-web-brand">
       <div className="d-flex align-items-center gap-2"><WhatsAppIcon style={{width:22,height:22}}/><span className="wa-web-title">Chats</span></div>
       <small className="wa-web-sub text-truncate">{ses.me?.phone?'+'+ses.me.phone:ses.me?.name||'Connected'}</small>
      </div>
      <div className="wa-search-box mb-2"><i className="ti ti-search"/><input placeholder="Search or start a new chat" value={q} onChange={e=>setQ(e.target.value)}/></div>
      <div className="wa-pills">{[['chats','All'],['unread',unreadChats?`Unread (${unreadChats})`:'Unread'],['contacts','Contacts']].map(([k,l])=><button key={k} type="button" className={'wa-pill'+(tab===k?' active':'')} onClick={()=>setTab(k)}>{l}</button>)}</div>
     </div>
     <div className="wa-scroll">
      {list.map(c=><div key={c.id} className={'wa-item'+(sel?.id===c.id?' active':'')} role="button" tabIndex={0} onClick={()=>openChat(c)} onKeyDown={e=>e.key==='Enter'&&openChat(c)}>
        <Avatar n={c.name}/><div className="wa-t"><div className="wa-item-top"><span className="wa-item-name text-truncate">{c.name}</span>{c.at?<span className={'wa-time'+(c.unread>0?' unread':'')}>{when(c.at)}</span>:null}</div><div className="wa-item-bottom"><span className={'wa-item-sub text-truncate'+(c.unread>0?' unread':'')}>{tab==='contacts'?phoneOf(c.id):c.last}</span>{c.unread>0&&<span className="wa-unread-badge">{c.unread}</span>}</div></div>
       </div>)}
      {!list.length&&<div className="p-4 wa-web-sub text-center">No chats yet.</div>}
     </div>
    </div>
    <div className="wa-chat">
     {!sel?<div className="wa-empty">
       <WhatsAppIcon style={{width:56,height:56,marginBottom:14,opacity:0.85}}/>
       <h5 className="wa-web-title mb-1">WhatsApp Web</h5>
       <p className="wa-web-sub mb-0">Select a chat from the left to read and send messages.</p>
      </div>:<>
      <div className="wa-head d-flex align-items-center justify-content-between gap-2">
       <div className="d-flex align-items-center gap-2 min-width-0">
        <Avatar n={sel.name}/>
        <div className="min-width-0">
         <div className="wa-head-name text-truncate">{sel.name}</div>
         <small className="wa-web-sub d-block text-truncate">+{phoneOf(sel.id)}</small>
        </div>
       </div>
       <button type="button" className="btn btn-sm border-0 wa-web-iconbtn" onClick={loadMsgs} title="Refresh chat" aria-label="Refresh chat"><i className="ti ti-refresh"/></button>
      </div>
      <div className="wa-msgs">
       {msgs.map((m,idx)=>{const d=dayOf(m.at),prev=idx>0?dayOf(msgs[idx-1].at):'';return <div key={m.id} className="d-flex flex-column">
         {d&&d!==prev&&<div className="wa-day-pill">{d}</div>}
         <div className={'wa-msg'+(m.out?' out':'')}><span>{m.body}</span><div className="wa-msg-meta"><span>{when(m.at)}</span>{m.out&&<i className="ti ti-checks wa-tick"/>}</div></div>
        </div>})}
       <div ref={end}/>
      </div>
      <div className="wa-send d-flex align-items-center gap-2">
       <input className="form-control wa-input" placeholder="Type a message" value={txt} onChange={e=>setTxt(e.target.value)} onKeyDown={e=>e.key==='Enter'&&send()}/>
       <button className="btn wa-send-btn" disabled={bz} onClick={send} aria-label="Send"><i className="ti ti-send"/></button>
      </div>
     </>}
    </div>
   </div>}
 </>}
