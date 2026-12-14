import {route,hashPw,pubUser} from '@/lib/server/auth';
import {db} from '@/lib/server/db';
import {ApiError,bad,text} from '@/lib/server/util';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const PATCH=route(async({user,body,params})=>{
 const u=await db.user.findUnique({where:{id:params.id}});if(!u)throw new ApiError(404,'User not found');
 const d={};
 if('name' in body){d.name=text(body.name,'Name',{max:60});if(d.name.toLowerCase()!==u.name.toLowerCase()&&await db.user.findFirst({where:{name:{equals:d.name,mode:'insensitive'}}}))throw new ApiError(409,'This name is already taken')}
 if('role' in body){if(!['admin','sales'].includes(body.role))throw bad('Role must be admin or sales');d.role=body.role}
 if('active' in body)d.active=!!body.active;
 if('password' in body){if(String(body.password).length<8)throw bad('Password must be at least 8 characters');d.passwordHash=await hashPw(String(body.password))}
 if(u.id===user.id&&(d.active===false||(d.role&&d.role!=='admin')))throw bad('You cannot remove your own admin role or active status');
 if(!Object.keys(d).length)throw bad('No changes provided');
 return {user:pubUser(await db.user.update({where:{id:u.id},data:d}))};
},{role:'admin'});
export const DELETE=route(async({user,params})=>{
 const u=await db.user.findUnique({where:{id:params.id}});if(!u)throw new ApiError(404,'User not found');
 if(u.id===user.id)throw bad('You cannot delete your own account');
 const lc=await db.lead.count({where:{ownerId:u.id}});
 if(lc>0)throw bad(`Cannot delete ${u.name}: ${lc} lead(s) assigned. Reassign leads or deactivate instead.`);
 await db.user.delete({where:{id:u.id}});
 return {ok:true,id:u.id};
},{role:'admin'});
