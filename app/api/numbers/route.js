import {route} from '@/lib/server/auth';
import {listNumbers,createNumber} from '@/lib/server/services';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const GET=route(async()=>({numbers:await listNumbers()}));
export const POST=route(({body})=>createNumber(body),{role:'admin'});
