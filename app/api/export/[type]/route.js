import {route} from '@/lib/server/auth';
import {db} from '@/lib/server/db';
import {ApiError,csvCell} from '@/lib/server/util';
import {scope,incL} from '@/lib/server/services';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const GET=route(async({user,params})=>{
 const sc=scope(user),t=params.type;let head,rows;
 if(t==='leads'){head=['Name','Phone','Owner','Stage','Value','Follow-up','Source'];rows=(await db.lead.findMany({where:sc,include:incL,orderBy:{createdAt:'desc'}})).map(l=>[l.name,l.phone,l.owner.name,l.stage,l.value,l.follow,l.source])}
 else if(t==='calls'){head=['Date','Lead','By','Note','Recording'];rows=(await db.activity.findMany({where:{type:'call',lead:sc},include:{lead:true},orderBy:{at:'desc'}})).map(a=>[a.at.toISOString(),a.lead.name,a.byName,a.text,a.recordingUrl])}
 else if(t==='billing'){head=['Type','Lead','Amount','Status','Date'];rows=(await db.document.findMany({where:{lead:sc},include:{lead:true},orderBy:{at:'desc'}})).map(d=>[d.type,d.lead.name,d.amount,d.status,d.at.toISOString()])}
 else if(t==='activities'){head=['Date','Lead','Type','By','Text','Recording'];rows=(await db.activity.findMany({where:{lead:sc},include:{lead:true},orderBy:{at:'desc'}})).map(a=>[a.at.toISOString(),a.lead.name,a.type,a.byName,a.text,a.recordingUrl])}
 else throw new ApiError(404,'Export type: leads, calls, billing ya activities');
 const body='\ufeff'+[head,...rows].map(r=>r.map(csvCell).join(',')).join('\n');
 return new Response(body,{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="'+t+'.csv"'}});
});
