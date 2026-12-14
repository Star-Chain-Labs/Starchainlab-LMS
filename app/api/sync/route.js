import {NextResponse} from 'next/server';
import {route} from '@/lib/server/auth';
import {ApiError} from '@/lib/server/util';
import {syncSheet} from '@/lib/server/sheet';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const maxDuration=60;
const run=async()=>{try{return await syncSheet()}catch(e){if(e.status)throw new ApiError(e.status,e.message);throw e}};
export const POST=route(run,{role:'admin'});
// Vercel Cron: Authorization: Bearer CRON_SECRET
export const GET=route(async({req})=>{const s=process.env.CRON_SECRET;if(!s||req.headers.get('authorization')!=='Bearer '+s)throw new ApiError(401,'Invalid cron secret');return run()},{public:true});
