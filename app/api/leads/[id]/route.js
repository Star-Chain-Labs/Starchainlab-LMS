import {route} from '@/lib/server/auth';
import {db} from '@/lib/server/db';
import {ApiError} from '@/lib/server/util';
import {updateLead,incL,serLead,serAct,scope} from '@/lib/server/services';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const GET=route(async({user,params})=>{const l=await db.lead.findFirst({where:{id:params.id,...scope(user)},include:incL});if(!l)throw new ApiError(404,'Lead not found');
 return {lead:serLead(l),acts:(await db.activity.findMany({where:{leadId:l.id},orderBy:{at:'desc'}})).map(serAct)}});
export const PATCH=route(({user,body,params})=>updateLead(user,params.id,body));
export const DELETE=route(async({user,params})=>{
 const l=await db.lead.findFirst({where:{id:params.id,...scope(user)}});
 if(!l)throw new ApiError(404,'Lead not found');
 await db.lead.delete({where:{id:l.id}});
 return{ok:true};
});
