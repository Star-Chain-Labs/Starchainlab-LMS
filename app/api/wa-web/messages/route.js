import {route} from '@/lib/server/auth';
import {sessionOf,listMessages,sendText,sendMedia,deleteMessage,reactMessage,phoneOf} from '@/lib/server/waha';
import {pauseLead,clearUnread} from '@/lib/server/wa-ai';
import {db} from '@/lib/server/db';
import {text,bad,now,last10} from '@/lib/server/util';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const GET=route(async({user,url})=>{
 if(url.searchParams.get('scheduled')==='1'){
  const cid=String(url.searchParams.get('chatId')||'');
  const rows=await db.setting.findMany({where:{key:{startsWith:`waweb:sched:${user.id}:`}}});
  return{scheduled:rows.map(r=>{try{return{key:r.key,...JSON.parse(r.value)}}catch{return null}}).filter(x=>x&&(!cid||x.chatId===cid)).sort((a,b)=>a.sendAt-b.sendAt)};
 }
 const cid=String(url.searchParams.get('chatId')||'');
 const [res]=await Promise.all([listMessages(sessionOf(user.id),cid),clearUnread(user.id,[cid,last10(cid.split('@')[0])])]);
 return res;
});
export const POST=route(async({user,body})=>{
 const S=sessionOf(user.id);
 if(body.action==='react')return reactMessage(S,body.messageId,body.reaction||'');
 if(body.scheduleAt){
  const sendAt=new Date(body.scheduleAt).getTime();
  if(!Number.isFinite(sendAt)||sendAt<=now())throw bad('Schedule time must be in the future');
  const msg=text(body.text,'Message',{max:4000});
  const key=`waweb:sched:${user.id}:${now()}_${Math.random().toString(36).slice(2,6)}`;
  await db.setting.create({data:{key,value:JSON.stringify({uid:user.id,chatId:String(body.chatId||''),text:msg,replyTo:body.replyTo?String(body.replyTo):'',sendAt})}});
  return{ok:true,scheduled:true,sendAt};
 }
 let out;
 const replyTo=body.replyTo?String(body.replyTo):'';
 if(body.media?.data){
  const cap=body.text?text(body.text,'Caption',{max:2000}):'';
  out=await sendMedia(S,body.chatId,body.media,cap,replyTo);
 }else{
  if(!String(body.text||'').trim())throw bad('Message is required');
  out=await sendText(S,body.chatId,text(body.text,'Message',{max:4000}),replyTo);
 }
 phoneOf(S,String(body.chatId)).then(p=>p&&pauseLead(user.id,p)).catch(()=>{});
 return out});
export const DELETE=route(async({user,url})=>{
 const S=sessionOf(user.id),chatId=url.searchParams.get('chatId'),everyone=url.searchParams.get('everyone')==='true';
 const ids=String(url.searchParams.get('messageIds')||url.searchParams.get('messageId')||'').split(',').map(s=>s.trim()).filter(Boolean);
 if(!ids.length)throw bad('Message id required');
 for(const id of ids)await deleteMessage(S,chatId,id,everyone);
 return{ok:true};
});
