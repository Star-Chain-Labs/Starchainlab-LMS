'use client';
import { useMemo, useState } from 'react';
import { day, followDay, isOpen } from '../lib/store';

const SERIES_META = [
  { key: 'total', label: 'Total Follow-ups', color: '#0dcaf0', fill: true, dashed: false },
  { key: 'overdue', label: 'Overdue', color: '#e41f07', fill: true, dashed: false },
  { key: 'upcoming', label: 'Today / Upcoming', color: '#198754', fill: false, dashed: true },
  { key: 'veryHot', label: 'Very Hot', color: '#b91c1c', fill: false, dashed: false },
  { key: 'hot', label: 'Hot', color: '#ea580c', fill: false, dashed: false },
  { key: 'warm', label: 'Warm', color: '#d97706', fill: false, dashed: false },
  { key: 'cold', label: 'Cold', color: '#0284c7', fill: false, dashed: true },
];

function smoothPath(pts) {
  if (!pts.length) return '';
  if (pts.length === 1) return `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  return pts.reduce((acc, pt, i) => {
    if (i === 0) return `M${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
    const p0 = pts[i - 1];
    const cx = (p0.x + pt.x) / 2;
    return `${acc} C${cx.toFixed(1)},${p0.y.toFixed(1)} ${cx.toFixed(1)},${pt.y.toFixed(1)} ${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
  }, '');
}

export default function FollowUpTimelineChart({ leads = [], compact = false }) {
  const [hovIdx, setHovIdx] = useState(null);
  const [hidden, setHidden] = useState(() => new Set());
  const [range, setRange] = useState('all');
  const today = day();

  const openFollowLeads = useMemo(
    () => (leads || []).filter((l) => isOpen(l) && followDay(l.follow)),
    [leads],
  );

  const timeline = useMemo(() => {
    const map = new Map();
    const ensure = (d) => {
      if (!map.has(d)) {
        map.set(d, {
          day: d,
          total: 0,
          overdue: 0,
          today: 0,
          upcoming: 0,
          veryHot: 0,
          hot: 0,
          warm: 0,
          cold: 0,
          unset: 0,
        });
      }
      return map.get(d);
    };

    for (const l of openFollowLeads) {
      const fd = followDay(l.follow);
      if (!fd) continue;
      const row = ensure(fd);
      row.total += 1;
      if (fd < today) row.overdue += 1;
      else {
        if (fd === today) row.today += 1;
        row.upcoming += 1;
      }
      if (l.followPriority === 'Very Hot') row.veryHot += 1;
      else if (l.followPriority === 'Hot') row.hot += 1;
      else if (l.followPriority === 'Warm') row.warm += 1;
      else if (l.followPriority === 'Cold') row.cold += 1;
      else row.unset += 1;
    }

    // Ensure today is always present if there are records
    if (map.size > 0 && !map.has(today)) ensure(today);

    let sorted = Array.from(map.values()).sort((a, b) => a.day.localeCompare(b.day));
    if (range !== 'all') {
      const n = Number(range) || 7;
      const cutoff = day(-n);
      const future = day(n);
      const sliced = sorted.filter((r) => r.day >= cutoff && r.day <= future);
      if (sliced.length) sorted = sliced;
    }
    return sorted;
  }, [openFollowLeads, today, range]);

  const totals = useMemo(() => {
    return timeline.reduce(
      (acc, r) => {
        acc.total += r.total;
        acc.overdue += r.overdue;
        acc.today += r.today;
        acc.upcoming += r.upcoming;
        acc.veryHot += r.veryHot;
        acc.hot += r.hot;
        acc.warm += r.warm;
        acc.cold += r.cold;
        return acc;
      },
      { total: 0, overdue: 0, today: 0, upcoming: 0, veryHot: 0, hot: 0, warm: 0, cold: 0 },
    );
  }, [timeline]);

  const activeSeries = SERIES_META.filter((s) => !hidden.has(s.key));
  const maxVal = Math.max(
    1,
    ...timeline.flatMap((r) => activeSeries.map((s) => r[s.key] || 0)),
  );

  const W = 720;
  const H = compact ? 180 : 210;
  const padL = 36;
  const padR = 18;
  const padT = 16;
  const baseY = H - 30;
  const spanH = baseY - padT;

  const xOf = (i) =>
    timeline.length > 1
      ? padL + (i / (timeline.length - 1)) * (W - padL - padR)
      : (padL + W - padR) / 2;
  const yOf = (v) => baseY - (v ? Math.max(3, (v / maxVal) * spanH) : 0);

  const toggleSeries = (key) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else if (activeSeries.length > 1) next.add(key);
      return next;
    });
  };

  const hov = hovIdx != null ? timeline[hovIdx] : null;
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const labelStep = timeline.length > 10 ? Math.ceil(timeline.length / 7) : timeline.length > 6 ? 2 : 1;

  if (!timeline.length) {
    return (
      <div className="text-center text-muted py-4 fs-13">
        No scheduled follow-up dates to plot yet.
      </div>
    );
  }

  return (
    <div className="crm-no-drag" style={{ position: 'relative' }}>
      <div className="d-flex align-items-center justify-content-between gap-2 flex-wrap mb-2">
        <div className="d-flex align-items-center gap-1 flex-wrap">
          {SERIES_META.map((s) => {
            const off = hidden.has(s.key);
            return (
              <button
                key={s.key}
                type="button"
                className="btn btn-sm py-0 px-2 d-inline-flex align-items-center gap-1"
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  borderRadius: 999,
                  background: off ? '#f8fafc' : '#fff',
                  color: off ? '#94a3b8' : '#334155',
                  border: `1px solid ${off ? '#e2e8f0' : s.color + '88'}`,
                  opacity: off ? 0.65 : 1,
                }}
                onClick={() => toggleSeries(s.key)}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: off ? '#cbd5e1' : s.color,
                    flexShrink: 0,
                  }}
                />
                {s.label}
              </button>
            );
          })}
        </div>
        <div className="d-flex align-items-center gap-1">
          {[
            { k: 'all', l: 'All Dates' },
            { k: '7', l: '±7D' },
            { k: '14', l: '±14D' },
            { k: '30', l: '±30D' },
          ].map((r) => (
            <button
              key={r.k}
              type="button"
              className="btn btn-sm py-0 px-2"
              style={{
                fontSize: 11,
                fontWeight: 600,
                borderRadius: 6,
                background: range === r.k ? '#eff6ff' : '#fff',
                color: range === r.k ? '#1d4ed8' : '#64748b',
                border: `1px solid ${range === r.k ? '#93c5fd' : '#e2e8f0'}`,
              }}
              onClick={() => setRange(r.k)}
            >
              {r.l}
            </button>
          ))}
        </div>
      </div>

      <div style={{ position: 'relative' }}>
        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: compact ? 185 : 215, display: 'block' }}>
          <defs>
            {SERIES_META.filter((s) => s.fill).map((s) => (
              <linearGradient key={s.key} id={`fu-grad-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity="0.22" />
                <stop offset="100%" stopColor={s.color} stopOpacity="0.01" />
              </linearGradient>
            ))}
          </defs>

          {ticks.map((t) => {
            const y = baseY - t * spanH;
            const val = Math.round(t * maxVal);
            return (
              <g key={t}>
                <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#f1f5f9" strokeDasharray="4 4" />
                <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="11" fill="#94a3b8">
                  {val}
                </text>
              </g>
            );
          })}

          {activeSeries.map((s) => {
            const pts = timeline.map((r, i) => ({ x: xOf(i), y: yOf(r[s.key] || 0) }));
            const dLine = smoothPath(pts);
            const dArea = pts.length
              ? `${dLine} L${pts[pts.length - 1].x.toFixed(1)},${baseY} L${pts[0].x.toFixed(1)},${baseY} Z`
              : '';
            return (
              <g key={s.key}>
                {s.fill && dArea && <path d={dArea} fill={`url(#fu-grad-${s.key})`} />}
                {dLine && (
                  <path
                    d={dLine}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={s.key === 'total' ? '2.6' : '2.1'}
                    strokeDasharray={s.dashed ? '5 4' : undefined}
                    strokeLinecap="round"
                  />
                )}
              </g>
            );
          })}

          {hovIdx != null && (
            <line
              x1={xOf(hovIdx)}
              y1={padT}
              x2={xOf(hovIdx)}
              y2={baseY}
              stroke="#94a3b8"
              strokeDasharray="3 3"
            />
          )}

          {timeline.map((r, i) => {
            const x = xOf(i);
            const showLbl = i === 0 || i === timeline.length - 1 || i % labelStep === 0;
            const [yy, mm, dd] = r.day.split('-');
            const isToday = r.day === today;
            const sliceW = timeline.length > 1 ? (W - padL - padR) / timeline.length : W - padL - padR;
            return (
              <g key={r.day}>
                {showLbl && (
                  <text
                    x={x}
                    y={baseY + 18}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight={isToday ? '700' : '500'}
                    fill={isToday ? '#1d4ed8' : '#64748b'}
                  >
                    {dd}/{mm}
                    {isToday ? ' (Today)' : yy !== today.slice(0, 4) ? `/${yy.slice(2)}` : ''}
                  </text>
                )}
                {hovIdx === i &&
                  activeSeries.map((s) => (
                    <circle
                      key={s.key}
                      cx={x}
                      cy={yOf(r[s.key] || 0)}
                      r="4"
                      fill="#fff"
                      stroke={s.color}
                      strokeWidth="2.2"
                    />
                  ))}
                <rect
                  x={x - sliceW / 2}
                  y={padT}
                  width={Math.max(18, sliceW)}
                  height={baseY - padT + 22}
                  fill="transparent"
                  style={{ cursor: 'crosshair' }}
                  onMouseEnter={() => setHovIdx(i)}
                  onMouseLeave={() => setHovIdx(null)}
                />
              </g>
            );
          })}
        </svg>

        {hov && (
          <div
            className="card shadow-sm border p-2"
            style={{
              position: 'absolute',
              top: 8,
              right: 12,
              zIndex: 20,
              minWidth: 195,
              background: 'rgba(255,255,255,0.97)',
              pointerEvents: 'none',
              fontSize: 11.5,
            }}
          >
            <div className="fw-bold text-dark mb-1 border-bottom pb-1">
              {hov.day} {hov.day === today ? '· Today' : hov.day < today ? '· Overdue' : '· Upcoming'}
            </div>
            <div className="d-flex justify-content-between"><span>Total Follow-ups</span><b>{hov.total}</b></div>
            <div className="d-flex justify-content-between text-danger"><span>Overdue</span><b>{hov.overdue}</b></div>
            <div className="d-flex justify-content-between text-success"><span>Today / Upcoming</span><b>{hov.upcoming}</b></div>
            <div className="border-top mt-1 pt-1 d-flex justify-content-between" style={{ color: '#b91c1c' }}><span>Very Hot</span><b>{hov.veryHot}</b></div>
            <div className="d-flex justify-content-between" style={{ color: '#ea580c' }}><span>Hot</span><b>{hov.hot}</b></div>
            <div className="d-flex justify-content-between" style={{ color: '#d97706' }}><span>Warm</span><b>{hov.warm}</b></div>
            <div className="d-flex justify-content-between" style={{ color: '#0284c7' }}><span>Cold</span><b>{hov.cold}</b></div>
            {hov.unset > 0 && <div className="d-flex justify-content-between text-muted"><span>Unset</span><b>{hov.unset}</b></div>}
          </div>
        )}
      </div>

      <div className="text-center text-muted fs-12 pt-2 border-top mt-1">
        Total: <b>{totals.total}</b> Follow-ups · <span className="text-danger"><b>{totals.overdue}</b> Overdue</span> ·{' '}
        <span className="text-success"><b>{totals.upcoming}</b> Today/Upcoming</span> ·{' '}
        <span style={{ color: '#b91c1c' }}><b>{totals.veryHot}</b> Very Hot</span> ·{' '}
        <span style={{ color: '#ea580c' }}><b>{totals.hot}</b> Hot</span> ·{' '}
        <span style={{ color: '#d97706' }}><b>{totals.warm}</b> Warm</span> ·{' '}
        <span style={{ color: '#0284c7' }}><b>{totals.cold}</b> Cold</span>
      </div>
    </div>
  );
}
