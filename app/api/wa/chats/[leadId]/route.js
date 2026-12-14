import {route} from '@/lib/server/auth';
import {chatMessages} from '@/lib/server/whatsapp';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const GET=route(({user,params})=>chatMessages(user,params.leadId));
