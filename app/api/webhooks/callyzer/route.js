import {NextResponse} from 'next/server';
export const dynamic='force-dynamic';export const runtime='nodejs';
// PHASE 3/4 ke liye khaali route. Abhi koi data process nahi hota.
const off=()=>NextResponse.json({ok:false,error:'Callyzer webhook is not enabled yet'},{status:501});
export const GET=off;
export const POST=off;
