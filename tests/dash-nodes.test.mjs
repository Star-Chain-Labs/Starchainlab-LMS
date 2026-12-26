import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nodeFromLegacyId,
  queryDataNode,
  evaluateMergeCompatibility,
  buildComparisonResult,
  drillDownNode,
  rollUpNode,
  collapseNodeToRoot,
  zoomTimeGrain,
} from '../lib/dash-nodes.js';

const sampleData = {
  leads: [
    { id: '1', name: 'A', stage: 'Proposal', value: 100000, owner: 'Harshit', source: 'Meta Ad', createdAt: '2026-12-24T10:00:00Z' },
    { id: '2', name: 'B', stage: 'Won', value: 50000, owner: 'Harshit', source: 'WhatsApp', createdAt: '2026-12-25T10:00:00Z' },
  ],
  acts: [
    { id: 'a1', leadId: '1', type: 'call', text: 'Called', at: '2026-12-25T11:00:00Z' },
  ],
  calls: [],
  inv: [],
  payments: [],
};

test('Bug 6: Won Revenue + Open Pipeline share INR axis with diff and ratio', () => {
  const openNode = nodeFromLegacyId('stat:Open pipeline', ['stat:Won revenue']);
  const res = buildComparisonResult(openNode, sampleData);
  assert.equal(res.layoutMode, 'shared_axis');
  assert.equal(res.primary.rawValue, 100000);
  assert.equal(res.extras[0].res.rawValue, 50000);
  assert.equal(res.extras[0].ratioText, '50%');
});

test('Bug 7: Pipeline (INR) + Activity & Leads (count) use dual axis compatibility', () => {
  const actNode = nodeFromLegacyId('chart:activity', ['nav:pipeline']);
  const res = buildComparisonResult(actNode, sampleData);
  assert.equal(res.layoutMode, 'dual_axis');
  assert.equal(res.extras[0].compat.mode, 'dual');
});

test('Incompatible status node produces side_by_side mode and clear explanation', () => {
  const wonNode = nodeFromLegacyId('stat:Won revenue', ['nav:integrations']);
  const res = buildComparisonResult(wonNode, sampleData);
  assert.equal(res.layoutMode, 'side_by_side');
  assert.ok(res.incompatibilityNotes[0].includes('cannot share a numeric axis'));
});

test('More than 6 visible series automatically switches to small_multiples', () => {
  const node = nodeFromLegacyId('stat:Total leads', [
    "stat:Today's leads",
    'stat:Open pipeline',
    'stat:Won revenue',
    'stat:Payments received',
    'stat:Conversion',
    'stat:Overdue',
  ]);
  const res = buildComparisonResult(node, sampleData);
  assert.equal(res.layoutMode, 'small_multiples');
});

test('queryDataNode computes headline and buckets from serializable node', () => {
  const node = nodeFromLegacyId('stat:Total leads');
  const q = queryDataNode(node, sampleData);
  assert.equal(q.rawValue, 2);
  assert.equal(q.timeLabel, 'All Time');
});

test('Onion drill-down, roll-up, collapse-all, and time-grain zoom preserve history', () => {
  const root = nodeFromLegacyId('stat:Total leads');
  const d1 = drillDownNode(root, { filter: { field: 'stage', op: 'eq', value: 'Proposal', label: 'Proposal' } });
  assert.equal(d1.depth, 1);
  assert.equal(d1.history.length, 1);
  assert.equal(queryDataNode(d1, sampleData).rawValue, 1);

  const d2 = zoomTimeGrain(d1, 'in');
  assert.equal(d2.timeGrain, 'hour');
  const up = rollUpNode(d2);
  assert.equal(up.depth, 0);
  assert.equal(collapseNodeToRoot(d1).id, root.id);
});
