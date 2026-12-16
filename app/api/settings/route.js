import {route} from '@/lib/server/auth';
import {settingsObj,setSetting,parseBusinessCatalog} from '@/lib/server/services';
export const dynamic='force-dynamic';export const runtime='nodejs';
// Sheet ab server ke .env (GOOGLE_SHEET_ID + service account) se chalti hai; yahan auto-sync + Business Catalog
export const GET=route(()=>settingsObj(),{role:'admin'});
export const PUT=route(async({body})=>{
 if('auto' in body)await setSetting('sheetAuto',body.auto?'1':'');
 if('businessCatalog' in body)await setSetting('businessCatalog',JSON.stringify(parseBusinessCatalog(JSON.stringify(body.businessCatalog))));
 return settingsObj();
},{role:'admin'});
