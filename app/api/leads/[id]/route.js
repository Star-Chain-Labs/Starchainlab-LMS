import {route} from '@/lib/server/auth';
import {db} from '@/lib/server/db';
import {ApiError} from '@/lib/server/util';
import {updateLead,incL,serLead,serAct,scope,getSetting} from '@/lib/server/services';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const GET=route(async({user,params})=>{const l=await db.lead.findFirst({where:{id:params.id,...scope(user)},include:incL});if(!l)throw new ApiError(404,'Lead not found');
 const rawCal=await getSetting(`cal:lead:${l.id}`,'');
 let calendarReminder=null;
 if(rawCal){try{calendarReminder=JSON.parse(rawCal)}catch{calendarReminder={eventId:rawCal}}}
 return {lead:serLead(l),acts:(await db.activity.findMany({where:{leadId:l.id},orderBy:{at:'desc'}})).map(serAct),calendarReminder}});
export const PATCH=route(({user,body,params})=>updateLead(user,params.id,body));
export const DELETE=route(async({user,params})=>{
 const l=await db.lead.findFirst({where:{id:params.id,...scope(user)},include:{owner:{select:{name:true}},activities:true,documents:true,payments:true}});
 if(!l)throw new ApiError(404,'Lead not found');
 const snap={
  id:l.id,name:l.name,phone:l.phone,email:l.email,line:l.line,ownerId:l.ownerId,ownerName:l.owner?.name||'',
  stage:l.stage,value:l.value,follow:l.follow,source:l.source,adId:l.adId,waNumberIndex:l.waNumberIndex,
  deletedBy:user.id,deletedAt:Date.now(),
  acts:(l.activities||[]).map(a=>({id:a.id,type:a.type,text:a.text,rec:a.rec,source:a.source,byId:a.byId,byName:a.byName,at:a.at.toISOString()})),
  docs:(l.documents||[]).map(d=>({id:d.id,type:d.type,amount:d.amount,status:d.status,at:d.at.toISOString(),paidAt:d.paidAt?d.paidAt.toISOString():null})),
  payments:(l.payments||[]).map(p=>({id:p.id,documentId:p.documentId,amount:p.amount,method:p.method,note:p.note,byId:p.byId,byName:p.byName,at:p.at.toISOString()})),
 };
 await db.$transaction(async tx=>{
  await tx.setting.upsert({where:{key:`trash:lead:${l.id}`},update:{value:JSON.stringify(snap)},create:{key:`trash:lead:${l.id}`,value:JSON.stringify(snap)}});
  await tx.setting.upsert({where:{key:`tombstone:lead:${l.id}`},update:{value:'1'},create:{key:`tombstone:lead:${l.id}`,value:'1'}});
  if(l.phone)await tx.setting.upsert({where:{key:`tombstone:phone:${l.phone}`},update:{value:'1'},create:{key:`tombstone:phone:${l.phone}`,value:'1'}});
  await tx.notification.deleteMany({where:{leadId:l.id}});
  await tx.call.updateMany({where:{leadId:l.id},data:{leadId:null}});
  await tx.lead.delete({where:{id:l.id}});
 });
 return{ok:true};
});
