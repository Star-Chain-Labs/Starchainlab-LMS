import {route} from '@/lib/server/auth';
import {settingsObj,setSetting} from '@/lib/server/services';
export const dynamic='force-dynamic';export const runtime='nodejs';
// Sheet ab server ke .env (GOOGLE_SHEET_ID + service account) se chalti hai; yahan sirf auto-sync on/off
export const GET=route(()=>settingsObj(),{role:'admin'});
export const PUT=route(async({body})=>{if('auto' in body)await setSetting('sheetAuto',body.auto?'1':'');return settingsObj()},{role:'admin'});
