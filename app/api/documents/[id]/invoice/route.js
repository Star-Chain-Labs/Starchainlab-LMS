import {route} from '@/lib/server/auth';
import {estimateToInvoice} from '@/lib/server/services';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const POST=route(({user,body,params})=>estimateToInvoice(user,params.id,body));
