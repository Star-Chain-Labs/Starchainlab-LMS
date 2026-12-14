import {route} from '@/lib/server/auth';
import {db} from '@/lib/server/db';
import {createLead,incL,serLead,scope} from '@/lib/server/services';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const GET=route(async({user})=>({leads:(await db.lead.findMany({where:scope(user),include:incL,orderBy:{createdAt:'desc'}})).map(serLead)}));
export const POST=route(({user,body})=>createLead(user,body));
