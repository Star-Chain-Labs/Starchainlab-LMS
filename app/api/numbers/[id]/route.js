import {route} from '@/lib/server/auth';
import {updateNumber,deleteNumber} from '@/lib/server/services';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const PATCH=route(({body,params})=>updateNumber(params.id,body),{role:'admin'});
export const DELETE=route(({params})=>deleteNumber(params.id),{role:'admin'});
