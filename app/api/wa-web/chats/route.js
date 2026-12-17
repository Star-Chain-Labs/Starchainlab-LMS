import {route} from '@/lib/server/auth';
import {sessionOf,listChats,listContacts} from '@/lib/server/waha';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const GET=route(({user,url})=>(url.searchParams.get('type')==='contacts'?listContacts:listChats)(sessionOf(user.id)));
