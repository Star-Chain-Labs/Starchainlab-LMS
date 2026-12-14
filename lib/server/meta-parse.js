// Pure helpers (no DB / network) => unit-testable
const num = v => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : 0; };
const str = (v, n = 200) => String(v ?? '').slice(0, n);
// Graph: GET /act_{id}/ads?fields=id,name,effective_status,adset{id,name},campaign{id,name}
export function mapAd(r) {
  if (!r || !r.id) return null;
  return { adId: str(r.id, 40), name: str(r.name), adsetId: str(r.adset?.id, 40), adsetName: str(r.adset?.name), campaignId: str(r.campaign?.id, 40), campaignName: str(r.campaign?.name), status: str(r.effective_status, 40) };
}
// Graph: GET /act_{id}/insights?level=ad&fields=ad_id,spend,impressions,clicks (spend = account currency, string)
export function mapInsight(r) {
  if (!r || !r.ad_id) return null;
  return { adId: str(r.ad_id, 40), spend: Math.round(num(r.spend) * 100) / 100, impressions: Math.round(num(r.impressions)), clicks: Math.round(num(r.clicks)) };
}
export function mapMetaLeads(r) {
  const actions = Array.isArray(r?.actions) ? r.actions : [];
  const get = k => Math.round(num(actions.find(a => a?.action_type === k)?.value));
  return get('onsite_conversion.messaging_conversation_started_7d') || get('onsite_conversion.total_messaging_connection') || get('lead') || get('onsite_conversion.lead') || 0;
}
export const adAccountId = v => String(v || '').trim().replace(/^act_/i, '').replace(/\D/g, '');
const r2 = n => Math.round(n * 100) / 100;
// ads: MetaAd rows, leads: {adId, stage, value}. Lead ka adId (WhatsApp referral source_id) == MetaAd.adId
export function buildReport(ads, leads) {
  const byAd = new Map(ads.map(a => [a.adId, a])), camps = new Map(), adRows = new Map();
  let noAd = 0;
  const row = (a, id) => { let x = adRows.get(id); if (!x) { x = { adId: id, name: a?.name || `Ad ${id} (Meta data not found)`, adset: a?.adsetName || '', spend: a?.spend || 0, impressions: a?.impressions || 0, clicks: a?.clicks || 0, metaLeads: a?.metaLeads || 0, leads: 0, won: 0, revenue: 0, cpl: null, known: !!a }; adRows.set(id, x); } return x; };
  for (const a of ads) row(a, a.adId);
  for (const l of leads) {
    if (!l.adId) { noAd++; continue; }
    const x = row(byAd.get(l.adId), l.adId); x.leads++;
    if (l.stage === 'Won') { x.won++; x.revenue += Number(l.value) || 0; }
  }
  for (const [id, x] of adRows) {
    const a = byAd.get(id), cid = a?.campaignId || '_unknown', cname = a?.campaignName || (a ? '(campaign name missing)' : 'Ad data not found in Meta');
    let c = camps.get(cid); if (!c) { c = { campaignId: cid, campaign: cname, spend: 0, metaLeads: 0, leads: 0, won: 0, revenue: 0, cpl: null, ads: [] }; camps.set(cid, c); }
    const denom = x.leads || x.metaLeads;
    x.cpl = denom ? r2(x.spend / denom) : null;
    c.spend += x.spend; c.metaLeads += x.metaLeads; c.leads += x.leads; c.won += x.won; c.revenue += x.revenue; c.ads.push(x);
  }
  const campaigns = [...camps.values()].map(c => { const d = c.leads || c.metaLeads; return { ...c, spend: r2(c.spend), cpl: d ? r2(c.spend / d) : null, ads: c.ads.sort((a, b) => b.leads - a.leads || b.metaLeads - a.metaLeads || b.spend - a.spend) }; }).sort((a, b) => b.spend - a.spend || b.leads - a.leads || b.metaLeads - a.metaLeads);
  const T = campaigns.reduce((t, c) => ({ spend: t.spend + c.spend, metaLeads: t.metaLeads + c.metaLeads, leads: t.leads + c.leads, won: t.won + c.won, revenue: t.revenue + c.revenue }), { spend: 0, metaLeads: 0, leads: 0, won: 0, revenue: 0 });
  const td = T.leads || T.metaLeads;
  return { campaigns, totals: { spend: r2(T.spend), metaLeads: T.metaLeads, adLeads: T.leads, won: T.won, revenue: T.revenue, cpl: td ? r2(T.spend / td) : null, noAdLeads: noAd } };
}
