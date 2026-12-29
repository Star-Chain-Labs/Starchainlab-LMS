import { computeMetricSeries, extractItemDay, extractItemTimestamp } from './dash-series.js';

export const TIME_GRAINS = ['month', 'week', 'day', 'hour'];

export const AVAILABLE_BREAKDOWNS = {
  leads: ['stage', 'priority', 'owner', 'source', 'day'],
  calls: ['status', 'owner', 'day', 'hour'],
  activities: ['status', 'day', 'hour'],
  payments: ['day', 'owner'],
  billing: ['status', 'day'],
  quotations: ['status', 'day'],
  followups: ['priority', 'owner', 'stage', 'day'],
  ads: ['campaign'],
  wa: ['status'],
};

export function drillDownNode(node, { filter = null, groupBy = null, timeGrain = null, label = null } = {}) {
  if (
    filter &&
    (node.filters || []).some(
      (f) => f.field === filter.field && String(f.value) === String(filter.value),
    )
  ) {
    return node;
  }
  const snapshot = { ...node, history: undefined };
  const nextFilters = filter
    ? [...(node.filters || []).filter((f) => f.field !== filter.field), filter]
    : [...(node.filters || [])];
  const nextGrain = timeGrain || (filter?.field === 'day' ? 'hour' : node.timeGrain);
  const nextGroup =
    groupBy ||
    (filter?.value === 'Overdue'
      ? 'age'
      : filter?.field === 'day'
        ? 'hour'
        : filter?.field === 'hour'
          ? 'owner'
          : filter?.field === 'source'
            ? 'stage'
            : filter?.field === 'stage'
              ? 'owner'
              : filter?.field === 'owner'
                ? 'stage'
                : node.groupBy);
  return {
    ...node,
    id: `${node.id}::${filter ? `${filter.field}=${filter.value}` : 'drill'}::${(node.depth || 0) + 1}`,
    label: label || (filter ? `${node.label} · ${filter.label || filter.value}` : node.label),
    filters: nextFilters,
    groupBy: nextGroup,
    timeGrain: nextGrain,
    depth: (node.depth || 0) + 1,
    history: [...(node.history || []), snapshot],
  };
}

export function rollUpNode(node) {
  const hist = node?.history || [];
  if (!hist.length) return node;
  const prev = hist[hist.length - 1];
  return {
    ...prev,
    history: hist.slice(0, -1),
  };
}

export function collapseNodeToRoot(node) {
  const hist = node?.history || [];
  if (!hist.length) return node;
  return {
    ...hist[0],
    history: [],
  };
}

export function zoomTimeGrain(node, direction = 'in') {
  const curIdx = TIME_GRAINS.indexOf(node.timeGrain || 'day');
  const idx = curIdx === -1 ? 2 : curIdx;
  const nextIdx = direction === 'in' ? Math.min(TIME_GRAINS.length - 1, idx + 1) : Math.max(0, idx - 1);
  const nextGrain = TIME_GRAINS[nextIdx];
  return {
    ...node,
    timeGrain: nextGrain,
    groupBy: nextGrain === 'hour' ? 'hour' : nextGrain === 'day' ? 'day' : node.groupBy,
  };
}

const STAGES = ['New', 'Not Connected', 'Contacted', 'Interested', 'Proposal', 'Won', 'Lost'];
const PRIORITIES = ['Very Hot', 'Hot', 'Warm', 'Cold', 'Unset'];
const PRIO_COLORS = { 'Very Hot': '#b91c1c', Hot: '#ea580c', Warm: '#d97706', Cold: '#0284c7', Unset: '#64748b' };
const OWNERS = ['Harshit', 'Prishita', 'Aniket', 'Anirudh', 'Saif Ali khan'];
const isOpen = (l) => l && l.stage !== 'Won' && l.stage !== 'Lost';
const inr = (n) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number(n) || 0);
const day = (offset = 0) => {
  const d = new Date(Date.now() + offset * 864e5);
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
};
const followDay = (f) => {
  const s = String(f || '');
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
};

export const TIME_RANGE_LABELS = {
  today: 'Today',
  '7d': 'Last 7 Days',
  '14d': 'Last 14 Days',
  '30d': 'Last 30 Days',
  '90d': 'Last 90 Days',
  '365d': 'Last 12 Months',
  all: 'All Time',
};

export const METRIC_COLORS = {
  'leads:count': '#0dcaf0',
  'leads:today': '#e41f07',
  'leads:open_value': '#7b4bd6',
  'leads:won_value': '#198754',
  'payments:amount': '#10b981',
  'leads:conversion': '#6366f1',
  'followups:today': '#0dcaf0',
  'followups:overdue': '#dc3545',
  'wa:new': '#0dcaf0',
  'wa:unread': '#f7b924',
  'wa:hot': '#198754',
  'ads:spend': '#f59e0b',
  'ads:meta_leads': '#0dcaf0',
  'ads:crm_leads': '#6366f1',
  'ads:cpl': '#e41f07',
  'ads:won': '#198754',
  'calls:count': '#199d5b',
  'activities:count': '#0dcaf0',
  'quotations:count': '#f59e0b',
  'billing:paid': '#198754',
  'gmail:count': '#e41f07',
  'users:count': '#6366f1',
  'numbers:count': '#8b5cf6',
  'integrations:status': '#64748b',
  'notifications:count': '#f59e0b',
  'trash:count': '#dc3545',
};

export function createDataNode(overrides = {}) {
  const source = overrides.source || 'leads';
  const metric = overrides.metric || 'count';
  const unit = overrides.unit || 'count';
  const groupBy = overrides.groupBy || 'stage';
  const timeRange = overrides.timeRange || 'all';
  const timeGrain = overrides.timeGrain || 'day';
  const depth = Number(overrides.depth) || 0;
  return {
    id: overrides.id || `${source}:${metric}:${Date.now()}`,
    source,
    metric,
    unit,
    groupBy,
    filters: Array.isArray(overrides.filters) ? overrides.filters : [],
    timeRange,
    timeGrain,
    depth,
    label: overrides.label || `${source} ${metric}`,
    chartType: overrides.chartType || null,
    series: Array.isArray(overrides.series) ? overrides.series : [],
    history: Array.isArray(overrides.history) ? overrides.history : [],
  };
}

const LEGACY_NODE_MAP = {
  'stat:Total leads': { label: 'Total leads', source: 'leads', metric: 'count', unit: 'count', groupBy: 'stage', timeRange: 'all', chartType: 'donut' },
  "stat:Today's leads": { label: "Today's leads", source: 'leads', metric: 'today', unit: 'count', groupBy: 'source', timeRange: 'today', chartType: 'area' },
  'stat:Open pipeline': { label: 'Open pipeline', source: 'leads', metric: 'open_value', unit: 'INR', groupBy: 'stage', timeRange: 'all', chartType: 'column' },
  'stat:Won revenue': { label: 'Won revenue', source: 'leads', metric: 'won_value', unit: 'INR', groupBy: 'owner', timeRange: 'all', chartType: 'stacked' },
  'stat:Payments received': { label: 'Payments received', source: 'payments', metric: 'amount', unit: 'INR', groupBy: 'day', timeRange: 'all', chartType: 'stacked' },
  'stat:Conversion': { label: 'Conversion', source: 'leads', metric: 'conversion', unit: 'percent', groupBy: 'stage', timeRange: 'all', chartType: 'gauge' },
  "stat:Today's follow-ups": { label: "Today's follow-ups", source: 'followups', metric: 'today', unit: 'count', groupBy: 'status', timeRange: 'all', chartType: 'timeline' },
  'stat:Overdue': { label: 'Overdue', source: 'followups', metric: 'overdue', unit: 'count', groupBy: 'age', timeRange: 'all', chartType: 'column' },
  'wa:New messages (24h)': { label: 'New messages (24h)', source: 'wa', metric: 'new', unit: 'count', groupBy: 'status', timeRange: 'today', chartType: 'donut' },
  'wa:Unread chats': { label: 'Unread chats', source: 'wa', metric: 'unread', unit: 'count', groupBy: 'status', timeRange: 'all', chartType: 'donut' },
  'wa:High conversion chance': { label: 'High conversion chance', source: 'wa', metric: 'hot', unit: 'count', groupBy: 'status', timeRange: 'all', chartType: 'donut' },
  'meta:Spend': { label: 'Spend', source: 'ads', metric: 'spend', unit: 'INR', groupBy: 'campaign', timeRange: 'all', chartType: 'hbar' },
  'meta:Meta leads': { label: 'Meta leads', source: 'ads', metric: 'meta_leads', unit: 'count', groupBy: 'campaign', timeRange: 'all', chartType: 'hbar' },
  'meta:CRM leads': { label: 'CRM leads', source: 'ads', metric: 'crm_leads', unit: 'count', groupBy: 'campaign', timeRange: 'all', chartType: 'hbar' },
  'meta:Cost per lead': { label: 'Cost per lead', source: 'ads', metric: 'cpl', unit: 'INR', groupBy: 'campaign', timeRange: 'all', chartType: 'lollipop' },
  'meta:Won leads': { label: 'Won leads', source: 'ads', metric: 'won', unit: 'count', groupBy: 'campaign', timeRange: 'all', chartType: 'hbar' },
  "meta:Today's ad spend": { label: "Today's ad spend", source: 'ads', metric: 'spend', unit: 'INR', groupBy: 'campaign', timeRange: 'today', chartType: 'hbar' },
  "meta:Today's ad leads": { label: "Today's ad leads", source: 'ads', metric: 'meta_leads', unit: 'count', groupBy: 'campaign', timeRange: 'today', chartType: 'hbar' },
  "meta:Today's cost / lead": { label: "Today's cost / lead", source: 'ads', metric: 'cpl', unit: 'INR', groupBy: 'campaign', timeRange: 'today', chartType: 'lollipop' },
  'chart:activity': { label: 'Activity & Leads', source: 'activities', metric: 'count', unit: 'count', groupBy: 'day', timeRange: '7d', chartType: 'area' },
  'chart:pipeline': { label: 'Pipeline Breakdown', source: 'leads', metric: 'count', unit: 'count', groupBy: 'stage', timeRange: 'all', chartType: 'donut' },
  'chart:mix': { label: 'Activity Mix', source: 'activities', metric: 'count', unit: 'count', groupBy: 'status', timeRange: 'all', chartType: 'hbar' },
  'chart:meta': { label: 'Top Meta Campaigns', source: 'ads', metric: 'spend', unit: 'INR', groupBy: 'campaign', timeRange: 'all', chartType: 'hbar' },
  'widget:team': { label: 'Team Performance', source: 'users', metric: 'count', unit: 'count', groupBy: 'owner', timeRange: 'all', chartType: 'radar' },
  'widget:callbacks': { label: 'WA Callbacks', source: 'wa', metric: 'callbacks', unit: 'count', groupBy: 'owner', timeRange: 'all', chartType: 'column' },
  'widget:due': { label: 'Due Follow-ups', source: 'followups', metric: 'due', unit: 'count', groupBy: 'status', timeRange: 'all', chartType: 'timeline' },
  'widget:aichats': { label: 'WhatsApp AI Chats', source: 'wa', metric: 'ai', unit: 'count', groupBy: 'day', timeRange: '7d', chartType: 'area' },
  'widget:funnel': { label: 'Stage Funnel', source: 'leads', metric: 'count', unit: 'count', groupBy: 'stage', timeRange: 'all', chartType: 'funnel' },
  'widget:pinned': { label: 'Pinned Leads', source: 'leads', metric: 'pinned', unit: 'count', groupBy: 'stage', timeRange: 'all', chartType: 'column' },
  'line:leads': { label: 'Leads Trend', source: 'leads', metric: 'count', unit: 'count', groupBy: 'day', timeRange: '7d', chartType: 'area' },
  'line:calls': { label: 'Calls Trend', source: 'calls', metric: 'count', unit: 'count', groupBy: 'day', timeRange: '7d', chartType: 'area' },
  'line:acts': { label: 'Activity Trend', source: 'activities', metric: 'count', unit: 'count', groupBy: 'day', timeRange: '7d', chartType: 'area' },
  'nav:leads': { label: 'Leads', source: 'leads', metric: 'count', unit: 'count', groupBy: 'stage', timeRange: 'all', chartType: 'donut' },
  'nav:waweb': { label: 'WhatsApp Web', source: 'wa', metric: 'unread', unit: 'count', groupBy: 'status', timeRange: 'all', chartType: 'donut' },
  'nav:gmail': { label: 'Gmail', source: 'gmail', metric: 'count', unit: 'count', groupBy: 'day', timeRange: '7d', chartType: 'area' },
  'nav:pipeline': { label: 'Pipeline', source: 'leads', metric: 'open_value', unit: 'INR', groupBy: 'stage', timeRange: 'all', chartType: 'column' },
  'nav:follow': { label: 'Follow-ups', source: 'followups', metric: 'due', unit: 'count', groupBy: 'status', timeRange: 'all', chartType: 'timeline' },
  'nav:calls': { label: 'Calls', source: 'calls', metric: 'count', unit: 'count', groupBy: 'status', timeRange: 'all', chartType: 'column' },
  'nav:tree': { label: 'Number Tree', source: 'numbers', metric: 'count', unit: 'count', groupBy: 'source', timeRange: 'all', chartType: 'tree' },
  'nav:billing': { label: 'Billing', source: 'billing', metric: 'paid', unit: 'INR', groupBy: 'status', timeRange: 'all', chartType: 'stacked' },
  'nav:upiPayments': { label: 'Payments', source: 'payments', metric: 'amount', unit: 'INR', groupBy: 'day', timeRange: 'all', chartType: 'stacked' },
  'nav:quotations': { label: 'Quotations', source: 'quotations', metric: 'count', unit: 'count', groupBy: 'status', timeRange: 'all', chartType: 'stacked' },
  'nav:adreport': { label: 'Ad Report', source: 'ads', metric: 'spend', unit: 'INR', groupBy: 'campaign', timeRange: 'all', chartType: 'hbar' },
  'nav:users': { label: 'Team & Numbers', source: 'users', metric: 'count', unit: 'count', groupBy: 'owner', timeRange: 'all', chartType: 'hbar' },
  'nav:integrations': { label: 'Integrations', source: 'integrations', metric: 'status', unit: 'status', groupBy: 'status', timeRange: 'all', chartType: 'stacked' },
  'nav:notifications': { label: 'Notifications', source: 'notifications', metric: 'count', unit: 'count', groupBy: 'status', timeRange: 'all', chartType: 'column' },
  'nav:trash': { label: 'Trash', source: 'trash', metric: 'count', unit: 'count', groupBy: 'status', timeRange: 'all', chartType: 'column' },
};

export function nodeFromLegacyId(id, extraSeriesIds = []) {
  const base = LEGACY_NODE_MAP[id];
  const node = base
    ? createDataNode({ id, ...base })
    : createDataNode({ id, source: 'leads', metric: 'count', label: id });
  if (Array.isArray(extraSeriesIds) && extraSeriesIds.length) {
    node.series = extraSeriesIds
      .filter((cid) => cid && cid !== id)
      .map((cid) => ({ ...nodeFromLegacyId(cid), visible: true }));
  }
  return node;
}

export function formatNodeValue(val, unit) {
  if (unit === 'INR') return inr(Math.round(Number(val) || 0));
  if (unit === 'percent') return `${Math.round(Number(val) || 0)}%`;
  if (unit === 'status') return String(val ?? 'Active');
  return String(Math.round((Number(val) || 0) * 10) / 10);
}

function itemHourSlot(item) {
  const ts = extractItemTimestamp(item);
  if (!ts) return '';
  const hr = new Date(ts).getHours();
  return `${String(hr).padStart(2, '0')}:00`;
}

function daysBetweenDays(fromDay, toDay) {
  if (!fromDay || !toDay) return 0;
  const a = Date.parse(`${fromDay}T00:00:00Z`);
  const b = Date.parse(`${toDay}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, Math.round((b - a) / 864e5));
}

function getFollowupStatusBucket(lead, t) {
  const fd = followDay(lead?.follow);
  if (!fd) return 'Not Set';
  if (fd < t) return 'Overdue';
  if (fd === t) return 'Today';
  return 'Upcoming';
}

function getOverdueAgeBucket(lead, t) {
  const fd = followDay(lead?.follow);
  if (!fd || fd >= t) return 'Not Overdue';
  const d = daysBetweenDays(fd, t);
  if (d <= 2) return '1-2 days';
  if (d <= 5) return '3-5 days';
  return '6+ days';
}

function applyNodeFilters(list, filters = []) {
  if (!filters.length) return list;
  const t = day();
  return list.filter((item) =>
    filters.every((f) => {
      if (f.field === 'day' || f.op === 'day') return extractItemDay(item) === String(f.value);
      if (f.field === 'hour') return itemHourSlot(item) === String(f.value);
      if (f.field === 'age') return getOverdueAgeBucket(item, t) === String(f.value);
      if (f.field === 'priority') return (item?.followPriority || 'Unset') === String(f.value);
      if (f.field === 'followup_status') return getFollowupStatusBucket(item, t) === String(f.value);
      if (f.field === 'status') {
        const s = item?.follow !== undefined && !item?.type ? getFollowupStatusBucket(item, t) : String(item?.status || item?.type || 'Active');
        return s === String(f.value);
      }
      const val = item?.[f.field];
      if (f.op === 'eq' || !f.op) return String(val || '') === String(f.value);
      return true;
    })
  );
}

function filterByTimeRange(list, timeRange) {
  if (!timeRange || timeRange === 'all') return list;
  const daysBack =
    timeRange === 'today' ? 0 : parseInt(String(timeRange).replace(/\D/g, ''), 10) || 7;
  const cutoff = day(-daysBack);
  return list.filter((item) => {
    const d = extractItemDay(item);
    return !d || d >= cutoff;
  });
}

export function queryDataNode(node, data) {
  const { leads = [], acts = [], calls = [], inv = [], payments = [], waStats = null, ad = null } = data || {};
  const t = day();
  const timeLabel = TIME_RANGE_LABELS[node.timeRange] || 'All Time';
  const color = METRIC_COLORS[`${node.source}:${node.metric}`] || '#0dcaf0';

  if (node.unit === 'status') {
    return {
      node,
      color,
      timeLabel,
      headline: 'Connected',
      rawValue: 0,
      delta: null,
      buckets: [
        { label: 'WhatsApp', value: waStats ? 1 : 0, disp: waStats ? 'Online' : 'Idle', color: '#198754' },
        { label: 'Meta Ads', value: ad?.totals ? 1 : 0, disp: ad?.totals ? 'Synced' : 'Idle', color: '#0dcaf0' },
        { label: 'CRM DB', value: 1, disp: 'Healthy', color: '#6366f1' },
      ],
      sparkline: [1, 1, 1, 1, 1, 1, 1],
      contributors: [],
      records: [],
    };
  }

  let baseRecords = [];
  let valueOf = () => 1;

  if (node.source === 'leads') {
    baseRecords = leads;
    if (node.metric === 'open_value') {
      baseRecords = leads.filter(isOpen);
      valueOf = (l) => +l.value || 0;
    } else if (node.metric === 'won_value') {
      baseRecords = leads.filter((l) => l.stage === 'Won');
      valueOf = (l) => +l.value || 0;
    } else if (node.metric === 'today') {
      baseRecords = leads.filter((l) => extractItemDay(l) === t);
    } else if (node.metric === 'conversion') {
      baseRecords = leads;
    }
  } else if (node.source === 'payments') {
    baseRecords = payments;
    valueOf = (p) => +p.amount || 0;
  } else if (node.source === 'billing') {
    baseRecords = inv.filter((d) => d.type === 'Invoice' && d.status === 'Paid');
    valueOf = (d) => +d.amount || 0;
  } else if (node.source === 'quotations') {
    baseRecords = inv.filter((d) => d.type !== 'Invoice');
  } else if (node.source === 'calls') {
    baseRecords = calls.length ? calls : acts.filter((a) => a.type === 'call');
  } else if (node.source === 'activities') {
    baseRecords = acts;
  } else if (node.source === 'followups') {
    baseRecords = leads.filter(isOpen).map((l) => ({
      ...l,
      daysOverdue: followDay(l.follow) && followDay(l.follow) < t ? daysBetweenDays(followDay(l.follow), t) : 0,
    }));
    if (node.metric === 'overdue') baseRecords = baseRecords.filter((l) => l.follow && followDay(l.follow) < t);
    else if (node.metric === 'today' && !(node.filters || []).length) baseRecords = baseRecords.filter((l) => l.follow && followDay(l.follow) === t);
  } else if (node.source === 'ads') {
    const camps = ad?.campaigns || [];
    const buckets = camps.slice(0, 6).map((c) => {
      const val =
        node.metric === 'spend'
          ? +c.spend || 0
          : node.metric === 'cpl'
            ? +c.cpl || 0
            : node.metric === 'won'
              ? +c.won || 0
              : +c.metaLeads || 0;
      return {
        label: c.campaign || c.name || 'Campaign',
        value: val,
        disp: formatNodeValue(val, node.unit),
        color,
      };
    });
    const rawTotal =
      node.metric === 'spend'
        ? ad?.totals?.spend || 0
        : node.metric === 'cpl'
          ? ad?.totals?.cpl || 0
          : node.metric === 'won'
            ? ad?.totals?.won || 0
            : ad?.totals?.metaLeads || 0;
    return {
      node,
      color,
      timeLabel,
      headline: formatNodeValue(rawTotal, node.unit),
      rawValue: rawTotal,
      delta: null,
      buckets,
      sparkline: buckets.map((b) => b.value),
      contributors: buckets.slice(0, 3),
      records: camps,
    };
  } else if (node.source === 'wa') {
    const buckets = [
      { label: 'New (24h)', value: waStats?.newMsgs || 0, disp: String(waStats?.newMsgs || 0), color: '#0dcaf0' },
      { label: 'Unread', value: waStats?.unread || 0, disp: String(waStats?.unread || 0), color: '#f7b924' },
      { label: 'High Intent', value: waStats?.hot || 0, disp: String(waStats?.hot || 0), color: '#198754' },
    ];
    const rawVal =
      node.metric === 'unread'
        ? waStats?.unread || 0
        : node.metric === 'hot'
          ? waStats?.hot || 0
          : waStats?.newMsgs || 0;
    return {
      node,
      color,
      timeLabel,
      headline: String(rawVal),
      rawValue: rawVal,
      delta: null,
      buckets,
      sparkline: [waStats?.newMsgs || 0, waStats?.unread || 0, waStats?.hot || 0],
      contributors: buckets,
      records: [],
    };
  } else {
    baseRecords = leads;
  }

  const filtered = filterByTimeRange(applyNodeFilters(baseRecords, node.filters), node.timeRange);
  let rawValue = filtered.reduce((s, r) => s + valueOf(r), 0);
  if (node.source === 'leads' && node.metric === 'conversion') {
    const wonCnt = filtered.filter((l) => l.stage === 'Won').length;
    rawValue = filtered.length ? Math.round((wonCnt / filtered.length) * 100) : 0;
  }

  const palette = ['#0dcaf0', '#e41f07', '#198754', '#ffc107', '#7b4bd6', '#6366f1'];
  const groupCounts = new Map();
  const groupOrder = node.groupBy === 'stage' ? STAGES : node.groupBy === 'priority' ? PRIORITIES : node.groupBy === 'owner' ? OWNERS : [];
  groupOrder.forEach((k) => groupCounts.set(k, 0));

  filtered.forEach((r) => {
    let key = 'Other';
    if (node.groupBy === 'stage') key = r.stage || 'New';
    else if (node.groupBy === 'priority') key = r.followPriority || 'Unset';
    else if (node.groupBy === 'owner') key = r.owner || 'Unassigned';
    else if (node.groupBy === 'source') key = r.source || 'Direct';
    else if (node.groupBy === 'age') key = getOverdueAgeBucket(r, t);
    else if (node.groupBy === 'status') {
      key = node.source === 'followups' ? getFollowupStatusBucket(r, t) : (r.status || r.type || 'Active');
    }
    else if (node.groupBy === 'day') key = extractItemDay(r) || t;
    else if (node.groupBy === 'hour') key = itemHourSlot(r) || '00:00';
    groupCounts.set(key, (groupCounts.get(key) || 0) + valueOf(r));
  });

  const buckets = Array.from(groupCounts.entries())
    .slice(0, 12)
    .map(([label, value], idx) => ({
      label,
      value,
      disp: formatNodeValue(value, node.unit),
      color: node.groupBy === 'priority' ? (PRIO_COLORS[label] || '#64748b') : palette[idx % palette.length],
    }));

  // Compute real period-over-period delta when timeRange is bounded
  let delta = null;
  if (node.timeRange && node.timeRange !== 'all') {
    const daysBack = node.timeRange === 'today' ? 1 : parseInt(String(node.timeRange).replace(/\D/g, ''), 10) || 7;
    const prevStart = day(-daysBack * 2);
    const prevEnd = day(-daysBack);
    const prevRecords = applyNodeFilters(baseRecords, node.filters).filter((item) => {
      const d = extractItemDay(item);
      return d && d >= prevStart && d < prevEnd;
    });
    const prevVal = prevRecords.reduce((s, r) => s + valueOf(r), 0);
    if (prevVal > 0) {
      const pct = Math.round(((rawValue - prevVal) / prevVal) * 100);
      delta = `${pct >= 0 ? '+' : ''}${pct}% vs prev`;
    }
  }

  const last7 = Array.from({ length: 7 }, (_, i) => day(i - 6));
  const sparkline = computeMetricSeries(node.id, { leads, acts, calls, inv, payments }, last7);
  const usedFields = new Set((node.filters || []).map((f) => f.field));
  const rawBreakdowns = (AVAILABLE_BREAKDOWNS[node.source] || ['stage', 'owner']).filter(
    (dim) => !usedFields.has(dim),
  );
  const availableBreakdowns = rawBreakdowns.filter((dim) => {
    const vals = new Set(
      filtered.map((r) => {
        if (dim === 'stage') return r.stage || 'New';
        if (dim === 'priority') return r.followPriority || 'Unset';
        if (dim === 'owner') return r.owner || 'Unassigned';
        if (dim === 'source') return r.source || 'Direct';
        if (dim === 'day') return extractItemDay(r) || t;
        if (dim === 'hour') return itemHourSlot(r) || '00:00';
        if (dim === 'age') return getOverdueAgeBucket(r, t);
        return r.status || r.type || 'Active';
      }),
    );
    return vals.size >= 2;
  });
  const isDeepest =
    filtered.length <= 1 ||
    availableBreakdowns.length === 0 ||
    (node.timeGrain === 'hour' && (node.filters || []).some((f) => f.field === 'hour'));

  return {
    node,
    color,
    timeLabel,
    headline: formatNodeValue(rawValue, node.unit),
    rawValue,
    delta,
    buckets,
    sparkline,
    availableBreakdowns,
    isDeepest,
    contributors: [...buckets].sort((a, b) => b.value - a.value).slice(0, 3),
    records: filtered.slice(0, 50),
  };
}

export function evaluateMergeCompatibility(primaryNode, incomingNode) {
  if (!primaryNode || !incomingNode) {
    return { mode: 'incompatible', reason: 'Missing node definition.' };
  }
  if (primaryNode.unit === 'status' || incomingNode.unit === 'status') {
    return {
      mode: 'incompatible',
      reason: `"${incomingNode.label}" (${incomingNode.unit}) cannot share a numeric axis with "${primaryNode.label}" (${primaryNode.unit}) — shown side by side.`,
    };
  }
  if (primaryNode.unit === incomingNode.unit && primaryNode.timeGrain === incomingNode.timeGrain) {
    return { mode: 'shared', reason: `Shared ${primaryNode.unit} axis (${primaryNode.timeGrain} grain).` };
  }
  return {
    mode: 'dual',
    reason: `Different units (${primaryNode.unit} vs ${incomingNode.unit}) — rendered on dual axes.`,
  };
}

export function buildComparisonResult(primaryNode, data) {
  const primaryRes = queryDataNode(primaryNode, data);
  const seriesList = (primaryNode.series || []).filter((s) => s.visible !== false);
  const totalSeriesCount = 1 + seriesList.length;

  const extraResults = seriesList.map((sNode) => {
    const res = queryDataNode(sNode, data);
    const compat = evaluateMergeCompatibility(primaryNode, sNode);
    let diffText = null;
    let ratioText = null;
    if (compat.mode === 'shared' && primaryRes.rawValue > 0) {
      const diff = primaryRes.rawValue - res.rawValue;
      diffText = `${diff >= 0 ? '+' : '-'}${formatNodeValue(Math.abs(diff), primaryNode.unit)}`;
      ratioText = `${Math.round((res.rawValue / primaryRes.rawValue) * 1000) / 10}%`;
    }
    return { node: sNode, res, compat, diffText, ratioText };
  });

  const hasIncompatible = extraResults.some((e) => e.compat.mode === 'incompatible');
  const hasDual = extraResults.some((e) => e.compat.mode === 'dual');
  const layoutMode =
    totalSeriesCount > 6
      ? 'small_multiples'
      : hasIncompatible
        ? 'side_by_side'
        : hasDual
          ? 'dual_axis'
          : 'shared_axis';

  return {
    primary: primaryRes,
    extras: extraResults,
    layoutMode,
    incompatibilityNotes: extraResults.filter((e) => e.compat.mode === 'incompatible').map((e) => e.compat.reason),
  };
}
