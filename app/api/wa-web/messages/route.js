import {route} from '@/lib/server/auth';
import {sessionOf,listMessages,sendText,sendMedia,phoneOf} from '@/lib/server/waha';
import {pauseLead} from '@/lib/server/wa-ai';
import {text,bad} from '@/lib/server/util';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const GET=route(({user,url})=>listMessages(sessionOf(user.id),url.searchParams.get('chatId')));
export const POST=route(async({user,body})=>{
 const S=sessionOf(user.id);
 let out;
 if(body.media?.data){
  const cap=body.text?text(body.text,'Caption',{max:2000}):'';
  out=await sendMedia(S,body.chatId,body.media,cap);
 }else{
  if(!String(body.text||'').trim())throw bad('Message is required');
  out=await sendText(S,body.chatId,text(body.text,'Message',{max:4000}));
 }
 await phoneOf(S,String(body.chatId)).then(p=>p&&pauseLead(user.id,p)).catch(()=>{});
 return out});
