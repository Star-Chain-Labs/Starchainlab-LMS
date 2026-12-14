import {route} from '@/lib/server/auth';
import {dashboard} from '@/lib/server/services';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const GET=route(({user})=>dashboard(user));
