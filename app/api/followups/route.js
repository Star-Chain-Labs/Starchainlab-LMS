import {route} from '@/lib/server/auth';
import {followups} from '@/lib/server/services';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const GET=route(({user,url})=>followups(user,url.searchParams.get('when')||'upcoming'));
