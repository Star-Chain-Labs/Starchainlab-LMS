import {route} from '@/lib/server/auth';
import {tick} from '@/lib/server/wa-ai';
import {ApiError} from '@/lib/server/util';
export const dynamic='force-dynamic';export const runtime='nodejs'; export const maxDuration=60;
export const GET=route(({req})=>{const s=(process.env.CRON_SECRET||'').trim();if(!s||req.headers.get('authorization')!=='Bearer '+s)throw new ApiError(401,'Invalid cron secret');return tick()},{public:true});
