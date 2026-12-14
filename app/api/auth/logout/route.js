import {NextResponse} from 'next/server';
import {route,clearSession} from '@/lib/server/auth';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const POST=route(async()=>{const r=NextResponse.json({ok:true});clearSession(r);return r},{public:true});
