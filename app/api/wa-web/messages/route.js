import {route} from '@/lib/server/auth';
import {sessionOf,listMessages,sendText,phoneOf} from '@/lib/server/waha';
import {pauseLead} from '@/lib/server/wa-ai';
import {text} from '@/lib/server/util';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const GET=route(({user,url})=>listMessages(sessionOf(user.id),url.searchParams.get('chatId')));
export const POST=route(async({user,body})=>{
 const S=sessionOf(user.id),out=await sendText(S,body.chatId,text(body.text,'Message',{max:4000}));
 await phoneOf(S,String(body.chatId)).then(p=>p&&pauseLead(user.id,p)).catch(()=>{});
 return out});
