import {route} from '@/lib/server/auth';
import {sessionOf,listChats,listContacts,createGroup,contactProfile} from '@/lib/server/waha';
import {db} from '@/lib/server/db';
import {scope} from '@/lib/server/services';
import {last10} from '@/lib/server/util';
export const dynamic='force-dynamic';export const runtime='nodejs';
const CONTACTS_CACHE=new Map();
const getContactsCached=async S=>{
 const hit=CONTACTS_CACHE.get(S);
 if(hit&&Date.now()-hit.t<60000)return hit.v;
 const v=await listContacts(S).catch(()=>({contacts:[]}));
 CONTACTS_CACHE.set(S,{t:Date.now(),v});
 return v;
};
const isNumOnly=s=>!s||/^\+?\d[\d\s-]{6,}$/.test(String(s).trim());
export const GET=route(async({user,url})=>{
 const S=sessionOf(user.id),type=url.searchParams.get('type');
 if(type==='profile')return contactProfile(S,url.searchParams.get('chatId'));
 if(type!=='contacts'){
  const [res,trashed,colorRow,cRes,leads]=await Promise.all([
   listChats(S),
   db.setting.findMany({where:{key:{startsWith:`trash:wa:${user.id}:`}},select:{key:true}}),
   db.setting.findUnique({where:{key:`wa:colors:${user.id}`},select:{value:true}}),
   getContactsCached(S),
   db.lead.findMany({where:scope(user),select:{name:true,phone:true}}),
  ]);
  const hidden=new Set(trashed.map(t=>t.key.slice(`trash:wa:${user.id}:`.length)));
  let colors={};try{colors=JSON.parse(colorRow?.value||'{}')||{}}catch{}
  const nameByPhone=new Map();
  for(const l of leads){const p=last10(l.phone);if(p.length===10&&!isNumOnly(l.name))nameByPhone.set(p,l.name)}
  for(const c of cRes.contacts||[]){const p=last10(String(c.id).split('@')[0]);if(p.length===10&&!isNumOnly(c.name))nameByPhone.set(p,c.name)}
  const chats=(res.chats||[]).filter(c=>!hidden.has(c.id)).map(c=>{
   if(!isNumOnly(c.name))return c;
   const p=last10(String(c.id).split('@')[0]);
   const found=p.length===10?nameByPhone.get(p):'';
   return found?{...c,name:found}:c;
  });
  return{chats,colors};
 }
 const [wRes,users,leads]=await Promise.all([
  listContacts(S).catch(()=>({contacts:[]})),
  db.user.findMany({where:{active:true},select:{name:true,phone:true}}),
  db.lead.findMany({where:scope(user),select:{name:true,phone:true}}),
 ]);
 const byPhone=new Map();
 for(const c of wRes.contacts||[]){const p=last10(String(c.id).split('@')[0]);if(p.length===10)byPhone.set(p,c)}
 for(const l of leads){const p=last10(l.phone);if(p.length===10&&!byPhone.has(p))byPhone.set(p,{id:`91${p}@c.us`,name:l.name||p,pic:'',tag:'Lead'})}
 for(const u of users){const p=last10(u.phone);if(p.length===10){const ex=byPhone.get(p);byPhone.set(p,{id:ex?.id||`91${p}@c.us`,name:ex?.name||`${u.name} (Team)`,pic:ex?.pic||'',tag:'Team'})}}
 return{contacts:[...byPhone.values()].sort((a,b)=>a.name.localeCompare(b.name))};
});
export const POST=route(async({user,body})=>{
 const res=await createGroup(sessionOf(user.id),body.name,body.participants);
 const col=typeof body.color==='string'&&/^#[0-9a-fA-F]{6}$/.test(body.color)?body.color:'';
 if(col){
  const k=`wa:colors:${user.id}`;
  const row=await db.setting.findUnique({where:{key:k},select:{value:true}});
  let map={};try{map=JSON.parse(row?.value||'{}')||{}}catch{}
  if(res?.id)map[res.id]=col;
  for(const p of Array.isArray(body.participants)?body.participants:[]){const d=last10(p);if(d.length===10)map[d]=col}
  await db.setting.upsert({where:{key:k},update:{value:JSON.stringify(map)},create:{key:k,value:JSON.stringify(map)}});
 }
 return res;
});
export const DELETE=route(async({user,url})=>{
 const cid=String(url.searchParams.get('chatId')||'');
 const item={id:cid,name:url.searchParams.get('name')||cid.split('@')[0],last:url.searchParams.get('last')||'',at:Number(url.searchParams.get('at')||0),uid:user.id,deletedAt:Date.now()};
 await db.setting.upsert({where:{key:`trash:wa:${user.id}:${cid}`},update:{value:JSON.stringify(item)},create:{key:`trash:wa:${user.id}:${cid}`,value:JSON.stringify(item)}});
 return{ok:true};
});
