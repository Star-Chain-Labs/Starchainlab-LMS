import {route,hashPw,pubUser} from '@/lib/server/auth';
import {db} from '@/lib/server/db';
import {ApiError,bad,text} from '@/lib/server/util';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const GET=route(async()=>({users:(await db.user.findMany({orderBy:{createdAt:'asc'}})).map(pubUser)}),{role:'admin'});
export const POST=route(async({body})=>{
 const name=text(body.name,'Name',{max:60}),email=text(body.email,'Email',{max:120}).toLowerCase(),pw=String(body.password||''),role=body.role||'sales';
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw bad('Invalid email address');
 if(pw.length<8)throw bad('Password must be at least 8 characters');
 if(!['admin','sales'].includes(role))throw bad('Role must be admin or sales');
 if(await db.user.findFirst({where:{OR:[{email},{name:{equals:name,mode:'insensitive'}}]}}))throw new ApiError(409,'A user with this name or email already exists');
 return {user:pubUser(await db.user.create({data:{name,email,role,passwordHash:await hashPw(pw)}}))};
},{role:'admin'});
