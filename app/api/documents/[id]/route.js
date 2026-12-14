import {route} from '@/lib/server/auth';
import {setDocStatus,editDocAmount} from '@/lib/server/services';
import {bad} from '@/lib/server/util';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const PATCH=route(({user,body,params})=>{
  if(body.amount!==undefined)return editDocAmount(user,params.id,body.amount);
  if(!body.status)throw bad('Please provide a new status (Sent or Paid) or amount');
  return setDocStatus(user,params.id,body.status);
});
