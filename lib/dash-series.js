const isOpen = (l) => l && l.stage !== 'Won' && l.stage !== 'Lost';
const followDay = (f) => {
  const s = String(f || '');
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
};

const IST_DAY = (ms) => {
  if (!ms) return '';
  try {
    return new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  } catch {
    return '';
  }
};

export function extractItemDay(item) {
  const raw = item?.created || item?.date || item?.at || item?.follow || '';
  if (typeof raw === 'number') return IST_DAY(raw);
  const s = String(raw);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? IST_DAY(parsed) : '';
}

export function extractItemTimestamp(item) {
  const raw = item?.at || item?.created || item?.date || '';
  if (typeof raw === 'number') return raw;
  const parsed = Date.parse(String(raw));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function computeMetricSeries(id, { leads = [], acts = [], calls = [], inv = [], payments = [] }, dayKeys = []) {
  const keyIndex = new Map(dayKeys.map((k, idx) => [k, idx]));
  const vals = new Array(dayKeys.length).fill(0);
  const addByDay = (list, valueFn = () => 1) => {
    list.forEach((item) => {
      const d = extractItemDay(item);
      if (keyIndex.has(d)) vals[keyIndex.get(d)] += valueFn(item);
      else {
        const prefix = d.slice(0, 7);
        if (keyIndex.has(prefix)) vals[keyIndex.get(prefix)] += valueFn(item);
      }
    });
  };

  if (id === 'line:leads' || id === 'stat:Total leads' || id === "stat:Today's leads" || id === 'nav:leads') {
    addByDay(leads);
  } else if (id === 'line:calls' || id === 'nav:calls') {
    addByDay(calls.length ? calls : acts.filter((a) => a.type === 'call'));
  } else if (id === 'line:acts') {
    addByDay(acts);
  } else if (id === 'stat:Open pipeline' || id === 'nav:pipeline') {
    addByDay(leads.filter(isOpen), (l) => (+l.value || 0) / 1000);
  } else if (id === 'stat:Won revenue' || id === 'stat:Payments received' || id === 'nav:billing' || id === 'nav:upiPayments') {
    if (payments.length) addByDay(payments, (p) => (+p.amount || 0) / 1000);
    else addByDay(leads.filter((l) => l.stage === 'Won'), (l) => (+l.value || 0) / 1000);
  } else if (id === 'stat:Overdue' || id === "stat:Today's follow-ups" || id === 'nav:follow') {
    addByDay(leads.filter((l) => isOpen(l) && l.follow), (l) => {
      const fd = followDay(l.follow);
      return fd ? 1 : 0;
    });
  } else if (id === 'nav:quotations') {
    addByDay(inv.filter((d) => d.type !== 'Invoice'));
  } else if (id === 'nav:gmail') {
    addByDay(acts.filter((a) => a.type === 'email' || /email|mail|gmail/i.test(a.text || '')));
  } else if (id.startsWith('wa:') || id === 'nav:waweb') {
    addByDay(acts.filter((a) => a.type === 'chat' || /whatsapp|wa/i.test(a.source || a.text || '')));
  } else if (id.startsWith('meta:') || id === 'nav:adreport') {
    addByDay(leads.filter((l) => /meta|facebook|fb|ad/i.test(l.source || '')));
  } else {
    addByDay(acts);
  }

  return vals;
}

export function computeHeatmapMatrix(id, { leads = [], acts = [], calls = [], inv = [], payments = [] }) {
  // 4 rows (time slots / weeks) x 7 cols (Mon..Sun)
  const slots = ['Morning', 'Afternoon', 'Evening', 'Night'];
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const grid = Array.from({ length: 4 }, () => new Array(7).fill(0));

  let sourceList = acts;
  if (id === 'line:leads' || id === 'stat:Total leads' || id === "stat:Today's leads" || id === 'nav:leads' || id === 'stat:Open pipeline') {
    sourceList = leads;
  } else if (id === 'line:calls' || id === 'nav:calls') {
    sourceList = calls.length ? calls : acts.filter((a) => a.type === 'call');
  } else if (id === 'stat:Won revenue' || id === 'stat:Payments received' || id === 'nav:billing' || id === 'nav:upiPayments') {
    sourceList = payments.length ? payments : leads.filter((l) => l.stage === 'Won');
  } else if (id === 'nav:quotations') {
    sourceList = inv.filter((d) => d.type !== 'Invoice');
  }

  sourceList.forEach((item) => {
    const ts = extractItemTimestamp(item);
    if (!ts) return;
    const dt = new Date(ts);
    const jsDay = dt.getDay(); // 0=Sun..6=Sat
    const col = jsDay === 0 ? 6 : jsDay - 1;
    const hr = dt.getHours();
    const row = hr >= 6 && hr < 12 ? 0 : hr >= 12 && hr < 17 ? 1 : hr >= 17 && hr < 22 ? 2 : 3;
    grid[row][col] += 1;
  });

  const max = Math.max(1, ...grid.flat());
  return { slots, days, grid, max };
}
