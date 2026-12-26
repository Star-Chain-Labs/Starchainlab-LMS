export const UNIFIED_LAYOUT_KEY = 'crm_dash_unified_v1';
export const GRID_LAYOUT_V2_KEY = 'crm_dash_layout_v2';
export const GRID_LAYOUT_V3_KEY = 'crm_dash_layout_v5';
export const GRID_NODES_V2_KEY = 'crm_dash_nodes_v2';

export const DASH_LAYOUT_KEYS = [
  GRID_LAYOUT_V3_KEY,
  GRID_LAYOUT_V2_KEY,
  GRID_NODES_V2_KEY,
  UNIFIED_LAYOUT_KEY,
  'crm_dash_stat_order',
  'crm_dash_wa_order',
  'crm_dash_meta_order',
  'crm_dash_chart_order',
  'crm_dash_widget_order',
];

export const DEFAULT_STATS_ITEMS = [
  'stat:Total leads',
  "stat:Today's leads",
  'stat:Open pipeline',
  'stat:Won revenue',
  'stat:Payments received',
  'stat:Conversion',
  "stat:Today's follow-ups",
  'stat:Overdue',
  'wa:New messages (24h)',
  'wa:Unread chats',
  'wa:High conversion chance',
  'meta:Spend',
  'meta:Meta leads',
  'meta:CRM leads',
  'meta:Cost per lead',
  'meta:Won leads',
  "meta:Today's ad spend",
  "meta:Today's ad leads",
  "meta:Today's cost / lead",
];

export const DEFAULT_MAIN_ITEMS = [
  { id: 'chart:activity', span: 4 },
  { id: 'chart:pipeline', span: 4 },
  { id: 'chart:mix', span: 4 },
  { id: 'chart:meta', span: 6 },
  { id: 'widget:pinned', span: 12 },
  { id: 'widget:team', span: 6 },
  { id: 'widget:callbacks', span: 6 },
  { id: 'widget:due', span: 6 },
  { id: 'widget:aichats', span: 6 },
  { id: 'widget:funnel', span: 6 },
];

export function getDefaultUnifiedLayout() {
  return {
    stats: [...DEFAULT_STATS_ITEMS],
    main: DEFAULT_MAIN_ITEMS.map((x) => ({ ...x })),
  };
}

export function readUnifiedLayout() {
  const def = getDefaultUnifiedLayout();
  if (typeof window === 'undefined') return def;
  try {
    const raw = localStorage.getItem(UNIFIED_LAYOUT_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw);
    const stats = Array.isArray(parsed?.stats)
      ? parsed.stats.filter((id) => typeof id === 'string' && id)
      : def.stats;
    const main = Array.isArray(parsed?.main)
      ? parsed.main
          .filter((x) => x && typeof x.id === 'string' && x.id)
          .map((x) => ({
            id: x.id,
            span: x.span === 12 ? 12 : x.span === 4 ? 4 : 6,
            ...(Array.isArray(x.compareIds) && x.compareIds.length
              ? { compareIds: x.compareIds.filter((c) => typeof c === 'string' && c && c !== x.id) }
              : {}),
          }))
      : def.main;
    const seen = new Set();
    const cleanStats = [];
    for (const id of stats) {
      if (!seen.has(id)) {
        seen.add(id);
        cleanStats.push(id);
      }
    }
    const cleanMain = [];
    for (const item of main) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        if (item.compareIds) {
          item.compareIds = item.compareIds.filter((c) => {
            if (seen.has(c)) return false;
            seen.add(c);
            return true;
          });
        }
        cleanMain.push(item);
      }
    }
    for (const id of DEFAULT_STATS_ITEMS) {
      if (!seen.has(id)) {
        seen.add(id);
        cleanStats.push(id);
      }
    }
    for (const item of DEFAULT_MAIN_ITEMS) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        cleanMain.push({ ...item });
      }
    }
    return { stats: cleanStats, main: cleanMain };
  } catch {
    return def;
  }
}

export function saveUnifiedLayout(layout) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(UNIFIED_LAYOUT_KEY, JSON.stringify(layout));
    window.dispatchEvent(new Event('crm-dash-layout-changed'));
  } catch {}
}

export function moveItemToZone(layout, { id, targetZone, targetId = null, position = 'after' }) {
  if (!id || (targetZone !== 'stats' && targetZone !== 'main')) return layout;
  const existingMain = layout.main.find((x) => x.id === id);
  const stats = layout.stats.filter((x) => x !== id);
  const main = layout.main
    .filter((x) => x.id !== id)
    .map((x) =>
      Array.isArray(x.compareIds) && x.compareIds.includes(id)
        ? { ...x, compareIds: x.compareIds.filter((c) => c !== id) }
        : x
    );

  if (targetZone === 'stats') {
    let idx = targetId ? stats.indexOf(targetId) : -1;
    if (idx === -1) stats.push(id);
    else {
      if (position === 'after' || position === 'after_full') idx += 1;
      stats.splice(idx, 0, id);
    }
    return { stats, main };
  }

  const isFullRow = position === 'before_full' || position === 'after_full';
  const targetIdx = targetId ? main.findIndex((x) => x.id === targetId) : -1;
  const targetCard = targetIdx !== -1 ? main[targetIdx] : null;
  const prevCard = targetIdx > 0 ? main[targetIdx - 1] : null;
  const nextCard = targetIdx !== -1 && targetIdx + 1 < main.length ? main[targetIdx + 1] : null;

  const isBetweenHalfPair =
    !isFullRow &&
    targetCard &&
    targetCard.span !== 12 &&
    ((position === 'before' && prevCard && prevCard.span !== 12) ||
      (position === 'after' && nextCard && nextCard.span !== 12) ||
      targetCard.span === 4);

  const nextObj = {
    id,
    span: isFullRow ? 12 : isBetweenHalfPair ? 4 : targetCard && targetCard.span === 4 ? 4 : 6,
    ...(existingMain?.compareIds?.length ? { compareIds: existingMain.compareIds } : {}),
  };

  if (!isFullRow && targetIdx !== -1 && targetCard && targetCard.span === 12) {
    main[targetIdx] = { ...targetCard, span: 6 };
  }

  if (isBetweenHalfPair && targetIdx !== -1) {
    if (position === 'before' && prevCard && prevCard.span !== 12) {
      main[targetIdx - 1] = { ...prevCard, span: 4 };
      main[targetIdx] = { ...targetCard, span: 4 };
    } else if (position === 'after' && nextCard && nextCard.span !== 12) {
      main[targetIdx] = { ...targetCard, span: 4 };
      main[targetIdx + 1] = { ...nextCard, span: 4 };
    }
  }

  let idx = targetIdx;
  if (idx === -1) main.push(nextObj);
  else {
    if (position === 'after' || position === 'after_full') idx += 1;
    main.splice(idx, 0, nextObj);
  }
  return { stats, main };
}

export function toggleMainItemSpan(layout, id) {
  return {
    ...layout,
    main: layout.main.map((x) =>
      x.id === id ? { ...x, span: x.span === 12 ? 6 : 12 } : x
    ),
  };
}

export function removeNavWidget(layout, id) {
  if (!id || !id.startsWith('nav:')) return layout;
  return {
    stats: layout.stats.filter((x) => x !== id),
    main: layout.main.filter((x) => x.id !== id),
  };
}

export function mergeIntoMainCard(layout, { sourceId, targetId }) {
  if (!sourceId || !targetId || sourceId === targetId) return layout;
  const stats = layout.stats.filter((x) => x !== sourceId);
  const main = layout.main
    .filter((x) => x.id !== sourceId)
    .map((x) => {
      if (x.id !== targetId) return x;
      const cur = Array.isArray(x.compareIds) ? x.compareIds : [];
      if (cur.includes(sourceId)) return x;
      return { ...x, compareIds: [...cur, sourceId] };
    });
  return { stats, main };
}

export function unmergeFromMainCard(layout, { parentId, childId }) {
  if (!parentId || !childId) return layout;
  const stats = layout.stats.includes(childId) ? layout.stats : [...layout.stats, childId];
  const main = layout.main.map((x) => {
    if (x.id !== parentId || !Array.isArray(x.compareIds)) return x;
    return { ...x, compareIds: x.compareIds.filter((c) => c !== childId) };
  });
  return { stats, main };
}

export function computeBalancedSpans(visibleItems) {
  const out = [];
  for (let i = 0; i < visibleItems.length; i++) {
    const cur = visibleItems[i];
    if (cur.span === 12) {
      out.push({ ...cur, effectiveSpan: 12 });
      continue;
    }
    const next = visibleItems[i + 1];
    const next2 = visibleItems[i + 2];
    if (cur.span === 4 && next && next.span === 4 && next2 && next2.span === 4) {
      out.push({ ...cur, effectiveSpan: 4 });
      out.push({ ...next, effectiveSpan: 4 });
      out.push({ ...next2, effectiveSpan: 4 });
      i += 2;
      continue;
    }
    if (next && next.span !== 12) {
      out.push({ ...cur, effectiveSpan: 6 });
      out.push({ ...next, effectiveSpan: 6 });
      i++;
    } else {
      out.push({ ...cur, effectiveSpan: 12 });
    }
  }
  return out;
}

export function readDashOrder(key, defaults) {
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return defaults;
    const saved = JSON.parse(raw);
    if (!Array.isArray(saved)) return defaults;
    const valid = new Set(defaults);
    const seen = new Set();
    const out = [];
    for (const id of saved) {
      if (valid.has(id) && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    for (const id of defaults) {
      if (!seen.has(id)) out.push(id);
    }
    return out;
  } catch {
    return defaults;
  }
}

export function saveDashOrder(key, order) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(order));
    window.dispatchEvent(new Event('crm-dash-layout-changed'));
  } catch {}
}

export function reorderDashList(list, fromId, toId) {
  if (!fromId || !toId || fromId === toId) return list;
  const fromIdx = list.indexOf(fromId);
  const toIdx = list.indexOf(toId);
  if (fromIdx === -1 || toIdx === -1) return list;
  const next = [...list];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

export function hasCustomDashLayout() {
  if (typeof window === 'undefined') return false;
  try {
    return DASH_LAYOUT_KEYS.some((k) => !!localStorage.getItem(k));
  } catch {
    return false;
  }
}

export function resetAllDashLayouts() {
  if (typeof window === 'undefined') return;
  try {
    for (const k of DASH_LAYOUT_KEYS) localStorage.removeItem(k);
    window.dispatchEvent(new Event('crm-dash-layout-changed'));
  } catch {}
}

export function getDefaultGridLayoutV2() {
  const items = [];
  // Top stats: 19 items packed into 4 clean 24-col rows (6x4, 6x4, 4x6, 3x8) at slim height h=1
  const statRows = [
    DEFAULT_STATS_ITEMS.slice(0, 6),
    DEFAULT_STATS_ITEMS.slice(6, 12),
    DEFAULT_STATS_ITEMS.slice(12, 16),
    DEFAULT_STATS_ITEMS.slice(16),
  ];
  statRows.forEach((rowIds, rIdx) => {
    const count = rowIds.length || 1;
    const baseW = Math.floor(24 / count);
    let extra = 24 % count;
    let curX = 0;
    rowIds.forEach((id) => {
      const w = baseW + (extra > 0 ? 1 : 0);
      if (extra > 0) extra--;
      items.push({
        i: id,
        x: curX,
        y: rIdx,
        w,
        h: 1,
        minW: 2,
        minH: 1,
      });
      curX += w;
    });
  });

  // Main cards starting cleanly below stats at y = 3
  const mainY = statRows.length;
  const mainSpecs = [
    { i: 'chart:activity', x: 0, y: mainY, w: 8, h: 5 },
    { i: 'chart:pipeline', x: 8, y: mainY, w: 8, h: 5 },
    { i: 'chart:mix', x: 16, y: mainY, w: 8, h: 5 },
    { i: 'chart:meta', x: 0, y: mainY + 5, w: 12, h: 5 },
    { i: 'widget:team', x: 12, y: mainY + 5, w: 12, h: 5 },
    { i: 'widget:callbacks', x: 0, y: mainY + 10, w: 12, h: 5 },
    { i: 'widget:due', x: 12, y: mainY + 10, w: 12, h: 5 },
    { i: 'widget:aichats', x: 0, y: mainY + 15, w: 12, h: 5 },
    { i: 'widget:funnel', x: 12, y: mainY + 15, w: 12, h: 5 },
    { i: 'widget:pinned', x: 0, y: mainY + 20, w: 24, h: 2, minW: 4, minH: 2 },
  ];
  mainSpecs.forEach((s) => {
    items.push({ minW: 4, minH: 1, ...s });
  });
  return items;
}

export function snapCols(w, cols = 24) {
  const n = Number(w) || 8;
  if (cols >= 24) {
    if (n <= 3) return 3;
    if (n <= 5) return 4;
    if (n <= 7) return 6;
    if (n <= 10) return 8;
    if (n <= 14) return 12;
    if (n <= 20) return 16;
    return 24;
  }
  if (n <= 3) return 3;
  if (n <= 5) return 4;
  if (n <= 7) return 6;
  if (n <= 10) return 8;
  return 12;
}

export function enforceMinAndSnap(items, cols = 24) {
  if (!Array.isArray(items)) return [];
  return items.map((it) => {
    const isStatKind = it.i.startsWith('stat:') || it.i.startsWith('wa:') || it.i.startsWith('meta:');
    if (isStatKind) {
      return {
        ...it,
        minW: 2,
        minH: 1,
        w: Math.max(2, Math.min(cols, Number(it.w) || 3)),
        h: Math.max(1, Number(it.h) || 1),
      };
    }
    if (it.i === 'widget:pinned') {
      return {
        ...it,
        minW: Math.min(cols, 4),
        minH: 2,
        w: Math.max(Math.min(cols, 4), Math.min(cols, Number(it.w) || cols)),
        h: Math.max(2, Number(it.h) || 2),
      };
    }
    const minW = Math.min(cols, cols >= 24 ? 4 : 3);
    const minH = 1;
    const rawW = Math.max(minW, Math.min(cols, Number(it.w) || 8));
    const w = cols >= 12 ? snapCols(rawW, cols) : rawW;
    const h = Math.max(minH, Number(it.h) || minH);
    return { ...it, w, h, minW, minH };
  });
}
export function normalizeRowFill(items, cols = 12) {
  if (!Array.isArray(items) || !items.length) return [];
  const sorted = [...items]
    .map((it) => ({
      ...it,
      x: Math.max(0, Math.min(cols - 1, Number(it.x) || 0)),
      y: Math.max(0, Number(it.y) || 0),
      w: Math.max(1, Math.min(cols, Number(it.w) || 2)),
      h: Math.max(1, Number(it.h) || 2),
    }))
    .sort((a, b) => a.y - b.y || a.x - b.x);

  // Pack consecutive orphan slim stat cards (h===1, <=1 per row) into shared rows so they don't leave gaps
  const isSlimStat = (it) =>
    (it.h || 1) === 1 && (it.i.startsWith('stat:') || it.i.startsWith('wa:') || it.i.startsWith('meta:'));
  const yCounts = new Map();
  for (const it of sorted) yCounts.set(it.y, (yCounts.get(it.y) || 0) + 1);
  const orphanStats = sorted.filter((it) => {
    if (!isSlimStat(it) || (yCounts.get(it.y) || 0) > 1) return false;
    const hasCrossing = sorted.some((o) => o !== it && o.y <= it.y && o.y + o.h > it.y);
    return !hasCrossing;
  });
  if (orphanStats.length > 1) {
    const perRow = cols >= 24 ? 6 : cols >= 12 ? 3 : 2;
    const unitW = Math.floor(cols / perRow);
    let idx = 0;
    while (idx < orphanStats.length) {
      const targetY = orphanStats[idx].y;
      const chunk = orphanStats.slice(idx, idx + perRow);
      chunk.forEach((it, cIdx) => {
        it.y = targetY;
        it.x = cIdx * unitW;
        it.w = unitW;
      });
      idx += perRow;
    }
  }

  const byY = new Map();
  for (const it of sorted) {
    if (!byY.has(it.y)) byY.set(it.y, []);
    byY.get(it.y).push(it);
  }

  for (const [yVal, rowItems] of byY.entries()) {
    const crossing = sorted
      .filter((o) => o.y < yVal && o.y + o.h > yVal)
      .sort((a, b) => a.x - b.x);
    rowItems.sort((a, b) => a.x - b.x);

    // Build free horizontal intervals [start, end) not occupied by crossing items
    const intervals = [];
    let cursor = 0;
    for (const c of crossing) {
      if (c.x > cursor) intervals.push([cursor, c.x]);
      cursor = Math.max(cursor, c.x + c.w);
    }
    if (cursor < cols) intervals.push([cursor, cols]);

    for (const [segStart, segEnd] of intervals) {
      const segW = segEnd - segStart;
      const segItems = rowItems.filter(
        (r) => r.x + r.w / 2 >= segStart && r.x + r.w / 2 <= segEnd
      );
      if (!segItems.length || segW <= 0) continue;
      const totalW = segItems.reduce((s, r) => s + r.w, 0);
      if (totalW !== segW) {
        const baseW = Math.floor(segW / segItems.length);
        let extra = segW % segItems.length;
        let curX = segStart;
        for (const r of segItems) {
          const nw = baseW + (extra > 0 ? 1 : 0);
          if (extra > 0) extra--;
          r.x = curX;
          r.w = nw;
          curX += nw;
        }
      }
    }
  }
  return sorted;
}

export function migrateV1ToV2(v1) {
  if (!v1 || !Array.isArray(v1.stats) || !Array.isArray(v1.main)) {
    return getDefaultGridLayoutV2();
  }
  const items = [];
  v1.stats.forEach((id, idx) => {
    items.push({
      i: id,
      x: (idx % 6) * 2,
      y: Math.floor(idx / 6) * 2,
      w: 2,
      h: 2,
      minW: 2,
      minH: 2,
    });
  });
  let curY = Math.ceil(v1.stats.length / 6) * 2;
  let curX = 0;
  let rowMaxH = 0;
  for (const m of v1.main) {
    const w = m.span === 12 ? 12 : m.span === 4 ? 4 : 6;
    const h = m.id === 'widget:pinned' ? 2 : 6;
    if (curX + w > 12) {
      curY += rowMaxH || 6;
      curX = 0;
      rowMaxH = 0;
    }
    items.push({
      i: m.id,
      x: curX,
      y: curY,
      w,
      h,
      minW: 2,
      minH: 2,
      ...(Array.isArray(m.compareIds) && m.compareIds.length ? { compareIds: m.compareIds } : {}),
    });
    curX += w;
    rowMaxH = Math.max(rowMaxH, h);
    if (curX >= 12) {
      curY += rowMaxH;
      curX = 0;
      rowMaxH = 0;
    }
  }
  return normalizeRowFill(items, 12);
}

export function readGridLayoutV2() {
  if (typeof window === 'undefined') return getDefaultGridLayoutV2();
  try {
    const rawV3 = localStorage.getItem(GRID_LAYOUT_V3_KEY);
    if (rawV3) {
      const parsed = JSON.parse(rawV3);
      if (Array.isArray(parsed) && parsed.length) {
        const defaults = getDefaultGridLayoutV2();
        const seen = new Set();
        const out = [];
        for (const it of parsed) {
          if (it && typeof it.i === 'string' && it.i && !seen.has(it.i)) {
            seen.add(it.i);
            if (Array.isArray(it.compareIds)) {
              for (const c of it.compareIds) seen.add(c);
            }
            const isStat = it.i.startsWith('stat:') || it.i.startsWith('wa:') || it.i.startsWith('meta:');
            const minW = 4;
            const minH = it.i === 'widget:pinned' ? 2 : 1;
            out.push({
              ...it,
              minW,
              minH,
              w: Math.max(minW, Math.min(24, Number(it.w) || (isStat ? 4 : 8))),
              h: Math.max(minH, Number(it.h) || (isStat ? 1 : 5)),
            });
          }
        }
        let maxY = out.reduce((m, it) => Math.max(m, (it.y || 0) + (it.h || 1)), 0);
        for (const d of defaults) {
          if (!seen.has(d.i)) {
            seen.add(d.i);
            out.push({ ...d, y: maxY });
            maxY += d.h;
          }
        }
        return normalizeRowFill(out, 24);
      }
    }
  } catch {}
  return getDefaultGridLayoutV2();
}

export function saveGridLayoutV2(items) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(GRID_LAYOUT_V3_KEY, JSON.stringify(items));
    window.dispatchEvent(new Event('crm-dash-layout-changed'));
  } catch {}
}
