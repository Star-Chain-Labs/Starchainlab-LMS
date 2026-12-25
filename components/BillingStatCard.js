"use client";
import { useState, useRef } from "react";
import { createPortal } from "react-dom";
import { inr } from "../lib/store";
import { startCrmDrag, clearCrmDrag } from "../lib/drag";

function buildSeries(items) {
  const nowMs = Date.now();
  const dayMs = 86400000;
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const start = new Date(nowMs - i * dayMs);
    start.setHours(0, 0, 0, 0);
    const sMs = start.getTime();
    days.push({
      label: start.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
      }),
      sMs,
      eMs: sMs + dayMs,
      val: 0,
    });
  }
  let thisWeek = 0;
  let prevWeek = 0;
  let weekCount = 0;
  let olderCount = 0;
  const weekCutoff = days[0].sMs;
  const prevCutoff = weekCutoff - 7 * dayMs;

  for (const it of items || []) {
    const amt = +it.amount || 0;
    const rawAt = it.at || it.createdAt || it.date;
    const ts = rawAt ? new Date(rawAt).getTime() : 0;
    if (!ts || !amt || Number.isNaN(ts)) continue;
    if (ts >= weekCutoff) {
      thisWeek += amt;
      weekCount += 1;
    } else if (ts >= prevCutoff) {
      prevWeek += amt;
    } else {
      olderCount += 1;
    }
    for (const d of days) {
      if (ts >= d.sMs && ts < d.eMs) {
        d.val += amt;
        break;
      }
    }
  }
  const diff = thisWeek - prevWeek;
  const pct = prevWeek > 0 ? Math.round((diff / prevWeek) * 100) : null;
  return { days, thisWeek, prevWeek, diff, pct, weekCount, olderCount };
}

export default function BillingStatCard({
  index,
  label,
  total,
  items,
  icon,
  color,
  hex,
  active,
  onClick,
  dragMeta,
}) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const chartRef = useRef(null);
  const { days, thisWeek, prevWeek, diff, pct, weekCount, olderCount } =
    buildSeries(items);
  const W = 128,
    H = 56,
    PAD = 6;
  const maxV = Math.max(1, ...days.map((d) => d.val));
  const pts = days.map((d, i) => ({
    x: PAD + (i * (W - PAD * 2)) / Math.max(1, days.length - 1),
    y: H - PAD - (d.val / maxV) * (H - PAD * 2),
    ...d,
  }));
  const lineD = pts
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");
  const areaD = `${lineD} L${pts[pts.length - 1].x.toFixed(1)},${H - 2} L${pts[0].x.toFixed(1)},${H - 2} Z`;
  const gradId = `bsg-${index}-${color}`;
  const isUp = diff >= 0;
  const hi = hoverIdx != null ? pts[hoverIdx] : null;
  let tipPos = null;
  if (hi && chartRef.current && typeof window !== "undefined") {
    const rect = chartRef.current.getBoundingClientRect();
    const rawLeft = rect.left + hi.x;
    const clampedLeft = Math.max(76, Math.min(window.innerWidth - 76, rawLeft));
    const top = Math.max(12, rect.top + hi.y - 12);
    tipPos = { left: clampedLeft, top };
  }

  return (
    <div
      className={`card mb-0 crm-click border shadow-sm${active ? " border-primary" : ""}`}
      role="button"
      tabIndex={0}
      draggable={!!dragMeta}
      onDragStart={(e) =>
        dragMeta &&
        startCrmDrag(e, { type: "stat_filter", name: label, meta: dragMeta })
      }
      onDragEnd={clearCrmDrag}
      onClick={onClick}
      onKeyDown={(e) => e.key === "Enter" && onClick?.()}
      style={{ transition: "transform .14s ease, box-shadow .14s ease" }}
    >
      <div
        className="card-body p-3"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="d-flex align-items-center gap-2 mb-1">
            <span
              className="rounded flex-shrink-0"
              style={{
                width: 26,
                height: 26,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: `${hex}1a`,
                color: hex,
              }}
            >
              <i
                className={`ti ti-${icon}`}
                style={{ fontSize: 15, color: hex, lineHeight: 1 }}
              />
            </span>
            <span
              className="text-muted fw-semibold text-truncate"
              style={{ fontSize: 12.5 }}
            >
              {index}. {label}
            </span>
          </div>
          <div
            className="fw-bold text-dark"
            style={{ fontSize: 22, lineHeight: 1.2 }}
          >
            {inr(total)}
          </div>
          <div
            className="mt-1 d-flex align-items-center gap-1 flex-wrap"
            style={{ fontSize: 11.5 }}
          >
            {prevWeek > 0 ? (
              <>
                <span
                  className={`fw-semibold ${isUp ? "text-success" : "text-danger"}`}
                >
                  <i
                    className={`ti ti-trending-${isUp ? "up" : "down"} me-1`}
                  />
                  {isUp ? "+" : ""}
                  {pct}%
                </span>
                <span className="text-muted">
                  ({isUp ? "+" : "-"}
                  {inr(Math.abs(diff))} vs last wk)
                </span>
              </>
            ) : thisWeek > 0 ? (
              <>
                <span className="fw-semibold" style={{ color: hex }}>
                  +{inr(thisWeek)} in 7d
                </span>
                <span className="text-muted">
                  ({weekCount} {weekCount === 1 ? "entry" : "entries"} · ₹0 last
                  wk)
                </span>
              </>
            ) : (
              <span className="text-muted">
                {olderCount > 0
                  ? `₹0 in last 7d (${olderCount} earlier)`
                  : "No activity in last 7d"}
              </span>
            )}
          </div>
        </div>

        <div
          ref={chartRef}
          className="position-relative flex-shrink-0"
          style={{ width: W, height: H + 16 }}
          onClick={(e) => e.stopPropagation()}
          onMouseLeave={() => setHoverIdx(null)}
        >
          {hi &&
            tipPos &&
            typeof document !== "undefined" &&
            createPortal(
              <div
                style={{
                  position: "fixed",
                  left: tipPos.left,
                  top: tipPos.top,
                  transform: "translate(-50%, -100%)",
                  zIndex: 10050,
                  pointerEvents: "none",
                  background: "#0f172a",
                  color: "#ffffff",
                  border: "1px solid rgba(255,255,255,0.16)",
                  borderRadius: 6,
                  padding: "4px 9px",
                  fontSize: 11,
                  fontWeight: 600,
                  lineHeight: "16px",
                  whiteSpace: "nowrap",
                  boxShadow: "0 8px 20px rgba(15,23,42,0.28)",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: "50%",
                    background: hex,
                    flexShrink: 0,
                  }}
                />
                <span style={{ color: "#cbd5e1", fontWeight: 500 }}>
                  {hi.label}:
                </span>
                <span style={{ color: "#ffffff" }}>{inr(hi.val)}</span>
              </div>,
              document.body,
            )}
          <svg
            width={W}
            height={H}
            viewBox={`0 0 ${W} ${H}`}
            style={{ display: "block", overflow: "visible" }}
          >
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={hex} stopOpacity="0.28" />
                <stop offset="100%" stopColor={hex} stopOpacity="0.02" />
              </linearGradient>
            </defs>
            <path d={areaD} fill={`url(#${gradId})`} />
            <path
              d={lineD}
              fill="none"
              stroke={hex}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {pts.map((p, i) => (
              <g key={p.label}>
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={hoverIdx === i ? 4 : i === pts.length - 1 ? 3 : 0}
                  fill={hex}
                  stroke="#fff"
                  strokeWidth="1.5"
                />
                <rect
                  x={p.x - W / pts.length / 2}
                  y={0}
                  width={W / pts.length}
                  height={H}
                  fill="transparent"
                  style={{ cursor: "pointer" }}
                  onMouseEnter={() => setHoverIdx(i)}
                  onTouchStart={() => setHoverIdx(i)}
                />
              </g>
            ))}
          </svg>
          <div
            className="d-flex justify-content-between text-muted"
            style={{ fontSize: 9.5, marginTop: 1 }}
          >
            <span>{days[0]?.label}</span>
            <span>Today</span>
          </div>
        </div>
      </div>
    </div>
  );
}
