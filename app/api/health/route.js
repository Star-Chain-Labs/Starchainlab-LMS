import {NextResponse} from 'next/server';
import {db} from '@/lib/server/db';
export const dynamic='force-dynamic';export const runtime='nodejs';
export async function GET(){try{await db.$runCommandRaw({ ping: 1 });return NextResponse.json({ok:true})}catch{return NextResponse.json({ok:false},{status:503})}}
