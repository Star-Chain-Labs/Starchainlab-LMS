import {route} from '@/lib/server/auth';
import {listChats} from '@/lib/server/whatsapp';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const GET=route(({user,url})=>listChats(user,Object.fromEntries(url.searchParams)));
