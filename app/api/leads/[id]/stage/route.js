import {route} from '@/lib/server/auth';
import {moveStage} from '@/lib/server/services';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const POST=route(({user,body,params})=>moveStage(user,params.id,body));
