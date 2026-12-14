import {route} from '@/lib/server/auth';
import {sendMessage} from '@/lib/server/whatsapp';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const POST=route(({user,body})=>sendMessage(user,body));
