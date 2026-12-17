import crypto from 'crypto';
import {route} from '@/lib/server/auth';
import {hookToken,wahaReady} from '@/lib/server/waha';
import {handleIncoming} from '@/lib/server/wa-ai';
import {ApiError} from '@/lib/server/util';
import {db} from '@/lib/server/db';
export const dynamic='force-dynamic';export const runtime='nodejs'; export const maxDuration=60;
export const POST=route(async({req,body})=>{
 if(!wahaReady())throw new ApiError(401,'Invalid hook token');
 const a=Buffer.from(req.headers.get('x-hook-token')||''),b=Buffer.from(hookToken());
 if(a.length!==b.length||!crypto.timingSafeEqual(a,b))throw new ApiError(401,'Invalid hook token');
 const uid=String(body.session||'').replace(/^u_/,'');
 if(body.event!=='message.any'||!uid)return{ok:true};
 const user=await db.user.findFirst({where:{id:uid,active:true}});
 return user?handleIncoming(uid,body.payload,user.role):{ok:true}},{public:true});
