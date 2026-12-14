import {route} from '@/lib/server/auth';
import {adReport} from '@/lib/server/meta';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const GET=route(()=>adReport(),{role:'admin'});
