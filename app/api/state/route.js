import {route} from '@/lib/server/auth';
import {fullState} from '@/lib/server/services';
import {autoSyncCallyzer} from '@/lib/server/calls';
import {autoSheet} from '@/lib/server/sheet';
export const dynamic='force-dynamic';export const runtime='nodejs';
export const GET=route(async({user})=>{await Promise.all([autoSyncCallyzer(15000),autoSheet().catch(()=>{})]);return fullState(user)});
