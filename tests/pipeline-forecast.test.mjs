import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateDeal,
  computeMonthlyForecast,
  parsePipelineConfig,
  validateStageConfig,
  toIstDateStr,
  calibrateStages,
} from '../lib/server/pipeline-forecast.js';

const TODAY = '2026-12-28';

const FIXTURE_DEALS = [
  {
    id: 'D1',
    name: 'D1 Deal',
    stage: 'Negotiation',
    status: 'open',
    amount: 500000,
    ownerId: 'u1',
    entered_stage_at: '2026-12-20',
    last_activity_at: '2026-12-26',
    expected_close_date: '2026-12-31',
    close_date_push_count: 0,
  },
  {
    id: 'D2',
    name: 'D2 Deal',
    stage: 'Proposal',
    status: 'open',
    amount: 800000,
    ownerId: 'u1',
    entered_stage_at: '2026-11-30',
    last_activity_at: '2026-12-05',
    expected_close_date: '2026-12-30',
    close_date_push_count: 1,
  },
  {
    id: 'D3',
    name: 'D3 Deal',
    stage: 'Verbal',
    status: 'open',
    amount: 200000,
    ownerId: 'u2',
    entered_stage_at: '2026-12-26',
    last_activity_at: '2026-12-27',
    expected_close_date: '2026-12-29',
    close_date_push_count: 0,
  },
  {
    id: 'D4',
    name: 'D4 Deal',
    stage: 'Qualified',
    status: 'open',
    amount: 300000,
    ownerId: 'u2',
    entered_stage_at: '2026-12-01',
    last_activity_at: '2026-12-22',
    expected_close_date: '2027-01-15',
    close_date_push_count: 0,
  },
  {
    id: 'D5',
    name: 'D5 Deal',
    stage: 'Won',
    status: 'won',
    amount: 400000,
    ownerId: 'u1',
    closed_at: '2026-12-10',
    close_date_push_count: 0,
  },
  {
    id: 'D6',
    name: 'D6 Deal',
    stage: 'Proposal',
    status: 'open',
    amount: 100000,
    ownerId: 'u2',
    entered_stage_at: '2026-12-18',
    last_activity_at: '2026-12-19',
    expected_close_date: '2026-12-20',
    close_date_push_count: 0,
  },
];

test('Section 11 fixture: D1-D6 ageing, status, p and December 2026 forecast', () => {
  const evals = Object.fromEntries(FIXTURE_DEALS.map(d => [d.id, evaluateDeal(d, { today: TODAY })]));

  assert.equal(evals.D1.days_in_stage, 8);
  assert.equal(evals.D1.age_status, 'Warning');
  assert.equal(evals.D1.p, 0.75);

  assert.equal(evals.D2.days_in_stage, 28);
  assert.equal(evals.D2.age_status, 'Stuck');
  assert.equal(evals.D2.p, 0.27);

  assert.equal(evals.D3.days_in_stage, 2);
  assert.equal(evals.D3.age_status, 'Healthy');
  assert.equal(evals.D3.p, 0.90);

  assert.equal(evals.D4.days_in_stage, 27);
  assert.equal(evals.D4.age_status, 'Critical');

  assert.equal(evals.D6.days_in_stage, 10);
  assert.equal(evals.D6.age_status, 'Healthy');
  assert.equal(evals.D6.is_overdue, true);

  const dec = computeMonthlyForecast(FIXTURE_DEALS, { month: '2026-12', today: TODAY });
  assert.equal(dec.won, 400000);
  assert.equal(dec.pipeline, 1900000);
  assert.equal(dec.expected, 1171000);
  assert.equal(dec.commit, 1100000);
  assert.equal(dec.best_case, 1900000);
  assert.equal(dec.overdue.length, 1);
  assert.equal(dec.overdue[0].id, 'D6');
  assert.equal(dec.overdue_total, 100000);

  // Explain sums must match forecast totals
  assert.equal(dec.explain.pipeline.reduce((s, d) => s + d.amount, 0), dec.pipeline);
  assert.equal(dec.explain.commit.reduce((s, d) => s + d.amount, 0), dec.commit);
  assert.equal(dec.explain.best_case.reduce((s, d) => s + d.amount, 0), dec.best_case);
  assert.equal(dec.explain.expected.reduce((s, d) => s + (d.status === 'won' ? d.amount : d.expected_amount), 0), dec.expected);

  // D4 belongs to January 2027, not December 2026
  const jan = computeMonthlyForecast(FIXTURE_DEALS, { month: '2027-01', today: TODAY });
  assert.equal(jan.pipeline, 300000);
  assert.equal(jan.explain.pipeline.map(d => d.id).includes('D4'), true);
});

test('Boundary tests: r = 0.75, 1, 2 and > 2', () => {
  const mk = (days, sla = 20) =>
    evaluateDeal(
      { id: 'B', stage: 'Proposal', status: 'open', amount: 100000, entered_stage_at: '2026-12-01', last_activity_at: '2026-12-01' },
      {
        today: new Date(Date.parse('2026-12-01T00:00:00Z') + days * 86400000).toISOString().slice(0, 10),
        config: parsePipelineConfig({ stages: { Proposal: { order: 3, default_probability: 0.5, sla_days: sla } } }),
      },
    );

  assert.equal(mk(14, 20).age_status, 'Healthy'); // r = 0.70
  assert.equal(mk(15, 20).age_status, 'Warning'); // r = 0.75 exact
  assert.equal(mk(20, 20).age_status, 'Warning'); // r = 1.00 exact
  assert.equal(mk(40, 20).age_status, 'Stuck');   // r = 2.00 exact
  assert.equal(mk(41, 20).age_status, 'Critical'); // r = 2.05 > 2
});

test('IST midnight, year boundary, missing history (age_estimated), zero sla_days, and empty deals', () => {
  // 2026-12-27T18:30:00Z is 2026-12-28 00:00:00 IST
  assert.equal(toIstDateStr(new Date('2026-12-27T18:30:00Z')), '2026-12-28');
  assert.equal(toIstDateStr(new Date('2026-12-31T18:30:00Z')), '2027-01-01');

  // Missing stage history falls back to updatedAt/createdAt and sets age_estimated = true
  const noHist = evaluateDeal(
    { id: 'NH', stage: 'Proposal', status: 'open', amount: 50000, updatedAt: '2026-12-18T10:00:00Z' },
    { today: TODAY },
  );
  assert.equal(noHist.age_estimated, true);
  assert.equal(noHist.days_in_stage, 10);

  // Zero sla_days must be rejected
  assert.throws(() => validateStageConfig({ Proposal: { default_probability: 0.5, sla_days: 0 } }), /greater than 0/);
  assert.throws(() => validateStageConfig({ Proposal: { default_probability: 0.5, sla_days: -5 } }), /greater than 0/);

  // Empty deals
  const emptyFc = computeMonthlyForecast([], { month: '2026-12', today: TODAY });
  assert.equal(emptyFc.won, 0);
  assert.equal(emptyFc.pipeline, 0);
  assert.equal(emptyFc.expected, 0);
  assert.equal(emptyFc.commit, 0);
  assert.equal(emptyFc.best_case, 0);
});

test('Calibration suggests probability & 75th percentile SLA only when n >= 30', () => {
  const small = Array.from({ length: 20 }, (_, i) => ({ stage: 'Proposal', won: i % 2 === 0, daysInStage: 10 }));
  assert.equal(calibrateStages(small).length, 0);

  const enough = Array.from({ length: 40 }, (_, i) => ({ stage: 'Proposal', won: i < 30, daysInStage: i + 1 }));
  const sug = calibrateStages(enough);
  assert.equal(sug.length, 1);
  assert.equal(sug[0].stage, 'Proposal');
  // (30 + 20 * 0.5) / (40 + 20) = 40 / 60 = 0.67
  assert.equal(sug[0].suggestedProbability, 0.67);
  assert.ok(sug[0].suggestedSlaDays > 0);
});

test('Past months use actuals and saved snapshots; role scoping filters by owner', () => {
  const past = computeMonthlyForecast(FIXTURE_DEALS, {
    month: '2026-11',
    today: TODAY,
    snapshots: [{ snapshotDate: '2026-11-30', month: '2026-11', pipeline: 900000, expected: 450000, commit: 300000, bestCase: 700000, won: 200000 }],
  });
  assert.equal(past.isPastMonth, true);
  assert.equal(past.expected, 450000);
  assert.equal(past.pipeline, 900000);

  // Role scoping: u1 only sees D1, D2, D5
  const u1Deals = FIXTURE_DEALS.filter(d => d.ownerId === 'u1');
  const u1Dec = computeMonthlyForecast(u1Deals, { month: '2026-12', today: TODAY });
  assert.equal(u1Dec.won, 400000);
  assert.equal(u1Dec.pipeline, 1700000);
  assert.equal(u1Dec.expected, 400000 + 375000 + 216000);
});
