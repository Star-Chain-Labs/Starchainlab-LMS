import {route} from '@/lib/server/auth';
import {db} from '@/lib/server/db';
import {createActivity,serAct,scope} from '@/lib/server/services';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const GET=route(async({user,url})=>{const lid=url.searchParams.get('leadId');return {acts:(await db.activity.findMany({where:{lead:scope(user),...(lid?{leadId:lid}:{})},orderBy:{at:'desc'},take:500})).map(serAct)}});
export const POST=route(({user,body})=>createActivity(user,body));
