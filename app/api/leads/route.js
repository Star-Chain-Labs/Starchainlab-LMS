import {route} from '@/lib/server/auth';
import {db} from '@/lib/server/db';
import {createLead,incL,serLead,scope,getUserPriorities} from '@/lib/server/services';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const GET=route(async({user})=>{const [leads,userPrios]=await Promise.all([db.lead.findMany({where:scope(user),include:incL,orderBy:{createdAt:'desc'}}),getUserPriorities(user.id)]);return {leads:leads.map(l=>serLead(l,userPrios[l.id]||''))}});
export const POST=route(({user,body})=>createLead(user,body));
