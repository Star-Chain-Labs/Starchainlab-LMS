import {route,pubUser} from '@/lib/server/auth';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const GET=route(async({user})=>({user:pubUser(user)}));
