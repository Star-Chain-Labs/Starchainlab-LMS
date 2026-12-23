import {route} from '@/lib/server/auth';
import {sessionOf,sessionState,startSession,logoutSession,updateMyProfile} from '@/lib/server/waha';
import {aiSince,setAi,aiNightEnabled,setAiNight,isAdminRole,isAdminNightIst} from '@/lib/server/wa-ai';
import {getSetting} from '@/lib/server/services';
import {bad} from '@/lib/server/util';
export const dynamic='force-dynamic';export const runtime='nodejs';
const base=url=>{const a=(process.env.APP_URL||'').trim().replace(/\/+$/,'');return a.startsWith('https://')&&!a.includes('localhost')?a:url.origin};
export const GET=route(async({user})=>{const [me,nightCfg]=await Promise.all([getSetting('waweb:metaError',''),aiNightEnabled(user.id)]);return{...await sessionState(sessionOf(user.id)),ai:!!await aiSince(user.id),aiNightEnabled:nightCfg,aiNight:isAdminRole(user.role)&&isAdminNightIst()&&nightCfg,metaError:/pages_manage_ads|leads_retrieval|\(#100\)/i.test(me)?'':me}});
export const POST=route(async({user,body,url})=>{
 const S=sessionOf(user.id);
 if(body.action==='start')return startSession(S,base(url));
 if(body.action==='logout'){await setAi(user.id,false);await logoutSession(S);await startSession(S,base(url)).catch(()=>{});return{ok:true}}
 if(body.action==='ai'){await setAi(user.id,!!body.on);if(body.on)await startSession(S,base(url)).catch(()=>{});return{ok:true,ai:!!body.on}}
 if(body.action==='ai_night'){await setAiNight(user.id,!!body.on);if(body.on)await startSession(S,base(url)).catch(()=>{});return{ok:true,aiNightEnabled:!!body.on,aiNight:isAdminRole(user.role)&&isAdminNightIst()&&!!body.on}}
 if(body.action==='profile')return updateMyProfile(S,body);
 throw bad('Unknown action')});
