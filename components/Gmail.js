'use client';
import {useCallback,useEffect,useState} from 'react';
import {toast} from '../lib/toast';
import {Modal,Field,Btn} from './ui';

const FOLDERS=[
 ['INBOX','Inbox','inbox'],
 ['STARRED','Starred','star'],
 ['SENT','Sent','brand-telegram'],
 ['DRAFT','Drafts','file-text'],
 ['SPAM','Spam','alert-circle'],
 ['TRASH','Bin','trash'],
 ['ALL','All Mail','mail'],
];
const when=a=>a?new Date(a).toLocaleString('en-IN',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):'';
const senderName=f=>{const s=String(f||'').replace(/<[^>]+>/g,'').replace(/"/g,'').trim();return s||f||'Unknown'};
const decodeHtml=s=>String(s||'').replace(/&#39;/g,"'").replace(/&quot;/g,'"').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>');

export default function Gmail({crm,openNav}){
 const [st,setSt]=useState(null),[folder,setFolder]=useState('INBOX'),[q,setQ]=useState(''),[search,setSearch]=useState(''),
  [msgs,setMsgs]=useState([]),[nextTok,setNextTok]=useState(''),[tokStack,setTokStack]=useState([]),[curTok,setCurTok]=useState(''),
  [sel,setSel]=useState(null),[selMail,setSelMail]=useState(null),[picked,setPicked]=useState([]),[comp,setComp]=useState(null),
  [profOpen,setProfOpen]=useState(false),[discModal,setDiscModal]=useState(false),[bz,setBz]=useState(false),[ld,setLd]=useState(false);

 const loadStatus=useCallback(async()=>{try{setSt(await crm.api('/gmail/messages?action=status'))}catch{setSt({configured:false,connected:false})}},[]);
 const loadList=useCallback(async(f=folder,sq=search,pt=curTok)=>{
  setLd(true);
  try{
   const r=await crm.api(`/gmail/messages?folder=${encodeURIComponent(f)}&q=${encodeURIComponent(sq)}&pageToken=${encodeURIComponent(pt)}`);
   setMsgs(r.messages||[]);setNextTok(r.nextPageToken||'');setPicked([]);
  }catch(e){toast.error(e.msg||'Failed to load emails')}
  setLd(false);
 },[folder,search,curTok]);

 useEffect(()=>{loadStatus()},[loadStatus]);
 useEffect(()=>{if(st?.connected)loadList()},[st?.connected,loadList]);
 useEffect(()=>{
  const k=e=>{if((e.key==='Escape'||e.keyCode===27)&&!comp&&!discModal){if(profOpen){setProfOpen(false);return}if(sel){setSel(null);setSelMail(null)}}};
  document.addEventListener('keydown',k);return()=>document.removeEventListener('keydown',k);
 },[comp,discModal,profOpen,sel]);

 const openMail=async m=>{
  setSel(m);setSelMail(null);
  try{
   const d=await crm.api('/gmail/messages?id='+encodeURIComponent(m.id));
   setSelMail(d);
   if(m.unread){
    await crm.api('/gmail/messages',{method:'POST',body:{action:'modify',ids:[m.id],op:'read'}}).catch(()=>{});
    setMsgs(prev=>prev.map(x=>x.id===m.id?{...x,unread:false}:x));
   }
  }catch(e){toast.error(e.msg||'Failed to open email')}
 };

 const modify=async(ids,op)=>{
  if(!ids.length)return;
  setBz(true);
  try{
   await crm.api('/gmail/messages',{method:'POST',body:{action:'modify',ids,op}});
   toast.success('Updated');
   if(sel&&ids.includes(sel.id)&&['trash','untrash','delete','archive'].includes(op)){setSel(null);setSelMail(null)}
   await loadList();
  }catch(e){toast.error(e.msg||'Action failed')}
  setBz(false);
 };

 const sendCompose=async(draft=false)=>{
  if(!comp)return;
  setBz(draft?'draft':'send');
  try{
   await crm.api('/gmail/messages',{method:'POST',body:{action:draft?'draft':'send',...comp}});
   toast.success(draft?'Saved to Drafts':'Email sent!');
   setComp(null);
   setBz(false);
   loadList();
  }catch(e){toast.error(e.msg||'Failed to send');setBz(false)}
 };

 const doDisconnect=async()=>{
  setBz(true);
  try{
   await crm.api('/gmail/messages',{method:'POST',body:{action:'disconnect'}});
   setDiscModal(false);setProfOpen(false);setSel(null);setSelMail(null);
   toast.success('Gmail disconnected');
   await loadStatus();
  }catch(e){toast.error(e.msg||'Failed to disconnect')}
  setBz(false);
 };

 if(!st)return <div style={{display:'grid',placeItems:'center',minHeight:'calc(100dvh - 70px)',width:'100%',background:'#fff',padding:24,textAlign:'center'}}><div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:10}}><div className="spin"/><span className="text-muted">Checking Gmail connection…</span></div></div>;
 if(!st.configured)return <div style={{display:'flex',flexDirection:'column',justifyContent:'center',alignItems:'center',textAlign:'center',gap:12,minHeight:'100dvh',width:'100%',padding:24,background:'#fff'}}>
  <i className="ti ti-mail-off fs-1 text-muted"/>
  <h5 className="mb-0">Gmail OAuth Not Configured</h5>
  <p className="text-muted mb-0" style={{maxWidth:460}}>Add <code>GOOGLE_OAUTH_CLIENT_ID</code> and <code>GOOGLE_OAUTH_CLIENT_SECRET</code> to your environment variables (with redirect URI <code>{typeof window!=='undefined'?window.location.origin:''}/api/gmail/callback</code>) to connect Gmail.</p>
 </div>;
 if(!st.connected)return <div style={{display:'flex',flexDirection:'column',justifyContent:'center',alignItems:'center',textAlign:'center',gap:12,minHeight:'100dvh',width:'100%',padding:24,background:'#fff'}}>
  <svg width="52" height="52" viewBox="0 0 24 24"><path fill="#EA4335" d="M24 5.457v13.909c0 .904-.732 1.636-1.636 1.636h-3.819V11.73L12 16.64l-6.545-4.91v9.273H1.636A1.636 1.636 0 0 1 0 19.366V5.457c0-2.023 2.309-3.178 3.927-1.964L5.455 4.64 12 9.548l6.545-4.91 1.528-1.145C21.69 2.28 24 3.434 24 5.457z"/></svg>
  <h5 className="mb-0">Connect Your Gmail</h5>
  <p className="text-muted mb-1" style={{maxWidth:380}}>Read Inbox, Starred, Sent, Drafts, Spam, Bin, and compose or reply directly inside CRM.</p>
  <a href="/api/gmail/auth?mode=connect" className="btn btn-primary"><i className="ti ti-mail me-1"/>Connect Gmail Account</a>
 </div>;

 const initials=(st.name||st.email||'G').slice(0,2).toUpperCase();

 return <div className="gmail-shell" onClick={()=>profOpen&&setProfOpen(false)}>
  <header className="gmail-top">
   <div className="gmail-brand">
    {openNav&&<button type="button" className="btn btn-sm border-0 p-1 d-lg-none" onClick={openNav} aria-label="Menu"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg></button>}
    <svg width="26" height="26" viewBox="0 0 24 24"><path fill="#EA4335" d="M24 5.457v13.909c0 .904-.732 1.636-1.636 1.636h-3.819V11.73L12 16.64l-6.545-4.91v9.273H1.636A1.636 1.636 0 0 1 0 19.366V5.457c0-2.023 2.309-3.178 3.927-1.964L5.455 4.64 12 9.548l6.545-4.91 1.528-1.145C21.69 2.28 24 3.434 24 5.457z"/></svg>
    <span className="fw-semibold fs-18 d-none d-sm-inline" style={{color:'#3c4043'}}>Gmail</span>
   </div>
   <form className="gmail-search" onSubmit={e=>{e.preventDefault();setCurTok('');setTokStack([]);setSearch(q)}}>
    <i className="ti ti-search text-muted"/>
    <input placeholder="Search mail (from:, subject, keywords)..." value={q} onChange={e=>setQ(e.target.value)}/>
    {q&&<button type="button" className="btn btn-sm border-0 p-0" onClick={()=>{setQ('');setSearch('')}} aria-label="Clear"><i className="ti ti-x"/></button>}
   </form>
   <div className="d-flex align-items-center gap-2 flex-shrink-0">
    <button type="button" className="btn btn-sm border-0 p-2 rounded-circle" onClick={()=>loadList()} title="Refresh" aria-label="Refresh"><i className="ti ti-refresh fs-18"/></button>
    <button type="button" className="gmail-avatar-btn" onClick={e=>{e.stopPropagation();setProfOpen(o=>!o)}} title={st.email} aria-label="Google Account">
     {st.pic?<img src={st.pic} alt={st.name||st.email}/>:initials}
    </button>
   </div>
  </header>

  {profOpen&&<div className="gmail-prof-pop" onClick={e=>e.stopPropagation()}>
   <div className="d-flex align-items-center gap-3 mb-3">
    <div className="gmail-avatar-btn" style={{width:48,height:48,fontSize:16}}>{st.pic?<img src={st.pic} alt={st.name||st.email}/>:initials}</div>
    <div className="min-width-0">
     {st.name&&<div className="fw-semibold text-truncate">{st.name}</div>}
     <small className="text-muted d-block text-truncate">{st.email}</small>
    </div>
   </div>
   <button type="button" className="btn btn-sm btn-outline-danger w-100" style={{border:'1px solid #dc2626',color:'#dc2626'}} onClick={()=>{setProfOpen(false);setDiscModal(true)}}><i className="ti ti-logout me-1"/>Disconnect Gmail</button>
  </div>}

  <div className="gmail-wrap">
   <aside className="gmail-side">
    <div>
     <button type="button" className="gmail-compose" onClick={()=>setComp({to:'',cc:'',subject:'',body:''})}><i className="ti ti-pencil fs-18"/><span>Compose</span></button>
     <div className="gmail-folders">
      {FOLDERS.map(([k,l,i])=><button key={k} type="button" className={'gmail-folder'+(folder===k?' active':'')} onClick={()=>{setFolder(k);setCurTok('');setTokStack([]);setSel(null);setSelMail(null)}}><i className={'ti ti-'+i}/><span>{l}</span></button>)}
     </div>
    </div>
    <div className="gmail-side-foot">
     <small className="text-muted d-block text-truncate mb-2">{st.email}</small>
     <button type="button" className="btn btn-sm btn-outline-danger w-100" style={{border:'1px solid #dc2626',color:'#dc2626',whiteSpace:'nowrap'}} onClick={()=>setDiscModal(true)}><i className="ti ti-logout me-1"/>Disconnect</button>
    </div>
   </aside>

   <section className="gmail-main">
    <div className="gmail-bar">
     <div className="d-flex align-items-center gap-2">
      <span className="fw-semibold text-dark">{FOLDERS.find(f=>f[0]===folder)?.[1]||'Inbox'}</span>
      {picked.length>0&&<span className="badge badge-soft-primary">{picked.length} selected</span>}
     </div>
     <div className="d-flex align-items-center gap-1 flex-wrap">
      {picked.length>0&&<>
       <button type="button" className="btn btn-sm btn-outline-light text-dark" onClick={()=>modify(picked,'read')}>Mark Read</button>
       <button type="button" className="btn btn-sm btn-outline-light text-dark" onClick={()=>modify(picked,'archive')}>Archive</button>
       <button type="button" className="btn btn-sm btn-outline-danger" style={{border:'1px solid #dc2626',color:'#dc2626'}} onClick={()=>modify(picked,folder==='TRASH'?'delete':'trash')}>{folder==='TRASH'?'Delete Forever':'Bin'}</button>
      </>}
      <button type="button" className="btn btn-sm btn-outline-danger d-lg-none" style={{border:'1px solid #dc2626',color:'#dc2626'}} onClick={()=>setDiscModal(true)}>Disconnect</button>
     </div>
    </div>
    <div className="gmail-body">
     <div className={'gmail-list'+(sel?' has-sel':'')}>
      {ld&&<div className="p-4 text-muted text-center"><div className="spin mx-auto mb-2"/>Loading emails…</div>}
      {!ld&&!msgs.length&&<div className="p-4 text-muted text-center">No emails in this folder.</div>}
      {msgs.map(m=>{const chk=picked.includes(m.id);return <div key={m.id} className={'gmail-row'+(m.unread?' unread':'')+(sel?.id===m.id?' active':'')} onClick={()=>openMail(m)}>
        <input type="checkbox" className="form-check-input flex-shrink-0" checked={chk} onClick={e=>e.stopPropagation()} onChange={()=>setPicked(p=>chk?p.filter(x=>x!==m.id):[...p,m.id])}/>
        <button type="button" className="btn btn-sm border-0 p-0 flex-shrink-0" onClick={e=>{e.stopPropagation();modify([m.id],m.starred?'unstar':'star')}} aria-label="Star"><i className={'ti '+(m.starred?'ti-star-filled text-warning':'ti-star text-muted')}/></button>
        <div className="min-width-0 flex-1">
         <div className="d-flex justify-content-between gap-2"><span className="text-truncate">{senderName(m.from)}</span><small className="text-muted flex-shrink-0">{when(m.at)}</small></div>
         <div className="text-truncate">{decodeHtml(m.subject)}</div>
         <small className="text-muted text-truncate d-block">{decodeHtml(m.snippet)}</small>
        </div>
       </div>})}
      {(tokStack.length>0||nextTok)&&<div className="p-2 d-flex justify-content-between border-top"><button type="button" className="btn btn-sm btn-outline-light text-dark" disabled={!tokStack.length} onClick={()=>{const prev=tokStack[tokStack.length-1]||'';setTokStack(s=>s.slice(0,-1));setCurTok(prev)}}>Previous</button><button type="button" className="btn btn-sm btn-outline-light text-dark" disabled={!nextTok} onClick={()=>{setTokStack(s=>[...s,curTok]);setCurTok(nextTok)}}>Next</button></div>}
     </div>
     <div className={'gmail-read'+(sel?' open':'')}>
      {!sel?<div style={{display:'flex',flexDirection:'column',justifyContent:'center',alignItems:'center',height:'100%',color:'#64748b',padding:24,textAlign:'center'}}><i className="ti ti-mail-opened fs-1 mb-2"/><span>Select an email to read</span></div>
      :!selMail?<div className="p-4 text-muted text-center"><div className="spin mx-auto mb-2"/>Loading email…</div>
      :<div className="gmail-read-inner">
        <div className="gmail-read-head">
         <div className="gmail-read-actions">
          <button type="button" className="btn btn-sm btn-outline-light text-dark" onClick={()=>{setSel(null);setSelMail(null)}}><i className="ti ti-arrow-left me-1"/>Back</button>
          <button type="button" className="btn btn-sm btn-primary" onClick={()=>setComp({to:selMail.from,cc:'',subject:selMail.subject.startsWith('Re:')?selMail.subject:'Re: '+selMail.subject,body:`\n\n--- On ${selMail.date}, ${selMail.from} wrote:\n${selMail.text||''}`,threadId:selMail.threadId,inReplyTo:selMail.messageId})}><i className="ti ti-corner-up-left me-1"/>Reply</button>
          <button type="button" className="btn btn-sm btn-outline-light text-dark" onClick={()=>setComp({to:'',cc:'',subject:'Fwd: '+selMail.subject,body:`\n\n--- Forwarded message ---\nFrom: ${selMail.from}\nDate: ${selMail.date}\n\n${selMail.text||''}`})}><i className="ti ti-corner-up-right me-1"/>Forward</button>
          {folder==='TRASH'
           ?<><button type="button" className="btn btn-sm btn-outline-success" onClick={()=>modify([selMail.id],'untrash')}>Restore</button><button type="button" className="btn btn-sm btn-danger" onClick={()=>modify([selMail.id],'delete')}>Delete Forever</button></>
           :<button type="button" className="btn btn-sm btn-outline-danger" style={{border:'1px solid #dc2626',color:'#dc2626'}} onClick={()=>modify([selMail.id],'trash')} title="Move to Bin"><i className="ti ti-trash"/></button>}
         </div>
         <div>
          <h5 className="mb-1">{decodeHtml(selMail.subject)}</h5>
          <small className="text-muted d-block"><b>From:</b> {selMail.from}</small>
          <small className="text-muted d-block"><b>To:</b> {selMail.to} · {selMail.date}</small>
         </div>
        </div>
        {selMail.files?.length>0&&<div className="d-flex gap-2 flex-wrap mb-3">{selMail.files.map(f=><span key={f.id} className="badge badge-soft-info"><i className="ti ti-paperclip me-1"/>{f.name}</span>)}</div>}
        {selMail.html?<iframe title="Email content" sandbox="allow-same-origin" className="gmail-iframe" srcDoc={selMail.html}/>
        :<pre className="mb-0" style={{whiteSpace:'pre-wrap',fontFamily:'inherit',fontSize:14}}>{selMail.text||'(Empty message)'}</pre>}
       </div>}
     </div>
    </div>
   </section>
  </div>

  {discModal&&<Modal title="Disconnect Gmail?" onClose={()=>setDiscModal(false)}>
   <p className="text-muted mb-3">Disconnect <b>{st.email}</b> from CRM? You can reconnect anytime.</p>
   <div className="d-flex justify-content-end gap-2">
    <Btn onClick={()=>setDiscModal(false)}>Cancel</Btn>
    <button type="button" className="btn btn-danger" disabled={bz} onClick={doDisconnect}>{bz?'Disconnecting…':'Disconnect'}</button>
   </div>
  </Modal>}

  {comp&&<Modal title="Compose Email" wide onClose={()=>setComp(null)}>
   <Field l="To"><input className="form-control" placeholder="recipient@example.com" value={comp.to} onChange={e=>setComp(c=>({...c,to:e.target.value}))} autoFocus/></Field>
   <Field l="Cc (optional)"><input className="form-control" placeholder="cc@example.com" value={comp.cc} onChange={e=>setComp(c=>({...c,cc:e.target.value}))}/></Field>
   <Field l="Subject"><input className="form-control" placeholder="Subject" value={comp.subject} onChange={e=>setComp(c=>({...c,subject:e.target.value}))}/></Field>
   <Field l="Message"><textarea className="form-control" rows={8} placeholder="Write your message..." value={comp.body} onChange={e=>setComp(c=>({...c,body:e.target.value}))}/></Field>
   <div className="d-flex justify-content-end gap-2">
    <Btn onClick={()=>setComp(null)}>Discard</Btn>
    <Btn disabled={!!bz} onClick={()=>sendCompose(true)}>{bz==='draft'?'Saving…':'Save Draft'}</Btn>
    <button type="button" className="btn btn-primary" disabled={!!bz} onClick={()=>sendCompose(false)}><i className="ti ti-send me-1"/>{bz==='send'?'Sending…':'Send'}</button>
   </div>
  </Modal>}
 </div>;
}
