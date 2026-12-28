import {route} from '@/lib/server/auth';
import {settingsObj,setSetting,parseBusinessCatalog,parseAiQrConfig,parseWaAiPlaybook} from '@/lib/server/services';
import {phone10,bad} from '@/lib/server/util';
export const dynamic='force-dynamic';export const runtime='nodejs';
const hhmm=(v,lbl)=>{const s=String(v||'').trim();if(!/^\d{2}:\d{2}$/.test(s))throw bad(`${lbl} must be HH:MM (e.g. 10:00)`);const[h,m]=s.split(':').map(Number);if(h>23||m>59)throw bad(`${lbl} is invalid`);return s};
export const GET=route(()=>settingsObj(),{role:'admin'});
export const PUT=route(async({body})=>{
 if('auto' in body)await setSetting('sheetAuto',body.auto?'1':'');
 if('autoWaReply' in body)await setSetting('autoWaReply',body.autoWaReply?'1':'');
 if('autoAiCallEnabled' in body)await setSetting('autoAiCallEnabled',body.autoAiCallEnabled?'1':'');
 if('afterHoursWaEnabled' in body)await setSetting('afterHoursWaEnabled',body.afterHoursWaEnabled?'1':'0');
 if('callWindowStart' in body)await setSetting('callWindowStart',hhmm(body.callWindowStart,'Start time'));
 if('callWindowEnd' in body)await setSetting('callWindowEnd',hhmm(body.callWindowEnd,'End time'));
 if('afterHoursWaTemplate' in body)await setSetting('afterHoursWaTemplate',String(body.afterHoursWaTemplate||'hello_world').trim().slice(0,120));
 if('afterHoursWaLang' in body)await setSetting('afterHoursWaLang',String(body.afterHoursWaLang||'en').trim().slice(0,20));
 for(const k of ['SALES_1','SALES_2','SALES_3','SALES_4']){
  if(k in body){
   const v=String(body[k]||'').trim();
   await setSetting(k,v?phone10(v):'');
  }
 }
 if('businessCatalog' in body)await setSetting('businessCatalog',JSON.stringify(parseBusinessCatalog(JSON.stringify(body.businessCatalog))));
 if('aiQrConfig' in body)await setSetting('aiQrConfig',JSON.stringify(parseAiQrConfig(body.aiQrConfig)));
 if('waAiPlaybook' in body)await setSetting('waAiPlaybook',JSON.stringify(parseWaAiPlaybook(body.waAiPlaybook)));
 return settingsObj();
},{role:'admin'});
