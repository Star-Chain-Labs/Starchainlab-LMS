import {route} from '@/lib/server/auth';
import {testIntegration} from '@/lib/server/integrations';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const POST=route(({body})=>testIntegration(String(body.key||'')),{role:'admin'});
