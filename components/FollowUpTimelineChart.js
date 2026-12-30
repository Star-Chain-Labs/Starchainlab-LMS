'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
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

// Monotone-clamped smooth curve so lines never dip below 0 or overshoot peaks
function smoothPath(pts, baseY) {
  if (!pts.length) return '';
  if (pts.length === 1) return `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    const p0 = pts[i - 1];
    const p1 = pts[i];
    const dx = (p1.x - p0.x) * 0.42;
    const y0 = Math.min(baseY, p0.y);
    const y1 = Math.min(baseY, p1.y);
    d += ` C${(p0.x + dx).toFixed(1)},${y0.toFixed(1)} ${(p1.x - dx).toFixed(1)},${y1.toFixed(1)} ${p1.x.toFixed(1)},${y1.toFixed(1)}`;
  }
  return d;
}

function niceTicks(rawMax) {
  const m = Math.max(1, rawMax);
  const rawStep = m / 4;
  const pow = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / pow;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * pow;
  const intStep = Math.max(1, Math.ceil(step));
  const niceMax = Math.max(4, Math.ceil(m / intStep) * intStep);
  const ticks = [];
  for (let v = 0; v <= niceMax; v += intStep) ticks.push(v);
  if (ticks[ticks.length - 1] < niceMax) ticks.push(niceMax);
  return { niceMax, ticks };
}

export default function FollowUpTimelineChart({ leads = [], compact = false }) {
  const [hovIdx, setHovIdx] = useState(null);
  const [hidden, setHidden] = useState(() => new Set());
  const [range, setRange] = useState('all');
  const [boxW, setBoxW] = useState(760);
  const boxRef = useRef(null);
  const today = day();

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => {
      const w = Math.round(el.getBoundingClientRect().width);
      if (w > 120) setBoxW(w);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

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
  const rawMax = Math.max(
    1,
    ...timeline.flatMap((r) => activeSeries.map((s) => r[s.key] || 0)),
  );
  const { niceMax, ticks } = useMemo(() => niceTicks(rawMax), [rawMax]);

  const W = Math.max(280, boxW);
  const isMob = W < 480;
  const H = compact ? (isMob ? 175 : 195) : (isMob ? 195 : 230);
  const padL = isMob ? 30 : 38;
  const padR = isMob ? 14 : 20;
  const padT = 16;
  const baseY = H - 30;
  const spanH = baseY - padT;

  const xOf = (i) =>
    timeline.length > 1
      ? padL + (i / (timeline.length - 1)) * (W - padL - padR)
      : (padL + W - padR) / 2;
  const yOf = (v) => baseY - (v ? Math.max(2, (v / niceMax) * spanH) : 0);

  const toggleSeries = (key) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else if (activeSeries.length > 1) next.add(key);
      return next;
    });
  };

  const hov = hovIdx != null ? timeline[hovIdx] : null;
  const maxLabels = isMob ? 4 : W < 760 ? 6 : 9;
  const labelStep = timeline.length > maxLabels ? Math.ceil(timeline.length / maxLabels) : 1;

  if (!timeline.length) {
    return (
      <div className="text-center text-muted py-4 fs-13">
        No scheduled follow-up dates to plot yet.
      </div>
    );
  }

  return (
    <div className="crm-no-drag" style={{ position: 'relative' }}>
      <div
        className="d-flex align-items-center justify-content-between flex-wrap mb-3"
        style={{ gap: 10 }}
      >
        <div className="d-flex align-items-center flex-wrap" style={{ gap: 6 }}>
          {SERIES_META.map((s) => {
            const off = hidden.has(s.key);
            return (
              <button
                key={s.key}
                type="button"
                className="btn btn-sm d-inline-flex align-items-center"
                style={{
                  gap: 6,
                  padding: '4px 11px',
                  fontSize: 11.5,
                  fontWeight: 600,
                  borderRadius: 999,
                  background: off ? '#f8fafc' : '#fff',
                  color: off ? '#94a3b8' : '#1e293b',
                  border: `1px solid ${off ? '#e2e8f0' : s.color + '77'}`,
                  boxShadow: off ? 'none' : '0 1px 2px rgba(15,23,42,0.04)',
                  opacity: off ? 0.6 : 1,
                  transition: 'all .15s ease',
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
                <span>{s.label}</span>
              </button>
            );
          })}
        </div>
        <div
          className="d-flex align-items-center"
          style={{
            gap: 4,
            background: '#f1f5f9',
            padding: 3,
            borderRadius: 8,
            border: '1px solid #e2e8f0',
          }}
        >
          {[
            { k: 'all', l: 'All Dates' },
            { k: '7', l: '±7D' },
            { k: '14', l: '±14D' },
            { k: '30', l: '±30D' },
          ].map((r) => {
            const act = range === r.k;
            return (
              <button
                key={r.k}
                type="button"
                className="btn btn-sm"
                style={{
                  padding: '3px 10px',
                  fontSize: 11.5,
                  fontWeight: 600,
                  borderRadius: 6,
                  background: act ? '#fff' : 'transparent',
                  color: act ? '#1d4ed8' : '#64748b',
                  border: 'none',
                  boxShadow: act ? '0 1px 2px rgba(15,23,42,0.08)' : 'none',
                }}
                onClick={() => setRange(r.k)}
              >
                {r.l}
              </button>
            );
          })}
        </div>
      </div>

      <div
        ref={boxRef}
        style={{
          position: 'relative',
          background: 'linear-gradient(180deg, #fafcff 0%, #ffffff 100%)',
          border: '1px solid #eef2f7',
          borderRadius: 10,
          padding: '10px 8px 4px',
        }}
      >
        <svg
          viewBox={`0 0 ${W} ${H}`}
          style={{ width: '100%', height: H, display: 'block', cursor: 'crosshair' }}
          onMouseMove={(e) => {
            if (!timeline.length) return;
            const r = e.currentTarget.getBoundingClientRect();
            const mx = ((e.clientX - r.left) / Math.max(1, r.width)) * W;
            let best = 0;
            let bestDist = Infinity;
            for (let i = 0; i < timeline.length; i++) {
              const dist = Math.abs(xOf(i) - mx);
              if (dist < bestDist) {
                bestDist = dist;
                best = i;
              }
            }
            setHovIdx(best);
          }}
          onMouseLeave={() => setHovIdx(null)}
        >
          <defs>
            {SERIES_META.filter((s) => s.fill).map((s) => (
              <linearGradient key={s.key} id={`fu-grad-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity="0.22" />
                <stop offset="100%" stopColor={s.color} stopOpacity="0.01" />
              </linearGradient>
            ))}
          </defs>

          {ticks.map((val) => {
            const y = yOf(val);
            return (
              <g key={val}>
                <line
                  x1={padL}
                  y1={y}
                  x2={W - padR}
                  y2={y}
                  stroke={val === 0 ? '#e2e8f0' : '#f1f5f9'}
                  strokeDasharray={val === 0 ? undefined : '4 4'}
                />
                <text x={padL - 10} y={y + 4} textAnchor="end" fontSize="11.5" fill="#94a3b8" fontWeight="500">
                  {val}
                </text>
              </g>
            );
          })}

          {activeSeries.map((s) => {
            const pts = timeline.map((r, i) => ({ x: xOf(i), y: yOf(r[s.key] || 0) }));
            const dLine = smoothPath(pts, baseY);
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
                    strokeWidth={s.key === 'total' ? '2.5' : '2'}
                    strokeDasharray={s.dashed ? '6 4' : undefined}
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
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
              strokeWidth="1.2"
              strokeDasharray="3 3"
            />
          )}

          {timeline.map((r, i) => {
            const x = xOf(i);
            const showLbl = i === 0 || i === timeline.length - 1 || i % labelStep === 0;
            const [yy, mm, dd] = r.day.split('-');
            const isToday = r.day === today;
            return (
              <g key={r.day}>
                {showLbl && (
                  <text
                    x={x}
                    y={baseY + 18}
                    textAnchor={i === 0 ? 'start' : i === timeline.length - 1 ? 'end' : 'middle'}
                    fontSize={isMob ? '10.5' : '11.5'}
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
                      r="4.2"
                      fill="#fff"
                      stroke={s.color}
                      strokeWidth="2.3"
                    />
                  ))}
              </g>
            );
          })}
        </svg>

        {hov && (
          <div
            className="card shadow border p-2"
            style={{
              position: 'absolute',
              top: 10,
              left: Math.max(8, Math.min(W - 218, xOf(hovIdx) > W * 0.55 ? xOf(hovIdx) - 218 : xOf(hovIdx) + 14)),
              zIndex: 40,
              minWidth: 205,
              borderRadius: 10,
              background: 'rgba(255,255,255,0.98)',
              pointerEvents: 'none',
              fontSize: 12,
            }}
          >
            <div className="fw-bold text-dark mb-1 border-bottom pb-1 d-flex justify-content-between gap-2">
              <span>{hov.day}</span>
              <span className={hov.day === today ? 'text-primary' : hov.day < today ? 'text-danger' : 'text-success'}>
                {hov.day === today ? 'Today' : hov.day < today ? 'Overdue' : 'Upcoming'}
              </span>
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

      <div className="d-flex align-items-center justify-content-center flex-wrap pt-2 mt-2" style={{ gap: 8, fontSize: 12 }}>
        <span className="badge badge-soft-secondary px-2 py-1">Total: <b>{totals.total}</b></span>
        <span className="badge badge-soft-danger px-2 py-1">Overdue: <b>{totals.overdue}</b></span>
        <span className="badge badge-soft-success px-2 py-1">Today/Upcoming: <b>{totals.upcoming}</b></span>
        <span className="badge px-2 py-1" style={{ background: '#fee2e2', color: '#b91c1c' }}>Very Hot: <b>{totals.veryHot}</b></span>
        <span className="badge px-2 py-1" style={{ background: '#ffedd5', color: '#ea580c' }}>Hot: <b>{totals.hot}</b></span>
        <span className="badge px-2 py-1" style={{ background: '#fef3c7', color: '#d97706' }}>Warm: <b>{totals.warm}</b></span>
        <span className="badge px-2 py-1" style={{ background: '#e0f2fe', color: '#0284c7' }}>Cold: <b>{totals.cold}</b></span>
      </div>
    </div>
  );
}
