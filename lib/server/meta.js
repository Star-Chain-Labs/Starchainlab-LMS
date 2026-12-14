import { db } from './db';
import { ApiError, istDay, now } from './util';
import { getSetting, setSetting } from './services';
import { mapAd, mapInsight, mapMetaLeads, adAccountId, buildReport } from './meta-parse';
const env = k => (process.env[k] || '').trim();
export const metaMissing = () => ['META_ACCESS_TOKEN', 'META_AD_ACCOUNT_ID'].filter(k => !env(k));
const GRAPH = () => `https://graph.facebook.com/${env('META_GRAPH_VERSION') || 'v25.0'}`;
// Docs: GET /act_{id}/ads, GET /act_{id}/insights?level=ad&date_preset=maximum (max 37 mahine), paging.cursors.after, permission ads_read
async function g(path, params = {}) {
  if (metaMissing().length) throw new ApiError(503, 'Not connected: Missing ' + metaMissing().join(', '));
  const u = new URL(GRAPH() + path); for (const [k, v] of Object.entries(params)) if (v !== '' && v != null) u.searchParams.set(k, v);
  const c = new AbortController(), t = setTimeout(() => c.abort(), 30000);
  try {
    const r = await fetch(u, { headers: { Authorization: 'Bearer ' + env('META_ACCESS_TOKEN') }, signal: c.signal, cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new ApiError(502, 'Meta Ads error: ' + (j?.error?.message || r.status));
    return j;
  } catch (e) { if (e instanceof ApiError) throw e; throw new ApiError(502, 'Unable to connect to Meta'); } finally { clearTimeout(t); }
}
async function pages(path, params, max = 40) {
  const out = []; let after = '';
  for (let i = 0; i < max; i++) { const j = await g(path, { ...params, limit: 200, after }); out.push(...(j.data || [])); after = j.paging?.next ? j.paging?.cursors?.after || '' : ''; if (!after) break; }
  return out;
}
const acct = () => 'act_' + adAccountId(env('META_AD_ACCOUNT_ID'));
export async function testMeta() {
  if (metaMissing().length) return { ok: false, error: 'Not connected: Missing ' + metaMissing().join(', ') };
  try { const j = await g('/' + acct(), { fields: 'name,currency,account_status' }); return { ok: true, detail: `${j.name || acct()} (${j.currency || '?'})` }; } catch (e) { return { ok: false, error: e.message }; }
}
export async function syncMeta() {
  const info = await g('/' + acct(), { fields: 'currency' }), currency = String(info.currency || '');
  const ads = (await pages('/' + acct() + '/ads', { fields: 'id,name,effective_status,adset{id,name},campaign{id,name}' })).map(mapAd).filter(Boolean);
  const ins = new Map((await pages('/' + acct() + '/insights', { level: 'ad', fields: 'ad_id,spend,impressions,clicks,actions', date_preset: 'maximum' })).map(r => { const x = mapInsight(r); return x ? { ...x, metaLeads: mapMetaLeads(r) } : null; }).filter(Boolean).map(x => [x.adId, x]));
  const seen = new Set(); let n = 0;
  for (const a of ads) { seen.add(a.adId); const i = ins.get(a.adId); const data = { ...a, spend: i?.spend ?? 0, impressions: i?.impressions ?? 0, clicks: i?.clicks ?? 0, metaLeads: i?.metaLeads ?? 0, currency }; await db.metaAd.upsert({ where: { adId: a.adId }, update: data, create: data }); n++; }
  for (const [id, i] of ins) if (!seen.has(id)) { const data = { spend: i.spend, impressions: i.impressions, clicks: i.clicks, metaLeads: i.metaLeads ?? 0, currency }; await db.metaAd.upsert({ where: { adId: id }, update: data, create: { adId: id, ...data } }); n++; } // delete ho chuke ad ka spend
  await setSetting('metaSyncedAt', new Date().toISOString());
  return { ok: true, ads: n, currency };
}
let todayCache = { day: '', at: 0, spend: 0, metaLeads: 0 };
async function todayInsight() {
  const d = istDay();
  if (todayCache.day === d && Date.now() - todayCache.at < 60000) return todayCache;
  if (metaMissing().length) return { day: d, at: 0, spend: 0, metaLeads: 0 };
  try {
    const j = await g('/' + acct() + '/insights', { date_preset: 'today', fields: 'spend,actions' });
    const row = Array.isArray(j?.data) && j.data[0] ? j.data[0] : {};
    todayCache = { day: d, at: Date.now(), spend: Number(row.spend || 0) || 0, metaLeads: mapMetaLeads(row) };
  } catch {}
  return todayCache;
}
// Ad report: sirf admin (spend sensitive). Lead ka adId = WhatsApp referral se aaya Meta Ad ID.
export async function adReport() {
  const [ads, leads, td] = await Promise.all([
    db.metaAd.findMany(),
    db.lead.findMany({ select: { adId: true, stage: true, value: true, createdAt: true } }),
    todayInsight(),
  ]);
  const d = istDay();
  const tdCrm = leads.filter(l => l.adId && l.createdAt && new Date(l.createdAt.getTime() + 19800000).toISOString().slice(0, 10) === d).length;
  const tdDiv = td.metaLeads > 0 ? td.metaLeads : tdCrm;
  const today = { spend: td.spend, metaLeads: td.metaLeads, crmLeads: tdCrm, cpl: tdDiv > 0 ? Math.round(td.spend / tdDiv) : null };
  return { ...buildReport(ads, leads), today, currency: ads.find(a => a.currency)?.currency || 'INR', syncedAt: await getSetting('metaSyncedAt'), connected: !metaMissing().length };
}
// Number Tree / filters ke liye: sirf naam (spend nahi), sab roles ke liye
export async function adNames() { return (await db.metaAd.findMany({ select: { adId: true, name: true, adsetName: true, campaignName: true } })).map(a => ({ adId: a.adId, ad: a.name, adset: a.adsetName, campaign: a.campaignName })); }
