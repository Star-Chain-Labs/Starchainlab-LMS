import {route} from '@/lib/server/auth';
import {db} from '@/lib/server/db';
import {createDoc,serDoc,scope} from '@/lib/server/services';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const GET=route(async({user})=>({docs:(await db.document.findMany({where:{lead:scope(user)},orderBy:{at:'desc'}})).map(serDoc)}));
export const POST=route(({user,body})=>createDoc(user,body));
