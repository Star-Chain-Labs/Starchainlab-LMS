import {after} from 'next/server';
import {route} from '@/lib/server/auth';
import {sessionOf,listChats,listContacts,listLabels,listMessages,contactProfile} from '@/lib/server/waha';
import {aiSince,aiNightEnabled,handleIncoming,isAdminRole,isAdminNightIst} from '@/lib/server/wa-ai';
import {buildBroadcastMatcher} from '@/lib/server/wa-broadcast';
import {db} from '@/lib/server/db';
import {scope} from '@/lib/server/services';
import {last10} from '@/lib/server/util';
export const dynamic='force-dynamic';export const runtime='nodejs';
// Stale-while-revalidate: chat list contacts/labels ka wait nahi karti
const SWR=new Map();
const swr=(key,ttl,load,empty,wait=false)=>{
 const e=SWR.get(key)||{t:0,v:empty};SWR.set(key,e);
 if(Date.now()-e.t>ttl&&!e.p)e.p=load().then(v=>{e.v=v;e.t=Date.now()}).catch(()=>{}).finally(()=>{e.p=null});
 return wait&&!e.t&&e.p?e.p.then(()=>e.v):e.v;
};
const getContactsCached=(S,wait)=>swr('c:'+S,120000,()=>listContacts(S),{contacts:[]},wait);
const getLabelsCached=S=>swr('l:'+S,60000,()=>listLabels(S),[]);
const isNumOnly=s=>!s||/^\+?\d[\d\s-]{6,}$/.test(String(s).trim());
export const GET=route(async({user,url})=>{
 const S=sessionOf(user.id),type=url.searchParams.get('type');
 if(type==='profile')return contactProfile(S,url.searchParams.get('chatId'));
 if(type!=='contacts'){
  const [res,trashed,colorRow,groupRow,pinRow,unreadRow,seenRow,cRes,waLabels,leads,isBcMsg]=await Promise.all([
   listChats(S).catch(e=>({chats:[],offline:true,error:e?.message||'WAHA unreachable'})),
   db.setting.findMany({where:{key:{startsWith:`trash:wa:${user.id}:`}},select:{key:true}}),
   db.setting.findUnique({where:{key:`wa:colors:${user.id}`},select:{value:true}}),
   db.setting.findUnique({where:{key:`wa:groups:${user.id}`},select:{value:true}}),
   db.setting.findUnique({where:{key:`wa:pins:${user.id}`},select:{value:true}}),
   db.setting.findUnique({where:{key:`wa:unread:${user.id}`},select:{value:true}}),
   db.setting.findUnique({where:{key:`wa:seen:${user.id}`},select:{value:true}}),
   Promise.resolve().then(()=>getContactsCached(S)).catch(()=>({contacts:[]})),
   Promise.resolve().then(()=>getLabelsCached(S)).catch(()=>[]),
   db.lead.findMany({where:scope(user),select:{name:true,phone:true}}),
   buildBroadcastMatcher(user.id).catch(()=>()=>false),
  ]);
  const hidden=new Set(trashed.map(t=>t.key.slice(`trash:wa:${user.id}:`.length)));
  let colors={},groups=[],pins=[],unreadMap={},seenMap={};
  try{colors=JSON.parse(colorRow?.value||'{}')||{}}catch{}
  try{groups=JSON.parse(groupRow?.value||'[]');if(!Array.isArray(groups))groups=[]}catch{groups=[]}
  try{pins=JSON.parse(pinRow?.value||'[]');if(!Array.isArray(pins))pins=[]}catch{pins=[]}
  try{unreadMap=JSON.parse(unreadRow?.value||'{}')||{}}catch{}
  try{seenMap=JSON.parse(seenRow?.value||'{}')||{}}catch{}
  const hasSeen=Object.keys(seenMap).length>0;
  let unreadDirty=false,seenDirty=false;
  const COL_NAME={'#dc2626':'Most Important','#f59e0b':'Important','#2563eb':'Follow-up','#16a34a':'Good / VIP','#64748b':'Waste','#ef4444':'Pending payment','#a855f7':'Paid','#84cc16':'Order complete','#f472b6':'Important','#2dd4bf':'Follow up'};
  for(const [k,col] of Object.entries(colors)){
   const d=last10(k);
   if(d.length!==10||!COL_NAME[col])continue;
   if(groups.some(g=>Array.isArray(g.members)&&g.members.includes(d)))continue;
   const nm=COL_NAME[col];
   const ex=groups.find(g=>String(g.name||'').trim().toLowerCase()===nm.toLowerCase());
   if(ex)ex.members=[...new Set([...(ex.members||[]),d])];
   else groups.push({id:'grp_col_'+col.slice(1),name:nm,color:col,members:[d]});
  }
  for(const lb of waLabels){
   const lbChatIds=[...new Set((lb.chatIds||[]).filter(Boolean))];
   const lbMembers=[...new Set(lbChatIds.map(id=>last10(String(id).split('@')[0])).filter(p=>p.length===10))];
   if(lb.color){
    for(const cid of lbChatIds){if(!colors[cid])colors[cid]=lb.color}
    for(const d of lbMembers){if(!colors[d])colors[d]=lb.color}
   }
   const ex=groups.find(g=>String(g.name||'').trim().toLowerCase()===lb.name.toLowerCase());
   if(ex){
    ex.members=[...new Set([...(ex.members||[]),...lbMembers])];
    ex.chatIds=[...new Set([...(ex.chatIds||[]),...lbChatIds])];
    if(!ex.color&&lb.color)ex.color=lb.color;
   }else{
    groups.push({id:'wa_lbl_'+lb.id,name:lb.name,color:lb.color||'#64748b',members:lbMembers,chatIds:lbChatIds,fromPhone:true});
   }
  }
  const nameByPhone=new Map();
  for(const l of leads){const p=last10(l.phone);if(p.length===10&&!isNumOnly(l.name))nameByPhone.set(p,l.name)}
  for(const c of cRes.contacts||[]){const p=last10(String(c.id).split('@')[0]);if(p.length===10&&!isNumOnly(c.name))nameByPhone.set(p,c.name)}
  const gNames=new Set([...groups.map(g=>String(g.name||'').trim().toLowerCase()),'waste','important','most important','follow-up','good / vip']);
  const rawChats=(res.chats||[]).filter(c=>!hidden.has(c.id)&&!(/@g\.us$/.test(c.id)&&!c.last&&gNames.has(String(c.name||'').trim().toLowerCase())));
  const bcTop=rawChats.filter(c=>c.lastFromMe&&isBcMsg({phone10:last10(String(c.id).split('@')[0]),body:c.last,at:c.at,out:true}));
  const bcFix=new Map();
  if(bcTop.length){
   await Promise.allSettled(bcTop.slice(0,25).map(async c=>{
    const p=last10(String(c.id).split('@')[0]);
    const mr=await listMessages(S,c.id,15).catch(()=>null);
    if(!mr?.messages)return;
    const clean=mr.messages.filter(m=>!isBcMsg({phone10:p,msgId:m.id,body:m.body,at:m.at,out:m.out}));
    bcFix.set(c.id,clean.length?clean[clean.length-1]:null);
   }));
  }
  let chats=rawChats.filter(c=>!bcFix.has(c.id)||bcFix.get(c.id)!==null).map(c=>{
   const prev=bcFix.get(c.id);
   if(prev)c={...c,last:prev.body||(prev.media?`📎 ${prev.media.name||'Media'}`:''),at:prev.at,lastFromMe:!!prev.out};
   const p=last10(String(c.id).split('@')[0]);
   const prevAt=Number(seenMap[c.id])||0;
   if(c.at&&c.at>prevAt){
    if(hasSeen&&!c.lastFromMe){unreadMap[c.id]=(Number(unreadMap[c.id])||0)+1;unreadDirty=true}
    else if(c.lastFromMe&&unreadMap[c.id]){delete unreadMap[c.id];unreadDirty=true}
    seenMap[c.id]=c.at;seenDirty=true;
   }
   const u=Math.max(Number(c.unread)||0,Number(unreadMap[c.id]||(p.length===10?unreadMap[p]:0))||0);
   const found=isNumOnly(c.name)&&p.length===10?nameByPhone.get(p):'';
   return{...c,unread:u,...(found?{name:found}:{})};
  });
  if(seenDirty)await db.setting.upsert({where:{key:`wa:seen:${user.id}`},update:{value:JSON.stringify(seenMap)},create:{key:`wa:seen:${user.id}`,value:JSON.stringify(seenMap)}}).catch(()=>{});
  if(unreadDirty)await db.setting.upsert({where:{key:`wa:unread:${user.id}`},update:{value:JSON.stringify(unreadMap)},create:{key:`wa:unread:${user.id}`,value:JSON.stringify(unreadMap)}}).catch(()=>{});
  const aiOn=!!(await aiSince(user.id))||(isAdminRole(user.role)&&isAdminNightIst()&&(await aiNightEnabled(user.id)));
  if(aiOn){
   const recentIn=chats.filter(c=>!c.lastFromMe&&c.last&&c.at&&Date.now()-c.at<5*60000&&/@(c\.us|lid|s\.whatsapp\.net)$/.test(c.id)).slice(0,2);
   if(recentIn.length){
    after(()=>Promise.allSettled(recentIn.map(c=>handleIncoming(user.id,{id:`poll_${c.id}_${c.at}`,from:c.id,fromMe:false,body:c.last,timestamp:Math.floor(c.at/1000),_data:{notifyName:c.name}},user.role))));
   }
  }
  const recentCalls=await db.call.findMany({where:{source:'wa_calling',at:{gte:new Date(Date.now()-7*864e5)}},orderBy:{at:'desc'},take:50,include:{lead:{select:{name:true}}}}).catch(()=>[]);
  const callByPhone=new Map();
  for(const cl of recentCalls){const p=last10(cl.clientNumber);if(p.length===10&&!callByPhone.has(p))callByPhone.set(p,cl)}
  const seenPhones=new Set();
  chats=chats.map(c=>{
   const p=last10(String(c.id).split('@')[0]);
   if(p.length===10)seenPhones.add(p);
   const cl=p.length===10?callByPhone.get(p):null;
   if(cl){
    const cat=(cl.startedAt||cl.at).getTime();
    if(cat>(c.at||0)){
     return{...c,at:cat,last:`📞 ${cl.direction==='Inbound'?'Incoming':'Outgoing'} Call · ${cl.status||''}`,lastFromMe:cl.direction!=='Inbound',...(cl.direction==='Inbound'&&!c.unread?{unread:1}:{})};
    }
   }
   return c;
  });
  for(const [p,cl] of callByPhone.entries()){
   if(seenPhones.has(p))continue;
   const cid=`91${p}@c.us`;
   if(hidden.has(cid))continue;
   const cat=(cl.startedAt||cl.at).getTime();
   chats.push({id:cid,name:cl.lead?.name||nameByPhone.get(p)||`+91 ${p}`,pic:'',last:`📞 ${cl.direction==='Inbound'?'Incoming':'Outgoing'} Call · ${cl.status||''}`,at:cat,unread:cl.direction==='Inbound'?1:0,lastFromMe:cl.direction!=='Inbound'});
  }
  chats.sort((a,b)=>(b.at||0)-(a.at||0));
  return{chats,colors,groups,pins};
 }
 const [wRes,users,leads]=await Promise.all([
  getContactsCached(S,true),
  db.user.findMany({where:{active:true},select:{name:true,phone:true}}),
  db.lead.findMany({where:scope(user),select:{name:true,phone:true}}),
 ]);
 const byPhone=new Map();
 for(const c of wRes.contacts||[]){const p=last10(String(c.id).split('@')[0]);if(p.length===10)byPhone.set(p,c)}
 for(const l of leads){const p=last10(l.phone);if(p.length===10){const ex=byPhone.get(p);if(!ex)byPhone.set(p,{id:`91${p}@c.us`,name:l.name||p,pic:'',tag:'Lead'});else if(isNumOnly(ex.name)&&l.name)byPhone.set(p,{...ex,name:l.name,tag:'Lead'})}}
 for(const u of users){const p=last10(u.phone);if(p.length===10){const ex=byPhone.get(p);byPhone.set(p,{id:ex?.id||`91${p}@c.us`,name:ex?.name||`${u.name} (Team)`,pic:ex?.pic||'',tag:'Team'})}}
 return{contacts:[...byPhone.values()].sort((a,b)=>String(a.name||'').localeCompare(String(b.name||'')))};
});
export const POST=route(async({user,body})=>{
 if(body.action==='pin'){
  const cid=String(body.chatId||'');if(!cid)return{ok:false,pins:[]};
  const pk=`wa:pins:${user.id}`,row=await db.setting.findUnique({where:{key:pk},select:{value:true}});
  let pins=[];try{pins=JSON.parse(row?.value||'[]');if(!Array.isArray(pins))pins=[]}catch{pins=[]}
  pins=pins.includes(cid)?pins.filter(x=>x!==cid):[cid,...pins];
  await db.setting.upsert({where:{key:pk},update:{value:JSON.stringify(pins)},create:{key:pk,value:JSON.stringify(pins)}});
  return{ok:true,pins};
 }
 if(body.action==='unread'){
  const cid=String(body.chatId||'');if(!cid)return{ok:false,unread:0};
  const p=last10(cid.split('@')[0]),uk=`wa:unread:${user.id}`;
  const row=await db.setting.findUnique({where:{key:uk},select:{value:true}});
  let map={};try{map=JSON.parse(row?.value||'{}')||{}}catch{}
  const mark=body.unread!==false;
  if(mark){map[cid]=Math.max(1,Number(map[cid])||1)}
  else{delete map[cid];if(p.length===10)delete map[p]}
  await db.setting.upsert({where:{key:uk},update:{value:JSON.stringify(map)},create:{key:uk,value:JSON.stringify(map)}});
  return{ok:true,unread:mark?map[cid]:0};
 }
 const col=typeof body.color==='string'&&/^#[0-9a-fA-F]{6}$/.test(body.color)?body.color:'';
 const members=[...new Set((Array.isArray(body.participants)?body.participants:[]).map(p=>last10(p)).filter(p=>p.length===10))];
 const finalName=String(body.name||'').trim()||String(body.colorLabel||'').trim()||'Normal';
 const gk=`wa:groups:${user.id}`,ck=`wa:colors:${user.id}`;
 const [gRow,cRow]=await Promise.all([
  db.setting.findUnique({where:{key:gk},select:{value:true}}),
  db.setting.findUnique({where:{key:ck},select:{value:true}}),
 ]);
 let groups=[],map={};
 try{groups=JSON.parse(gRow?.value||'[]');if(!Array.isArray(groups))groups=[]}catch{groups=[]}
 try{map=JSON.parse(cRow?.value||'{}')||{}}catch{}
 const idx=groups.findIndex(g=>String(g.name||'').trim().toLowerCase()===finalName.toLowerCase());
 const merged=idx>=0;
 let group;
 if(merged){
  const ex=groups[idx];
  group={...ex,color:col||ex.color||'',members:[...new Set([...(ex.members||[]),...members])]};
  groups[idx]=group;
 }else{
  group={id:'grp_'+Date.now(),name:finalName,color:col,members};
  groups.push(group);
 }
 const useCol=group.color||'';
 for(const d of members){if(useCol)map[d]=useCol;else delete map[d]}
 await Promise.all([
  db.setting.upsert({where:{key:gk},update:{value:JSON.stringify(groups)},create:{key:gk,value:JSON.stringify(groups)}}),
  db.setting.upsert({where:{key:ck},update:{value:JSON.stringify(map)},create:{key:ck,value:JSON.stringify(map)}}),
 ]);
 return{ok:true,group,groups,colors:map,merged};
});
export const DELETE=route(async({user,url})=>{
 const cid=String(url.searchParams.get('chatId')||'');
 const item={id:cid,name:url.searchParams.get('name')||cid.split('@')[0],last:url.searchParams.get('last')||'',at:Number(url.searchParams.get('at')||0),uid:user.id,deletedAt:Date.now()};
 await db.setting.upsert({where:{key:`trash:wa:${user.id}:${cid}`},update:{value:JSON.stringify(item)},create:{key:`trash:wa:${user.id}:${cid}`,value:JSON.stringify(item)}});
 return{ok:true};
});
