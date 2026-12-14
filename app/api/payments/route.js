import {route} from '@/lib/server/auth';
import {createPayment,listPayments} from '@/lib/server/services';
import {autoEmailPaidInvoice} from '@/lib/server/mail';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const GET=route(async({user,url})=>({payments:await listPayments(user,Object.fromEntries(url.searchParams))}));
export const POST=route(async({user,body})=>{
  const res=await createPayment(user,body);
  const mail=!res.existing&&res.doc?.type==='Invoice'?await autoEmailPaidInvoice(res.doc.id):{emailed:false};
  return {...res,emailed:mail.emailed,emailedTo:mail.to||''};
});
