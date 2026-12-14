import {route} from '@/lib/server/auth';
import {integrationStatus} from '@/lib/server/integrations';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const GET=route(async()=>({integrations:await integrationStatus()}),{role:'admin'});
