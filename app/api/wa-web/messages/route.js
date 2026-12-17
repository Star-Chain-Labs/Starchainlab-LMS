import {route} from '@/lib/server/auth';
import {sessionOf,listMessages,sendText,sendMedia,deleteMessage,reactMessage,phoneOf} from '@/lib/server/waha';
import {pauseLead} from '@/lib/server/wa-ai';
import {text,bad} from '@/lib/server/util';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const GET=route(({user,url})=>listMessages(sessionOf(user.id),url.searchParams.get('chatId')));
export const POST=route(async({user,body})=>{
 const S=sessionOf(user.id);
 if(body.action==='react')return reactMessage(S,body.messageId,body.reaction||'');
 let out;
 const replyTo=body.replyTo?String(body.replyTo):'';
 if(body.media?.data){
  const cap=body.text?text(body.text,'Caption',{max:2000}):'';
  out=await sendMedia(S,body.chatId,body.media,cap,replyTo);
 }else{
  if(!String(body.text||'').trim())throw bad('Message is required');
  out=await sendText(S,body.chatId,text(body.text,'Message',{max:4000}),replyTo);
 }
 await phoneOf(S,String(body.chatId)).then(p=>p&&pauseLead(user.id,p)).catch(()=>{});
 return out});
export const DELETE=route(async({user,url})=>{
 const S=sessionOf(user.id),chatId=url.searchParams.get('chatId'),everyone=url.searchParams.get('everyone')==='true';
 const ids=String(url.searchParams.get('messageIds')||url.searchParams.get('messageId')||'').split(',').map(s=>s.trim()).filter(Boolean);
 if(!ids.length)throw bad('Message id required');
 for(const id of ids)await deleteMessage(S,chatId,id,everyone);
 return{ok:true};
});
