'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {day,last10} from '../lib/store';
import {toast} from '../lib/toast';
import {Avatar} from './ui';
import WhatsAppIcon from './WhatsAppIcon';

const timeStr=a=>a?new Date(a).toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit',hour12:true}).toLowerCase():'';
const dayKey=a=>{const d=new Date(a);return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`};
const dayLabel=a=>{
 if(!a)return '';
 const d=new Date(a),now=new Date();
 const t0=new Date(now.getFullYear(),now.getMonth(),now.getDate()).getTime();
 const d0=new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime();
 const diff=Math.round((t0-d0)/864e5);
 if(diff===0)return 'Today';
 if(diff===1)return 'Yesterday';
 if(diff>1&&diff<7)return d.toLocaleDateString('en-IN',{weekday:'long'});
 return d.toLocaleDateString('en-IN',{day:'2-digit',month:'2-digit',year:'numeric'});
};
const chatWhen=a=>{if(!a)return '';const l=dayLabel(a);return l==='Today'?timeStr(a):l};
const mediaUrl=p=>p?'/api/wa-web/media?path='+encodeURIComponent(p):'';
const phoneOf=id=>id?String(id).split('@')[0]:'';

export default function WhatsAppWeb({crm}){
 const [ses,setSes]=useState(null),[tab,setTab]=useState('chats'),[chats,setChats]=useState([]),[contacts,setContacts]=useState([]),
  [sel,setSel]=useState(null),[msgs,setMsgs]=useState([]),[q,setQ]=useState(''),[txt,setTxt]=useState(''),[er,setEr]=useState(''),[bz,setBz]=useState(false),
  [file,setFile]=useState(null),[ctx,setCtx]=useState(null),end=useRef(null),selId=useRef(null),fileRef=useRef(null);
 const on=ses?.status==='WORKING';
 selId.current=sel?.id;
 const run=useCallback(async(fn)=>{try{await fn();return true}catch(e){setEr(e.msg||'Something went wrong');return false}},[]);
 const loadSes=useCallback(()=>run(async()=>setSes(await crm.api('/wa-web/session'))),[run]);
 const loadChats=useCallback(()=>run(async()=>setChats((await crm.api('/wa-web/chats')).chats||[])),[run]);
 const loadMsgs=useCallback(()=>run(async()=>{const id=selId.current;if(!id)return;const r=await crm.api('/wa-web/messages?chatId='+encodeURIComponent(id));if(selId.current===id)setMsgs(r.messages||[])}),[run]);

 useEffect(()=>{loadSes();const t=setInterval(loadSes,on?20000:4000);return()=>clearInterval(t)},[loadSes,on]);
 useEffect(()=>{if(!on)return;loadChats();const t=setInterval(loadChats,10000);return()=>clearInterval(t)},[loadChats,on]);
 useEffect(()=>{if(on&&tab==='contacts')run(async()=>setContacts((await crm.api('/wa-web/chats?type=contacts')).contacts||[]))},[on,tab,run]);
 useEffect(()=>{setMsgs([]);setFile(null);if(!on||!sel?.id)return;loadMsgs();const t=setInterval(loadMsgs,5000);return()=>clearInterval(t)},[sel?.id,on,loadMsgs]);
 useEffect(()=>{end.current?.scrollIntoView?.({block:'nearest'})},[msgs.length]);
 useEffect(()=>{if(!ctx)return;const close=()=>setCtx(null);const k=e=>{if(e.key==='Escape')close()};window.addEventListener('click',close);window.addEventListener('keydown',k);return()=>{window.removeEventListener('click',close);window.removeEventListener('keydown',k)}},[ctx]);

 const act=async(action,extra)=>{setEr('');setBz(true);if(await run(()=>crm.api('/wa-web/session',{method:'POST',body:{action,...extra}}))){await loadSes()}setBz(false)};
 const openChat=c=>{setSel(c);if(c?.unread)setChats(prev=>prev.map(x=>x.id===c.id?{...x,unread:0}:x))};

 const findLead=c=>{const p=last10(phoneOf(c?.id));return p.length===10?(crm.leads||[]).find(l=>last10(l.phone)===p):null};
 const ensureLead=c=>{
  const p=last10(phoneOf(c?.id));
  if(p.length!==10){toast.error('Valid 10-digit phone number not found');return null}
  const ex=(crm.leads||[]).find(l=>last10(l.phone)===p);
  if(ex)return{lead:ex,existed:true};
  const owner=crm.me?.name||'';
  const ok=crm.addLead?.({name:c?.name||p,phone:p,owner,follow:day(1),source:'WhatsApp'});
  if(!ok)return null;
  const created=(crm.leads||[]).find(l=>last10(l.phone)===p)||{id:'l_'+p,name:c?.name||p,phone:p,owner};
  return{lead:created,existed:false};
 };
 const addToLeads=c=>{
  const r=ensureLead(c);
  if(!r)return;
  if(r.existed)toast.info(`${r.lead.name} is already in Leads (${r.lead.owner})`);
  else toast.success(`Lead created & assigned to ${crm.me?.name||'you'}`);
 };
 const callChat=async c=>{
  const r=ensureLead(c);
  if(!r)return;
  const l=r.lead,p=last10(l.phone);
  crm.startCall?.(l);
  const ap=last10(crm.me?.phone||'');
  if(ap.length===10){
   try{
    await crm.api('/exotel/call',{method:'POST',body:{leadId:l.id,agentPhone:ap}});
    toast.success(`Calling ${l.name} via Exotel (recording & transcription active)`);
    return;
   }catch{}
  }
  const a=document.createElement('a');a.href=`tel:+91${p}`;a.click();
 };

 const pickFile=e=>{
  const f=e.target.files?.[0];e.target.value='';
  if(!f)return;
  if(f.size>8*1024*1024){setEr('File must be under 8 MB');return}
  const rd=new FileReader();
  rd.onload=()=>{const res=String(rd.result||''),i=res.indexOf(',');setFile({name:f.name,mime:f.type||'application/octet-stream',data:i>=0?res.slice(i+1):res,preview:f.type?.startsWith('image/')?res:''})};
  rd.readAsDataURL(f);
 };
 const send=async()=>{
  if((!txt.trim()&&!file)||bz)return;
  setEr('');setBz(true);
  const body=file?{chatId:sel.id,text:txt.trim(),media:{data:file.data,mime:file.mime,name:file.name}}:{chatId:sel.id,text:txt};
  if(await run(()=>crm.api('/wa-web/messages',{method:'POST',body}))){setTxt('');setFile(null);await loadMsgs()}
  setBz(false);
 };

 const ql=q.trim().toLowerCase(),base=tab==='contacts'?contacts:tab==='unread'?chats.filter(c=>c.unread>0):chats,list=base.filter(c=>!ql||(c.name+' '+c.id).toLowerCase().includes(ql));
 const unreadChats=chats.filter(c=>c.unread>0).length;
 const selLead=sel?findLead(sel):null;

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
      {list.map(c=><div key={c.id} className={'wa-item'+(sel?.id===c.id?' active':'')} role="button" tabIndex={0} onClick={()=>openChat(c)} onContextMenu={e=>{e.preventDefault();setCtx({x:Math.min(e.clientX,window.innerWidth-200),y:Math.min(e.clientY,window.innerHeight-110),chat:c})}} onKeyDown={e=>e.key==='Enter'&&openChat(c)}>
        <Avatar n={c.name}/><div className="wa-t"><div className="wa-item-top"><span className="wa-item-name text-truncate">{c.name}</span>{c.at?<span className={'wa-time'+(c.unread>0?' unread':'')}>{chatWhen(c.at)}</span>:null}</div><div className="wa-item-bottom"><span className={'wa-item-sub text-truncate'+(c.unread>0?' unread':'')}>{tab==='contacts'?phoneOf(c.id):c.last}</span>{c.unread>0&&<span className="wa-unread-badge">{c.unread}</span>}</div></div>
       </div>)}
      {!list.length&&<div className="p-4 wa-web-sub text-center">No chats yet.</div>}
     </div>
    </div>
    <div className="wa-chat">
     {!sel?<div className="wa-empty">
       <WhatsAppIcon style={{width:56,height:56,marginBottom:14,opacity:0.85}}/>
       <h5 className="wa-web-title mb-1">WhatsApp Web</h5>
       <p className="wa-web-sub mb-0">Select a chat from the left, or right-click any number to add to Leads.</p>
      </div>:<>
      <div className="wa-head d-flex align-items-center justify-content-between gap-2">
       <div className="d-flex align-items-center gap-2 min-width-0">
        <Avatar n={sel.name}/>
        <div className="min-width-0">
         <div className="wa-head-name text-truncate">{sel.name}</div>
         <small className="wa-web-sub d-block text-truncate">+{phoneOf(sel.id)}</small>
        </div>
       </div>
       <div className="d-flex align-items-center gap-1 flex-shrink-0">
        {selLead?<span className="badge badge-soft-success">In Leads</span>:<button type="button" className="btn btn-sm btn-outline-success py-1 px-2" onClick={()=>addToLeads(sel)}><i className="ti ti-user-plus me-1"/>Add to Leads</button>}
        <button type="button" className="btn btn-sm border-0 wa-web-iconbtn" onClick={()=>callChat(sel)} title="Call & record" aria-label="Call"><i className="ti ti-phone fs-18"/></button>
        <button type="button" className="btn btn-sm border-0 wa-web-iconbtn" onClick={loadMsgs} title="Refresh chat" aria-label="Refresh chat"><i className="ti ti-refresh fs-18"/></button>
       </div>
      </div>
      <div className="wa-msgs">
       {msgs.map((m,idx)=>{
        const dk=m.at?dayKey(m.at):'',prev=idx>0&&msgs[idx-1].at?dayKey(msgs[idx-1].at):'';
        const src=mediaUrl(m.media?.path),mime=m.media?.mime||'';
        return <div key={m.id} className="wa-msg-group">
         {dk&&dk!==prev&&<div className="wa-day-pill">{dayLabel(m.at)}</div>}
         <div className={'wa-msg'+(m.out?' out':'')}>
          {src&&(mime.startsWith('image/')?<img src={src} alt={m.media?.name||'Image'} className="wa-media-img" onClick={()=>window.open(src,'_blank')}/>
           :mime.startsWith('video/')?<video src={src} controls className="wa-media-video"/>
           :mime.startsWith('audio/')?<audio src={src} controls className="wa-media-audio"/>
           :<a href={src} target="_blank" rel="noopener noreferrer" className="wa-media-doc"><i className="ti ti-file-text"/><span>{m.media?.name||'Download file'}</span><i className="ti ti-download"/></a>)}
          {!src&&m.media&&!m.body&&<span className="wa-web-sub">📎 Media</span>}
          {m.body&&<span>{m.body}</span>}
          <div className="wa-msg-meta"><span>{timeStr(m.at)}</span>{m.out&&<i className="ti ti-checks wa-tick"/>}</div>
         </div>
        </div>;
       })}
       <div ref={end}/>
      </div>
      {file&&<div className="wa-attach-bar">
       {file.preview?<img src={file.preview} alt={file.name} className="wa-attach-thumb"/>:<i className="ti ti-file fs-18"/>}
       <span className="text-truncate flex-1">{file.name}</span>
       <button type="button" className="btn btn-sm border-0 p-1" onClick={()=>setFile(null)} aria-label="Remove attachment"><i className="ti ti-x"/></button>
      </div>}
      <div className="wa-send">
       <input ref={fileRef} type="file" className="d-none" onChange={pickFile}/>
       <div className="wa-composer-pill">
        <button type="button" className="wa-pill-icon" disabled={bz} onClick={()=>fileRef.current?.click()} title="Attach media or file" aria-label="Attach">
         <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
        </button>
        <input className="wa-pill-input" placeholder={file?'Add a caption…':'Type a message'} value={txt} onChange={e=>setTxt(e.target.value)} onKeyDown={e=>e.key==='Enter'&&send()}/>
        <button type="button" className="wa-send-btn" disabled={bz} onClick={send} aria-label="Send">
         <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>
        </button>
       </div>
      </div>
     </>}
    </div>
   </div>}
  {ctx&&<div className="wa-ctx-menu" style={{left:ctx.x,top:ctx.y}} onClick={e=>e.stopPropagation()}>
   <button type="button" className="wa-ctx-item" onClick={()=>{addToLeads(ctx.chat);setCtx(null)}}><i className="ti ti-user-plus"/>Add to Leads</button>
   <button type="button" className="wa-ctx-item" onClick={()=>{callChat(ctx.chat);setCtx(null)}}><i className="ti ti-phone"/>Call & Record</button>
  </div>}
 </>}
