import {route} from '@/lib/server/auth';
import {sessionOf,listChats,listContacts,deleteChat,createGroup} from '@/lib/server/waha';
import {db} from '@/lib/server/db';
import {scope} from '@/lib/server/services';
import {last10} from '@/lib/server/util';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const GET=route(async({user,url})=>{
 const S=sessionOf(user.id);
 if(url.searchParams.get('type')!=='contacts')return listChats(S);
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
export const POST=route(({user,body})=>createGroup(sessionOf(user.id),body.name,body.participants));
export const DELETE=route(({user,url})=>deleteChat(sessionOf(user.id),url.searchParams.get('chatId')));
