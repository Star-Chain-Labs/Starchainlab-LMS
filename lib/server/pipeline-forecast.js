// Shared pure calculation & config module for Stage Ageing, Stuck Deals Alert, and Revenue Forecast.
// Timezone: Asia/Kolkata (+05:30). Money: integer INR (or paise), never float accumulation errors.

export const IST_OFFSET_MS = 19800000;

export const DEFAULT_STAGE_SETTINGS = {
  // Spec stages
  Lead: { order: 1, default_probability: 0.10, sla_days: 7, next_action: 'Reach out and qualify the requirement' },
  Qualified: { order: 2, default_probability: 0.25, sla_days: 10, next_action: 'Share solution scope and prepare proposal' },
  Proposal: { order: 3, default_probability: 0.50, sla_days: 14, next_action: 'Follow up on the proposal and book a review call' },
  Negotiation: { order: 4, default_probability: 0.75, sla_days: 10, next_action: 'Address commercial objections and confirm close date' },
  Verbal: { order: 5, default_probability: 0.90, sla_days: 7, next_action: 'Send final invoice / payment link to close' },
  // CRM native stages mapped cleanly
  New: { order: 1, default_probability: 0.10, sla_days: 7, next_action: 'Make first contact and qualify the lead' },
  Contacted: { order: 2, default_probability: 0.25, sla_days: 10, next_action: 'Schedule discovery call or demo' },
  Interested: { order: 3, default_probability: 0.40, sla_days: 10, next_action: 'Prepare and send quotation / proposal' },
};

export const DEFAULT_FORECAST_CONFIG = {
  ageFactors: [
    { maxRatio: 1, factor: 1.0 },
    { maxRatio: 2, factor: 0.75 },
    { maxRatio: Infinity, factor: 0.5 },
  ],
  activityStaleDays: 14,
  activityStaleFactor: 0.8,
  slipPenaltyPerPush: 0.1,
  slipMinFactor: 0.6,
  commitThreshold: 0.70,
  bestCaseThreshold: 0.25,
};

export function toIstDateStr(input) {
  if (!input) return '';
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    return input.trim();
  }
  const dt = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(dt.getTime())) return '';
  return new Date(dt.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function diffIstDays(fromInput, toInput) {
  const a = toIstDateStr(fromInput);
  const b = toIstDateStr(toInput);
  if (!a || !b) return 0;
  const msA = Date.parse(`${a}T00:00:00Z`);
  const msB = Date.parse(`${b}T00:00:00Z`);
  return Math.max(0, Math.round((msB - msA) / 86400000));
}

export function validateStageConfig(stagesObj = {}) {
  const out = {};
  for (const [name, cfg] of Object.entries(stagesObj || {})) {
    const sla = Number(cfg?.sla_days);
    const prob = Number(cfg?.default_probability);
    if (!Number.isFinite(sla) || sla <= 0) {
      throw new Error(`Invalid sla_days for stage "${name}": must be greater than 0`);
    }
    if (!Number.isFinite(prob) || prob < 0 || prob > 1) {
      throw new Error(`Invalid default_probability for stage "${name}": must be between 0 and 1`);
    }
    out[name] = {
      order: Number(cfg?.order || 99),
      default_probability: prob,
      sla_days: Math.round(sla),
      next_action: String(cfg?.next_action || '').trim(),
    };
  }
  return out;
}

export function parsePipelineConfig(raw) {
  const def = {
    stages: { ...DEFAULT_STAGE_SETTINGS },
    factors: { ...DEFAULT_FORECAST_CONFIG },
    monthlyTargets: {},
  };
  if (!raw) return def;
  try {
    const j = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (j && typeof j === 'object') {
      const mergedStages = { ...DEFAULT_STAGE_SETTINGS };
      if (j.stages && typeof j.stages === 'object') {
        const validated = validateStageConfig(j.stages);
        Object.assign(mergedStages, validated);
      }
      return {
        stages: mergedStages,
        factors: { ...DEFAULT_FORECAST_CONFIG, ...(j.factors || {}) },
        monthlyTargets: j.monthlyTargets && typeof j.monthlyTargets === 'object' ? j.monthlyTargets : {},
      };
    }
  } catch (e) {
    if (/Invalid (sla_days|default_probability)/.test(e?.message || '')) throw e;
  }
  return def;
}

export function classifyAgeStatus(r) {
  if (r < 0.75) return 'Healthy';
  if (r <= 1) return 'Warning';
  if (r <= 2) return 'Stuck';
  return 'Critical';
}

export function computeAgeFactor(r, factors = DEFAULT_FORECAST_CONFIG) {
  const table = Array.isArray(factors?.ageFactors) && factors.ageFactors.length
    ? factors.ageFactors
    : DEFAULT_FORECAST_CONFIG.ageFactors;
  for (const row of table) {
    if (r <= row.maxRatio) return Number(row.factor);
  }
  return 0.5;
}

export function deriveDealStatus(deal) {
  const explicit = String(deal?.status || '').toLowerCase();
  if (explicit === 'won' || explicit === 'lost' || explicit === 'open') return explicit;
  const st = String(deal?.stage || deal?.stage_id || '').toLowerCase();
  if (st === 'won') return 'won';
  if (st === 'lost') return 'lost';
  return 'open';
}

export function evaluateDeal(deal, { today = toIstDateStr(new Date()), config = parsePipelineConfig() } = {}) {
  const todayIst = toIstDateStr(today);
  const status = deriveDealStatus(deal);
  const stageName = String(deal?.stage_id || deal?.stage || 'New');
  const amount = Math.max(0, Math.round(Number(deal?.amount ?? deal?.value ?? 0)));
  const createdIst = toIstDateStr(deal?.created_at || deal?.createdAt || todayIst);
  const totalDaysOpen = diffIstDays(createdIst, todayIst);

  const stageCfg = config.stages[stageName] || {
    order: 99,
    default_probability: 0.1,
    sla_days: 14,
    next_action: `Follow up on ${stageName} stage`,
  };
  if (!stageCfg.sla_days || stageCfg.sla_days <= 0) {
    throw new Error(`Invalid sla_days for stage "${stageName}": must be greater than 0`);
  }

  const enteredRaw = deal?.entered_stage_at || deal?.enteredStageAt || deal?.stageEnteredAt;
  const ageEstimated = !enteredRaw;
  const fallbackEntry = deal?.updated_at || deal?.updatedAt || deal?.created_at || deal?.createdAt || todayIst;
  const enteredIst = toIstDateStr(enteredRaw || fallbackEntry);

  const daysInStage = status === 'open' ? diffIstDays(enteredIst, todayIst) : 0;
  const r = status === 'open' ? daysInStage / stageCfg.sla_days : 0;
  const ageStatus = status === 'open' ? classifyAgeStatus(r) : 'Closed';

  const lastActRaw = deal?.last_activity_at || deal?.lastActivityAt;
  const daysSinceLastActivity = lastActRaw ? diffIstDays(lastActRaw, todayIst) : null;

  const pushCount = Math.max(0, Math.round(Number(deal?.close_date_push_count ?? deal?.closeDatePushCount ?? 0)));
  const ageFactor = computeAgeFactor(r, config.factors);
  const staleThreshold = Number(config.factors?.activityStaleDays ?? 14);
  const activityFactor = (daysSinceLastActivity === null || daysSinceLastActivity > staleThreshold)
    ? Number(config.factors?.activityStaleFactor ?? 0.8)
    : 1.0;
  const slipFactor = Math.max(
    Number(config.factors?.slipMinFactor ?? 0.6),
    Number((1 - Number(config.factors?.slipPenaltyPerPush ?? 0.1) * pushCount).toFixed(4)),
  );

  const stageProb = Number(stageCfg.default_probability);
  const p = status === 'won'
    ? 1
    : status === 'lost'
      ? 0
      : Number((stageProb * ageFactor * activityFactor * slipFactor).toFixed(6));

  const priority = status === 'open'
    ? Math.round(amount * stageProb * Math.min(r, 3))
    : 0;

  const reasonParts = [];
  if (status === 'open') {
    reasonParts.push(`${daysInStage} days in ${stageName} (limit ${stageCfg.sla_days})`);
    if (daysSinceLastActivity === null) reasonParts.push('no recorded activity');
    else if (daysSinceLastActivity > 0) reasonParts.push(`no activity for ${daysSinceLastActivity} days`);
    if (pushCount > 0) reasonParts.push(`close date pushed ${pushCount}x`);
  }

  const closeDate = toIstDateStr(deal?.expected_close_date || deal?.expectedCloseDate || '');
  const isOverdue = status === 'open' && Boolean(closeDate) && closeDate < todayIst;

  return {
    id: deal.id,
    name: deal.name || '',
    account: deal.account || deal.source || '',
    owner_id: deal.owner_id || deal.ownerId || '',
    owner: deal.owner || '',
    amount,
    stage: stageName,
    status,
    expected_close_date: closeDate,
    closed_at: toIstDateStr(deal?.closed_at || deal?.closedAt || ''),
    last_activity_at: toIstDateStr(lastActRaw || ''),
    close_date_push_count: pushCount,
    entered_stage_at: enteredIst,
    age_estimated: ageEstimated,
    days_in_stage: daysInStage,
    sla_days: stageCfg.sla_days,
    r: Number(r.toFixed(4)),
    age_status: ageStatus,
    priority,
    total_days_open: totalDaysOpen,
    days_since_last_activity: daysSinceLastActivity,
    is_overdue: isOverdue,
    stage_probability: stageProb,
    age_factor: ageFactor,
    activity_factor: activityFactor,
    slip_factor: slipFactor,
    p,
    expected_amount: Math.round(amount * p),
    reason: reasonParts.join(', '),
    next_action: stageCfg.next_action || `Follow up on ${stageName}`,
  };
}

export function computeMonthlyForecast(deals = [], { month, today = toIstDateStr(new Date()), config = parsePipelineConfig(), snapshots = [] } = {}) {
  const todayIst = toIstDateStr(today);
  const targetMonth = /^\d{4}-\d{2}$/.test(String(month || '')) ? String(month) : todayIst.slice(0, 7);
  const currentMonth = todayIst.slice(0, 7);
  const evaluated = (deals || []).map(d => evaluateDeal(d, { today: todayIst, config }));

  const wonDeals = evaluated.filter(d => d.status === 'won' && d.closed_at && d.closed_at.slice(0, 7) === targetMonth);
  const won = wonDeals.reduce((s, d) => s + d.amount, 0);

  // Past months show actuals and saved snapshots only
  if (targetMonth < currentMonth) {
    const latestSnap = [...(snapshots || [])]
      .filter(s => s.month === targetMonth)
      .sort((a, b) => String(b.snapshotDate || b.snapshot_date || '').localeCompare(String(a.snapshotDate || a.snapshot_date || '')))[0] || null;
    return {
      month: targetMonth,
      today: todayIst,
      isPastMonth: true,
      won,
      pipeline: latestSnap ? Number(latestSnap.pipeline || won) : won,
      expected: latestSnap ? Number(latestSnap.expected || won) : won,
      commit: latestSnap ? Number(latestSnap.commit || won) : won,
      best_case: latestSnap ? Number(latestSnap.bestCase ?? latestSnap.best_case ?? won) : won,
      overdue: [],
      overdue_total: 0,
      explain: {
        won: wonDeals,
        pipeline: wonDeals,
        expected: wonDeals,
        commit: wonDeals,
        best_case: wonDeals,
      },
      snapshot: latestSnap,
    };
  }

  const openInMonth = evaluated.filter(
    d => d.status === 'open' && d.expected_close_date && d.expected_close_date.slice(0, 7) === targetMonth && d.expected_close_date >= todayIst,
  );
  const overdue = evaluated.filter(d => d.is_overdue);
  const overdueTotal = overdue.reduce((s, d) => s + d.amount, 0);

  const commitTh = Number(config.factors?.commitThreshold ?? 0.70);
  const bestTh = Number(config.factors?.bestCaseThreshold ?? 0.25);

  const commitOpen = openInMonth.filter(d => d.p >= commitTh);
  const bestOpen = openInMonth.filter(d => d.p >= bestTh);

  const pipeline = won + openInMonth.reduce((s, d) => s + d.amount, 0);
  const expected = won + openInMonth.reduce((s, d) => s + d.expected_amount, 0);
  const commit = won + commitOpen.reduce((s, d) => s + d.amount, 0);
  const bestCase = won + bestOpen.reduce((s, d) => s + d.amount, 0);

  return {
    month: targetMonth,
    today: todayIst,
    isPastMonth: false,
    won,
    pipeline,
    expected,
    commit,
    best_case: bestCase,
    overdue,
    overdue_total: overdueTotal,
    explain: {
      won: wonDeals,
      pipeline: [...wonDeals, ...openInMonth],
      expected: [...wonDeals, ...openInMonth],
      commit: [...wonDeals, ...commitOpen],
      best_case: [...wonDeals, ...bestOpen],
    },
  };
}

export function calibrateStages(closedHistory = [], config = parsePipelineConfig()) {
  const stats = new Map();
  for (const row of closedHistory || []) {
    const st = String(row.stage || '');
    if (!st || st === 'Won' || st === 'Lost') continue;
    if (!stats.has(st)) stats.set(st, { n: 0, wins: 0, durations: [] });
    const s = stats.get(st);
    s.n++;
    if (row.won) {
      s.wins++;
      if (Number.isFinite(row.daysInStage) && row.daysInStage >= 0) {
        s.durations.push(row.daysInStage);
      }
    }
  }
  const suggestions = [];
  for (const [stage, s] of stats.entries()) {
    if (s.n < 30) continue;
    const cfg = config.stages[stage];
    if (!cfg) continue;
    const suggestedProb = Number(((s.wins + 20 * cfg.default_probability) / (s.n + 20)).toFixed(2));
    const sortedDur = [...s.durations].sort((a, b) => a - b);
    const p75Idx = sortedDur.length ? Math.min(sortedDur.length - 1, Math.floor(0.75 * (sortedDur.length - 1))) : -1;
    const suggestedSla = p75Idx >= 0 ? Math.max(1, Math.round(sortedDur[p75Idx])) : cfg.sla_days;
    suggestions.push({
      stage,
      sampleSize: s.n,
      wins: s.wins,
      currentProbability: cfg.default_probability,
      suggestedProbability: suggestedProb,
      currentSlaDays: cfg.sla_days,
      suggestedSlaDays: suggestedSla,
    });
  }
  return suggestions;
}
