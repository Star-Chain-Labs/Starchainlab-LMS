import { db } from './db';
import { getSetting, setSetting, scope } from './services';
import {
  evaluateDeal,
  computeMonthlyForecast,
  parsePipelineConfig,
  validateStageConfig,
  toIstDateStr,
  calibrateStages,
} from './pipeline-forecast';
import { ApiError, bad } from './util';

export const STAGE_CONFIG_KEY = 'pipelineStageConfig';

export async function loadPipelineConfig() {
  const raw = await getSetting(STAGE_CONFIG_KEY, '');
  return parsePipelineConfig(raw);
}

export async function savePipelineConfig(body) {
  const cur = await loadPipelineConfig();
  const nextStages = body?.stages ? validateStageConfig({ ...cur.stages, ...body.stages }) : cur.stages;
  const nextFactors = body?.factors ? { ...cur.factors, ...body.factors } : cur.factors;
  const nextTargets = body?.monthlyTargets && typeof body.monthlyTargets === 'object'
    ? { ...cur.monthlyTargets, ...body.monthlyTargets }
    : cur.monthlyTargets;
  const saved = { stages: nextStages, factors: nextFactors, monthlyTargets: nextTargets };
  await setSetting(STAGE_CONFIG_KEY, JSON.stringify(saved));
  return saved;
}

export async function loadScopedDeals(user, { owner = '' } = {}) {
  const where = { ...scope(user) };
  if (owner && user.role === 'admin') {
    const u = await db.user.findFirst({
      where: { OR: [{ id: owner }, { name: { equals: owner, mode: 'insensitive' } }] },
      select: { id: true },
    });
    if (u) where.ownerId = u.id;
    else return [];
  }

  const leads = await db.lead.findMany({
    where,
    include: { owner: { select: { id: true, name: true } } },
  });
  if (!leads.length) return [];

  const leadIds = leads.map(l => l.id);
  const [stageHistRows, actRows, alertRows] = await Promise.all([
    db.dealStageHistory
      ? db.dealStageHistory.findMany({
          where: { dealId: { in: leadIds } },
          orderBy: { changedAt: 'desc' },
        }).catch(() => [])
      : [],
    db.activity.findMany({
      where: { leadId: { in: leadIds } },
      orderBy: { at: 'desc' },
      select: { leadId: true, type: true, at: true },
    }),
    db.dealAlert
      ? db.dealAlert.findMany({
          where: { dealId: { in: leadIds } },
          orderBy: { createdAt: 'desc' },
        }).catch(() => [])
      : [],
  ]);

  const latestEntryByDeal = new Map();
  for (const h of stageHistRows) {
    if (!latestEntryByDeal.has(h.dealId)) latestEntryByDeal.set(h.dealId, h);
  }

  const latestActByDeal = new Map();
  const latestStageActByDeal = new Map();
  for (const a of actRows) {
    if (!latestActByDeal.has(a.leadId)) latestActByDeal.set(a.leadId, a.at);
    if (a.type === 'stage' && !latestStageActByDeal.has(a.leadId)) latestStageActByDeal.set(a.leadId, a.at);
  }

  const latestAlertByDeal = new Map();
  for (const al of alertRows) {
    if (!latestAlertByDeal.has(al.dealId)) latestAlertByDeal.set(al.dealId, al);
  }

  return leads.map((l) => {
    const sh = latestEntryByDeal.get(l.id);
    const entered = sh?.changedAt || latestStageActByDeal.get(l.id) || null;
    const al = latestAlertByDeal.get(l.id) || null;
    return {
      ...l,
      owner_id: l.ownerId,
      owner: l.owner?.name || '',
      amount: l.value,
      stage_id: l.stage,
      entered_stage_at: entered,
      stage_entry_id: sh?.id || '',
      last_activity_at: l.lastActivityAt || latestActByDeal.get(l.id) || null,
      expected_close_date: l.expectedCloseDate || l.follow || '',
      snoozed_until: al?.snoozedUntil ? al.snoozedUntil.toISOString() : '',
      snooze_reason: al?.snoozeReason || '',
    };
  });
}

export async function getPipelineAgeing(user, { owner = '', stage = '', status = '', sort = 'priority', page = 1, pageSize = 20 } = {}) {
  const [config, deals] = await Promise.all([loadPipelineConfig(), loadScopedDeals(user, { owner })]);
  const today = toIstDateStr(new Date());
  const nowMs = Date.now();

  const evaluated = deals
    .map(d => {
      const ev = evaluateDeal(d, { today, config });
      const snoozed = d.snoozed_until && Date.parse(d.snoozed_until) > nowMs;
      return {
        ...ev,
        stage_entry_id: d.stage_entry_id || '',
        snoozed_until: snoozed ? d.snoozed_until : '',
        snooze_reason: snoozed ? d.snooze_reason : '',
        is_snoozed: Boolean(snoozed),
      };
    })
    .filter(d => d.status === 'open');

  // Heatmap: stage x age_status (count + value) across all open deals
  const heatmap = {};
  for (const d of evaluated) {
    if (!heatmap[d.stage]) {
      heatmap[d.stage] = {
        Healthy: { count: 0, value: 0 },
        Warning: { count: 0, value: 0 },
        Stuck: { count: 0, value: 0 },
        Critical: { count: 0, value: 0 },
      };
    }
    if (heatmap[d.stage][d.age_status]) {
      heatmap[d.stage][d.age_status].count++;
      heatmap[d.stage][d.age_status].value += d.amount;
    }
  }

  let filtered = evaluated;
  if (stage) filtered = filtered.filter(d => d.stage.toLowerCase() === String(stage).toLowerCase());
  if (status) filtered = filtered.filter(d => d.age_status.toLowerCase() === String(status).toLowerCase());

  if (sort === 'days') filtered.sort((a, b) => b.days_in_stage - a.days_in_stage || b.priority - a.priority);
  else if (sort === 'amount') filtered.sort((a, b) => b.amount - a.amount);
  else filtered.sort((a, b) => b.priority - a.priority || b.days_in_stage - a.days_in_stage);

  const pg = Math.max(1, Number(page) || 1);
  const ps = Math.max(1, Math.min(100, Number(pageSize) || 20));
  const total = filtered.length;
  const items = filtered.slice((pg - 1) * ps, pg * ps);

  return {
    today,
    total,
    page: pg,
    pageSize: ps,
    totalPages: Math.max(1, Math.ceil(total / ps)),
    counts: {
      Healthy: evaluated.filter(d => d.age_status === 'Healthy').length,
      Warning: evaluated.filter(d => d.age_status === 'Warning').length,
      Stuck: evaluated.filter(d => d.age_status === 'Stuck').length,
      Critical: evaluated.filter(d => d.age_status === 'Critical').length,
    },
    heatmap,
    items,
  };
}

export async function getPipelineForecast(user, { month = '', owner = '' } = {}) {
  const today = toIstDateStr(new Date());
  const targetMonth = /^\d{4}-\d{2}$/.test(String(month || '')) ? String(month) : today.slice(0, 7);
  const [config, deals, snapshots] = await Promise.all([
    loadPipelineConfig(),
    loadScopedDeals(user, { owner }),
    db.forecastSnapshot
      ? db.forecastSnapshot.findMany({ where: { month: targetMonth } }).catch(() => [])
      : [],
  ]);

  const fc = computeMonthlyForecast(deals, { month: targetMonth, today, config, snapshots });

  // Days left in month (IST)
  const [yy, mm] = targetMonth.split('-').map(Number);
  const lastDay = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  const todayDay = today.slice(0, 7) === targetMonth ? Number(today.slice(8, 10)) : (targetMonth > today.slice(0, 7) ? 0 : lastDay);
  const daysLeft = Math.max(0, lastDay - todayDay);

  const targetAmt = Number(config.monthlyTargets?.[targetMonth] || 0);
  const gap = targetAmt > 0 ? Math.max(0, targetAmt - fc.expected) : 0;

  // Breakdown by owner & stage for charts
  const byOwnerMap = new Map();
  const byStageMap = new Map();
  for (const d of fc.explain.expected) {
    const ow = d.owner || 'Unassigned';
    const curO = byOwnerMap.get(ow) || { owner: ow, won: 0, expected: 0, pipeline: 0 };
    curO.pipeline += d.amount;
    if (d.status === 'won') curO.won += d.amount;
    curO.expected += d.status === 'won' ? d.amount : d.expected_amount;
    byOwnerMap.set(ow, curO);

    const st = d.stage || 'New';
    const curS = byStageMap.get(st) || { stage: st, expected: 0, pipeline: 0, count: 0 };
    curS.count++;
    curS.pipeline += d.amount;
    curS.expected += d.status === 'won' ? d.amount : d.expected_amount;
    byStageMap.set(st, curS);
  }

  return {
    ...fc,
    days_left: daysLeft,
    target: targetAmt,
    gap,
    byOwner: [...byOwnerMap.values()].sort((a, b) => b.expected - a.expected),
    byStage: [...byStageMap.values()],
  };
}

export async function getForecastTrend(user, { month = '' } = {}) {
  const today = toIstDateStr(new Date());
  const targetMonth = /^\d{4}-\d{2}$/.test(String(month || '')) ? String(month) : today.slice(0, 7);
  const ownerKey = user.role === 'admin' ? 'ALL' : user.id;
  const rows = db.forecastSnapshot
    ? await db.forecastSnapshot.findMany({
        where: { month: targetMonth, ownerId: ownerKey },
        orderBy: { snapshotDate: 'asc' },
      }).catch(() => [])
    : [];
  return { month: targetMonth, snapshots: rows };
}

export async function snoozeDealAlert(user, dealId, { until, reason = '' } = {}) {
  const lead = await db.lead.findFirst({ where: { id: String(dealId || ''), ...scope(user) }, select: { id: true } });
  if (!lead) throw new ApiError(404, 'Deal not found');
  const untilDt = new Date(until);
  if (Number.isNaN(untilDt.getTime()) || untilDt.getTime() <= Date.now()) {
    throw bad('Valid future snooze date/time is required');
  }
  const cleanReason = String(reason || '').trim().slice(0, 240);
  if (!cleanReason) throw bad('Snooze reason is required');

  const latestStage = db.dealStageHistory
    ? await db.dealStageHistory.findFirst({ where: { dealId: lead.id }, orderBy: { changedAt: 'desc' } }).catch(() => null)
    : null;

  const existing = await db.dealAlert.findFirst({
    where: { dealId: lead.id, stageEntryId: latestStage?.id || '' },
  });
  if (existing) {
    return db.dealAlert.update({
      where: { id: existing.id },
      data: { snoozedUntil: untilDt, snoozeReason: cleanReason },
    });
  }
  return db.dealAlert.create({
    data: {
      dealId: lead.id,
      stageEntryId: latestStage?.id || '',
      severity: 'Stuck',
      snoozedUntil: untilDt,
      snoozeReason: cleanReason,
    },
  });
}

export async function getCalibrationSuggestions() {
  const config = await loadPipelineConfig();
  if (!db.dealStageHistory) return [];
  const closedLeads = await db.lead.findMany({
    where: { stage: { in: ['Won', 'Lost'] } },
    select: { id: true, stage: true },
  });
  if (!closedLeads.length) return [];
  const wonMap = new Map(closedLeads.map(l => [l.id, l.stage === 'Won']));
  const hist = await db.dealStageHistory.findMany({
    where: { dealId: { in: [...wonMap.keys()] } },
    orderBy: { changedAt: 'asc' },
  });
  const byDeal = new Map();
  for (const h of hist) {
    if (!byDeal.has(h.dealId)) byDeal.set(h.dealId, []);
    byDeal.get(h.dealId).push(h);
  }
  const rows = [];
  for (const [dealId, arr] of byDeal.entries()) {
    const won = wonMap.get(dealId);
    for (let i = 0; i < arr.length; i++) {
      const cur = arr[i];
      const next = arr[i + 1];
      const daysInStage = next
        ? Math.max(0, Math.round((new Date(next.changedAt) - new Date(cur.changedAt)) / 86400000))
        : 0;
      rows.push({ stage: cur.toStageId, won, daysInStage });
    }
  }
  return calibrateStages(rows, config);
}

export async function runPipelineJobs() {
  const istMs = Date.now() + 19800000;
  const ist = new Date(istMs);
  const todayIst = ist.toISOString().slice(0, 10);
  const curMonth = todayIst.slice(0, 7);
  const hh = ist.getUTCHours();
  const mm = ist.getUTCMinutes();
  const dayOfWeek = ist.getUTCDay(); // 1 = Monday

  const [config, users] = await Promise.all([
    loadPipelineConfig(),
    db.user.findMany({ where: { active: true }, select: { id: true, name: true, email: true, role: true } }),
  ]);

  let criticalAlertsSent = 0;
  let ownerDigestsSent = 0;
  let teamDigestSent = false;
  let snapshotSaved = false;

  // 1. Load all open deals across active owners
  const allDeals = await loadScopedDeals({ role: 'admin' });
  const evaluated = allDeals.map(d => evaluateDeal(d, { today: todayIst, config }));
  const nowMs = Date.now();

  // 2. Immediate Critical alerts (once per deal + stageEntryId, respecting snooze)
  if (db.dealAlert) {
    const criticals = evaluated.filter(d => d.status === 'open' && d.age_status === 'Critical');
    for (const d of criticals) {
      const rawDeal = allDeals.find(x => x.id === d.id);
      const entryId = rawDeal?.stage_entry_id || d.entered_stage_at || 'est';
      const existing = await db.dealAlert.findFirst({
        where: { dealId: d.id, stageEntryId: entryId },
      }).catch(() => null);
      if (existing?.sentAt) continue;
      if (existing?.snoozedUntil && new Date(existing.snoozedUntil).getTime() > nowMs) continue;

      if (existing) {
        await db.dealAlert.update({ where: { id: existing.id }, data: { severity: 'Critical', sentAt: new Date() } }).catch(() => {});
      } else {
        await db.dealAlert.create({
          data: { dealId: d.id, stageEntryId: entryId, severity: 'Critical', sentAt: new Date() },
        }).catch(() => {});
      }
      await db.notification.create({
        data: {
          key: `deal_crit:${d.id}:${entryId}`,
          userId: d.owner_id,
          kind: 'deal_critical',
          leadId: d.id,
          text: `Critical Deal Alert: ${d.name} (${d.stage}, ${d.days_in_stage}d / SLA ${d.sla_days}d) — ${d.next_action}`,
        },
      }).catch(() => {});
      criticalAlertsSent++;
    }
  }

  // 3. Daily 09:00 IST owner digest (Stuck & Critical, idempotent per day)
  if (hh >= 9) {
    for (const u of users) {
      const dKey = `digest:owner:${u.id}:${todayIst}`;
      if (await getSetting(dKey, '')) continue;
      const stuck = evaluated
        .filter(d => d.owner_id === u.id && d.status === 'open' && (d.age_status === 'Stuck' || d.age_status === 'Critical'))
        .sort((a, b) => b.priority - a.priority);
      if (stuck.length) {
        await db.notification.create({
          data: {
            key: dKey,
            userId: u.id,
            kind: 'deal_digest',
            text: `Daily Stuck Deals (${stuck.length}): ${stuck.slice(0, 3).map(d => `${d.name} (${d.days_in_stage}d)`).join(', ')}`,
          },
        }).catch(() => {});
        if (u.email && !/@starchainlab\.com$/i.test(u.email)) {
          import('./gmail').then(gm => gm.sendMail(u.id, {
            to: u.email,
            subject: `Daily Stuck Deals Digest (${todayIst}) — ${stuck.length} deal(s)`,
            body: stuck.map(d => `- ${d.name} [${d.age_status}] (${d.stage}, ${d.days_in_stage}d/${d.sla_days}d): ${d.next_action}`).join('\n'),
          }).catch(() => {})).catch(() => {});
        }
        ownerDigestsSent++;
      }
      await setSetting(dKey, '1').catch(() => {});
    }
  }

  // 4. Monday 09:00 IST team summary for admins
  if (dayOfWeek === 1 && hh >= 9) {
    const tKey = `digest:team:${todayIst}`;
    if (!(await getSetting(tKey, ''))) {
      const stuckAll = evaluated.filter(d => d.status === 'open' && (d.age_status === 'Stuck' || d.age_status === 'Critical'));
      const admins = users.filter(u => u.role === 'admin');
      for (const a of admins) {
        await db.notification.create({
          data: {
            key: `${tKey}:${a.id}`,
            userId: a.id,
            kind: 'team_digest',
            text: `Weekly Pipeline Summary: ${stuckAll.length} Stuck/Critical deals across team.`,
          },
        }).catch(() => {});
      }
      await setSetting(tKey, '1').catch(() => {});
      teamDigestSent = true;
    }
  }

  // 5. Daily 23:55 IST forecast snapshot (idempotent)
  if ((hh === 23 && mm >= 55) || !(await db.forecastSnapshot?.findFirst({ where: { snapshotDate: todayIst, month: curMonth, ownerId: 'ALL' } }).catch(() => null))) {
    if (db.forecastSnapshot && hh === 23 && mm >= 55) {
      const fc = computeMonthlyForecast(allDeals, { month: curMonth, today: todayIst, config });
      await db.forecastSnapshot.upsert({
        where: { snapshotDate_month_ownerId: { snapshotDate: todayIst, month: curMonth, ownerId: 'ALL' } },
        update: { pipeline: fc.pipeline, expected: fc.expected, commit: fc.commit, bestCase: fc.best_case, won: fc.won },
        create: { snapshotDate: todayIst, month: curMonth, ownerId: 'ALL', pipeline: fc.pipeline, expected: fc.expected, commit: fc.commit, bestCase: fc.best_case, won: fc.won },
      }).catch(() => {});
      snapshotSaved = true;
    }
  }

  return { ok: true, criticalAlertsSent, ownerDigestsSent, teamDigestSent, snapshotSaved };
}
