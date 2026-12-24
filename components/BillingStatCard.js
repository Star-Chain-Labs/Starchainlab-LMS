'use client';
import { useState } from 'react';
import { inr } from '../lib/store';

function buildSeries(items) {
  const nowMs = Date.now();
  const dayMs = 86400000;
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const start = new Date(nowMs - i * dayMs);
    start.setHours(0, 0, 0, 0);
    const sMs = start.getTime();
    days.push({
      label: start.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
      sMs,
      eMs: sMs + dayMs,
      val: 0,
    });
  }
  let thisWeek = 0;
  let prevWeek = 0;
  const weekCutoff = nowMs - 7 * dayMs;
  const prevCutoff = nowMs - 14 * dayMs;

  for (const it of items || []) {
    const amt = +it.amount || 0;
    const ts = it.at ? new Date(it.at).getTime() : 0;
    if (!ts || !amt) continue;
    if (ts >= weekCutoff) thisWeek += amt;
    else if (ts >= prevCutoff) prevWeek += amt;
    for (const d of days) {
      if (ts >= d.sMs && ts < d.eMs) { d.val += amt; break; }
    }
  }
  const diff = thisWeek - prevWeek;
  const pct = prevWeek > 0 ? Math.round((diff / prevWeek) * 100) : (thisWeek > 0 ? 100 : 0);
  return { days, thisWeek, prevWeek, diff, pct };
}

export default function BillingStatCard({ index, label, total, items, icon, color, hex, active, onClick }) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const { days, thisWeek, prevWeek, diff, pct } = buildSeries(items);
  const W = 128, H = 56, PAD = 6;
  const maxV = Math.max(1, ...days.map(d => d.val));
  const pts = days.map((d, i) => ({
    x: PAD + (i * (W - PAD * 2)) / Math.max(1, days.length - 1),
    y: H - PAD - (d.val / maxV) * (H - PAD * 2),
    ...d,
  }));
  const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaD = `${lineD} L${pts[pts.length - 1].x.toFixed(1)},${H - 2} L${pts[0].x.toFixed(1)},${H - 2} Z`;
  const gradId = `bsg-${index}-${color}`;
  const isUp = diff >= 0;
  const hi = hoverIdx != null ? pts[hoverIdx] : null;

  return (
    <div
      className={`card mb-0 crm-click border shadow-sm${active ? ' border-primary' : ''}`}
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => e.key === 'Enter' && onClick?.()}
      style={{ transition: 'transform .14s ease, box-shadow .14s ease' }}
    >
      <div className="card-body p-3" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="d-flex align-items-center gap-2 mb-1">
            <span className={`avatar avatar-xs rounded bg-soft-${color}`} style={{ width: 24, height: 24, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              <i className={`ti ti-${icon} text-${color}`} style={{ fontSize: 13 }} />
            </span>
            <span className="text-muted fw-semibold text-truncate" style={{ fontSize: 12.5 }}>{index}. {label}</span>
          </div>
          <div className="fw-bold text-dark" style={{ fontSize: 22, lineHeight: 1.2 }}>{inr(total)}</div>
          <div className="mt-1 d-flex align-items-center gap-1 flex-wrap" style={{ fontSize: 11.5 }}>
            {prevWeek === 0 && thisWeek === 0 ? (
              <span className="text-muted">No activity in last 7d</span>
            ) : (
              <>
                <span className={`fw-semibold ${isUp ? 'text-success' : 'text-danger'}`}>
                  <i className={`ti ti-trending-${isUp ? 'up' : 'down'} me-1`} />
                  {isUp ? '+' : ''}{pct}%
                </span>
                <span className="text-muted">
                  ({isUp ? '+' : '-'}{inr(Math.abs(diff))} vs last wk)
                </span>
              </>
            )}
          </div>
        </div>

        <div
          className="position-relative flex-shrink-0"
          style={{ width: W, height: H + 16 }}
          onClick={(e) => e.stopPropagation()}
          onMouseLeave={() => setHoverIdx(null)}
        >
          {hi && (
            <div
              className="position-absolute bg-dark text-white rounded px-2 py-0"
              style={{ top: -18, right: 0, fontSize: 10.5, whiteSpace: 'nowrap', zIndex: 5, pointerEvents: 'none', lineHeight: '18px' }}
            >
              {hi.label}: {inr(hi.val)}
            </div>
          )}
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ display: 'block', overflow: 'visible' }}>
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={hex} stopOpacity="0.28" />
                <stop offset="100%" stopColor={hex} stopOpacity="0.02" />
              </linearGradient>
            </defs>
            <path d={areaD} fill={`url(#${gradId})`} />
            <path d={lineD} fill="none" stroke={hex} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            {pts.map((p, i) => (
              <g key={p.label}>
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={hoverIdx === i ? 4 : (i === pts.length - 1 ? 3 : 0)}
                  fill={hex}
                  stroke="#fff"
                  strokeWidth="1.5"
                />
                <rect
                  x={p.x - (W / pts.length) / 2}
                  y={0}
                  width={W / pts.length}
                  height={H}
                  fill="transparent"
                  style={{ cursor: 'pointer' }}
                  onMouseEnter={() => setHoverIdx(i)}
                  onTouchStart={() => setHoverIdx(i)}
                />
              </g>
            ))}
          </svg>
          <div className="d-flex justify-content-between text-muted" style={{ fontSize: 9.5, marginTop: 1 }}>
            <span>{days[0]?.label}</span>
            <span>Today</span>
          </div>
        </div>
      </div>
    </div>
  );
}
