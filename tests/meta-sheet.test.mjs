import test from 'node:test';
import assert from 'node:assert/strict';
import { mapAd, mapInsight, adAccountId, buildReport } from '../lib/server/meta-parse.js';
import { decide, toValues, fromValues, EDITABLE } from '../lib/server/sheet-logic.js';
test('meta ad + insight rows map (spend string -> number)', () => {
  const a = mapAd({ id: '120', name: 'Reel A', effective_status: 'ACTIVE', adset: { id: 's1', name: 'Indore 25-45' }, campaign: { id: 'c1', name: 'Diwali' } });
  assert.deepEqual([a.adId, a.name, a.adsetName, a.campaignName], ['120', 'Reel A', 'Indore 25-45', 'Diwali']);
  assert.deepEqual(mapInsight({ ad_id: '120', spend: '1234.567', impressions: '9000', clicks: '55' }), { adId: '120', spend: 1234.57, impressions: 9000, clicks: 55 });
  assert.equal(mapAd({}), null); assert.equal(mapInsight({ spend: '1' }), null); assert.equal(mapInsight({ ad_id: '1', spend: 'abc' }).spend, 0);
  assert.equal(adAccountId('act_12345'), '12345'); assert.equal(adAccountId(' 987 '), '987');
});
test('ad report: campaign -> ad, CPL, won revenue, unknown ad, no-ad leads', () => {
  const ads = [{ adId: '1', name: 'A1', adsetName: 'S', campaignId: 'c1', campaignName: 'C1', spend: 1000, impressions: 0, clicks: 0 }, { adId: '2', name: 'A2', adsetName: 'S', campaignId: 'c1', campaignName: 'C1', spend: 500, impressions: 0, clicks: 0 }, { adId: '3', name: 'A3', adsetName: 'S', campaignId: 'c2', campaignName: 'C2', spend: 200, impressions: 0, clicks: 0 }];
  const leads = [{ adId: '1', stage: 'Won', value: 50000 }, { adId: '1', stage: 'New', value: 0 }, { adId: '2', stage: 'Lost', value: 10 }, { adId: '99', stage: 'Won', value: 7000 }, { adId: '', stage: 'Won', value: 1 }];
  const r = buildReport(ads, leads), c1 = r.campaigns.find(c => c.campaignId === 'c1');
  assert.equal(c1.spend, 1500); assert.equal(c1.leads, 3); assert.equal(c1.cpl, 500); assert.equal(c1.won, 1); assert.equal(c1.revenue, 50000);
  assert.equal(c1.ads.find(a => a.adId === '1').cpl, 500); assert.equal(r.campaigns.find(c => c.campaignId === 'c2').cpl, null);
  const unk = r.campaigns.find(c => c.campaignId === '_unknown'); assert.equal(unk.leads, 1); assert.equal(unk.revenue, 7000); assert.equal(unk.spend, 0);
  assert.equal(r.totals.noAdLeads, 1); assert.equal(r.totals.spend, 1700); assert.equal(r.totals.adLeads, 4);
});
test('sheet decide: u bada=apply, chhota=skip, barabar+alag=haath ka edit', () => {
  const F = EDITABLE.leads, db = { name: 'Raj', phone: '9826011111', line: 0, owner: 'Rohit', stage: 'New', value: 5, follow: '2026-12-09', source: 'Manual', u: 100 };
  assert.equal(decide({ ...db, u: '101' }, db, F), 'apply');
  assert.equal(decide({ ...db, name: 'X', u: '99' }, db, F), 'skip');
  assert.equal(decide({ ...db, u: '100' }, db, F), 'skip');
  assert.equal(decide({ ...db, stage: 'Won', u: '100' }, db, F), 'apply');
  assert.equal(decide({ id: 'n1', u: '' }, null, F), 'create');
});
test('sheet values roundtrip + formula text RAW me safe rehta hai', () => {
  const v = toValues('inv', [{ id: 'd1', leadId: 'l1', type: 'Invoice', amount: 900, status: 'Sent', at: 'x', paidAt: '', u: 5 }, { id: 'd2', leadId: 'l1', type: 'Estimate', amount: '=1+1', status: 'Draft', at: '', paidAt: '', u: 6 }]);
  assert.deepEqual(v[0], ['id', 'leadId', 'type', 'amount', 'status', 'at', 'paidAt', 'u']);
  const back = fromValues('inv', v); assert.equal(back[0].amount, '900'); assert.equal(back[1].amount, '=1+1'); assert.equal(fromValues('inv', []).length, 0);
  assert.equal(fromValues('leads', [['name', 'id'], ['A', 'l9']])[0].id, 'l9'); // column order alag ho tab bhi header se
});
