import {NextResponse} from 'next/server';
import bcrypt from 'bcryptjs';
import {route,checkPw,setSession,pubUser} from '@/lib/server/auth';
import {db} from '@/lib/server/db';
import {ApiError,bad} from '@/lib/server/util';
export const dynamic='force-dynamic';export const runtime='nodejs';
const DUMMY=bcrypt.hashSync('dummy-password',10),hits=globalThis.__scl_login||(globalThis.__scl_login=new Map());
const recent=k=>{const n=Date.now(),a=(hits.get(k)||[]).filter(t=>n-t<9e5);hits.set(k,a);return a};
export const POST=route(async({req,body})=>{
 const email=String(body.email||'').trim().toLowerCase(),pw=String(body.password||'');
 if(!email||!pw)throw bad('Please enter both email and password');
 const key=(req.headers.get('x-forwarded-for')||'ip').split(',')[0].trim()+'|'+email;
 if(recent(key).length>=8)throw new ApiError(429,'Too many failed attempts. Please try again in 15 minutes.');
 const u=await db.user.findUnique({where:{email}}),ok=await checkPw(pw,u?.passwordHash||DUMMY);
 if(!u||!ok||!u.active){hits.set(key,[...recent(key),Date.now()]);throw new ApiError(401,'Invalid email or password')}
 const res=NextResponse.json({user:pubUser(u)});setSession(res,u);return res;
},{public:true});
