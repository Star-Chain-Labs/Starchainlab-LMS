"use client";
import { useEffect, useRef, useState } from "react";
import { STAGES, day } from "../lib/store";
import { playChart, playScroll } from "../lib/sound";
import { STG } from "./ui";
const istOf = (v) =>
  v
    ? new Date(new Date(v).getTime() + 19800000).toISOString().slice(0, 10)
    : "";
const money = (n, c) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: c || "INR",
    maximumFractionDigits: 0,
  }).format(+n || 0);
const RANGES = [
  ["7D", 7, "Last 7 Days"],
  ["14D", 14, "Last 14 Days"],
  ["1M", 30, "Last 1 Month"],
  ["3M", 90, "Last 3 Months"],
  ["6M", 180, "Last 6 Months"],
  ["1Y", 365, "Last 1 Year"],
  ["3Y", 1095, "Last 3 Years"],
  ["5Y", 1825, "Last 5 Years"],
  ["All", 0, "All Years"],
];
const MON = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
function buildSeries(leads, acts, totalDays) {
  const buckets = [];
  if (totalDays > 0 && totalDays <= 14) {
    for (let i = 0; i < totalDays; i++) {
      const d = day(i - (totalDays - 1));
      buckets.push({
        key: d,
        d,
        lbl: d.slice(8) + "/" + d.slice(5, 7),
        leads: 0,
        calls: 0,
        chats: 0,
        notes: 0,
        acts: 0,
        showLbl: totalDays <= 7 || i % 2 === 0 || i === totalDays - 1,
      });
    }
    const m = new Map(buckets.map((b) => [b.key, b]));
    leads.forEach((l) => {
      const x = m.get(istOf(l.createdAt || l.u));
      if (x) x.leads++;
    });
    (acts || []).forEach((a) => {
      const x = m.get(istOf(a.at));
      if (!x) return;
      x.acts++;
      if (a.type === "call") x.calls++;
      else if (a.type === "chat") x.chats++;
      else x.notes++;
    });
    return buckets;
  }
  if (totalDays === 365) {
    const cur = day(0),
      cy = +cur.slice(0, 4),
      cm = +cur.slice(5, 7) - 1;
    for (let i = 11; i >= 0; i--) {
      const dt = new Date(Date.UTC(cy, cm - i, 1)),
        ym = dt.toISOString().slice(0, 7);
      buckets.push({
        key: ym,
        d: ym,
        lbl: MON[dt.getUTCMonth()],
        leads: 0,
        calls: 0,
        chats: 0,
        notes: 0,
        acts: 0,
        showLbl: true,
      });
    }
    const m = new Map(buckets.map((b) => [b.key, b]));
    leads.forEach((l) => {
      const x = m.get(istOf(l.createdAt || l.u).slice(0, 7));
      if (x) x.leads++;
    });
    (acts || []).forEach((a) => {
      const x = m.get(istOf(a.at).slice(0, 7));
      if (!x) return;
      x.acts++;
      if (a.type === "call") x.calls++;
      else if (a.type === "chat") x.chats++;
      else x.notes++;
    });
    return buckets;
  }
  if (totalDays > 365 || totalDays === 0) {
    const curY = +day(0).slice(0, 4),
      yrs = totalDays
        ? Math.round(totalDays / 365)
        : Math.max(
            5,
            ...leads
              .map((l) => +(istOf(l.createdAt || l.u).slice(0, 4) || curY))
              .filter(Boolean)
              .map((y) => curY - y + 1),
          );
    const nY = Math.max(2, Math.min(10, yrs));
    for (let i = nY - 1; i >= 0; i--) {
      const y = String(curY - i);
      buckets.push({
        key: y,
        d: y,
        lbl: y,
        leads: 0,
        calls: 0,
        chats: 0,
        notes: 0,
        acts: 0,
        showLbl: true,
      });
    }
    const m = new Map(buckets.map((b) => [b.key, b]));
    leads.forEach((l) => {
      const x = m.get(istOf(l.createdAt || l.u).slice(0, 4));
      if (x) x.leads++;
    });
    (acts || []).forEach((a) => {
      const x = m.get(istOf(a.at).slice(0, 4));
      if (!x) return;
      x.acts++;
      if (a.type === "call") x.calls++;
      else if (a.type === "chat") x.chats++;
      else x.notes++;
    });
    return buckets;
  }
  const step = totalDays === 30 ? 2 : 7,
    cnt = Math.ceil(totalDays / step),
    startOff = -(cnt * step - 1);
  for (let i = 0; i < cnt; i++) {
    const s = day(startOff + i * step),
      e = day(Math.min(0, startOff + (i + 1) * step - 1));
    buckets.push({
      key: s,
      s,
      e,
      d:
        s === e
          ? s
          : `${s.slice(8)}/${s.slice(5, 7)}–${e.slice(8)}/${e.slice(5, 7)}`,
      lbl: e.slice(8) + "/" + e.slice(5, 7),
      leads: 0,
      calls: 0,
      chats: 0,
      notes: 0,
      acts: 0,
      showLbl:
        i === 0 || i === cnt - 1 || i % Math.max(2, Math.floor(cnt / 5)) === 0,
    });
  }
  const pick = (ds) => {
    if (!ds) return null;
    return buckets.find((b) => ds >= b.s && ds <= b.e) || null;
  };
  leads.forEach((l) => {
    const x = pick(istOf(l.createdAt || l.u));
    if (x) x.leads++;
  });
  (acts || []).forEach((a) => {
    const x = pick(istOf(a.at));
    if (!x) return;
    x.acts++;
    if (a.type === "call") x.calls++;
    else if (a.type === "chat") x.chats++;
    else x.notes++;
  });
  return buckets;
}
export default function DashboardCharts({ leads, acts, ad, go }) {
  const [hovDay, setHovDay] = useState(null),
    [hovStg, setHovStg] = useState(null),
    [ri, setRi] = useState(0),
    [ready, setReady] = useState(false),
    [rOpen, setROpen] = useState(false),
    graphRef = useRef(null),
    rWrap = useRef(null);
  useEffect(() => {
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, []);
  useEffect(() => {
    playChart();
  }, [ri]);
  useEffect(() => {
    if (!rOpen) return;
    const onK = (e) => {
      if (e.key === "Escape" || e.key === "Esc" || e.keyCode === 27)
        setROpen(false);
    };
    const onM = (e) => {
      if (rWrap.current && !rWrap.current.contains(e.target)) setROpen(false);
    };
    document.addEventListener("keydown", onK, true);
    document.addEventListener("mousedown", onM);
    return () => {
      document.removeEventListener("keydown", onK, true);
      document.removeEventListener("mousedown", onM);
    };
  }, [rOpen]);
  useEffect(() => {
    const el = graphRef.current;
    if (!el) return;
    let lastW = 0;
    const onW = (e) => {
      e.preventDefault();
      const now = performance.now();
      if (now - lastW < 130) return;
      lastW = now;
      setRi((i) => {
        const n =
          e.deltaY > 0
            ? Math.min(RANGES.length - 1, i + 1)
            : Math.max(0, i - 1);
        if (n !== i) {
          setHovDay(null);
          playScroll();
        }
        return n;
      });
    };
    el.addEventListener("wheel", onW, { passive: false });
    return () => el.removeEventListener("wheel", onW);
  }, []);
  const [rLbl, rDays] = RANGES[ri],
    days = buildSeries(leads, acts, rDays);
  const rawMax = Math.max(1, ...days.flatMap((x) => [x.leads, x.acts]));
  const step = Math.max(1, Math.ceil(rawMax / 4)),
    maxV = step * 4;
  const W = 560,
    H = 195,
    PL = 30,
    PR = 14,
    PT = 14,
    PB = 26,
    cw = W - PL - PR,
    ch = H - PT - PB;
  const pts = (k) =>
    days.map((x, i) => [
      PL + (days.length > 1 ? i * (cw / (days.length - 1)) : cw / 2),
      PT + ch - (x[k] / maxV) * ch,
    ]);
  const smooth = (p) =>
    p.reduce((acc, pt, i, a) => {
      if (!i) return `M${pt[0].toFixed(1)},${pt[1].toFixed(1)}`;
      const p0 = a[i - 1],
        cx = (p0[0] + pt[0]) / 2;
      return (
        acc +
        ` C${cx.toFixed(1)},${p0[1].toFixed(1)} ${cx.toFixed(1)},${pt[1].toFixed(1)} ${pt[0].toFixed(1)},${pt[1].toFixed(1)}`
      );
    }, "");
  const areaOf = (p) =>
    smooth(p) +
    ` L${p[p.length - 1][0].toFixed(1)},${PT + ch} L${p[0][0].toFixed(1)},${PT + ch} Z`;
  const lp = pts("leads"),
    ap = pts("acts"),
    cp = pts("calls"),
    hitW = Math.max(16, cw / Math.max(1, days.length));
  const stgRows = STAGES.map((s) => ({
    s,
    n: leads.filter((l) => l.stage === s).length,
    c: STG[s][1],
  })).filter((x) => x.n > 0);
  const tot = leads.length || 1,
    R = 52,
    C = 2 * Math.PI * R;
  let off = 0;
  const arcs = stgRows.map((x) => {
    const len = (x.n / tot) * C,
      item = { ...x, len, off };
    off += len;
    return item;
  });
  const actList = acts || [],
    actTypes = [
      ["call", "Calls", "#199d5b", () => go("calls")],
      ["chat", "Chats", "#0dcaf0", () => go("waweb")], // Meta inbox disabled: use WhatsApp Web
      ["note", "Notes", "#f7b924", () => go("leads")],
      ["stage", "Stage moves", "#7b4bd6", () => go("pipeline")],
    ].map(([k, l, c, fn]) => ({
      k,
      l,
      c,
      fn,
      n: actList.filter((a) => a.type === k).length,
    }));
  const maxAct = Math.max(1, ...actTypes.map((a) => a.n));
  const camps = (ad?.campaigns || []).slice(0, 5),
    maxSp = Math.max(1, ...camps.map((c) => +c.spend || 0));
  return (
    <>
      <div className="crm-charts-row">
        <div className="card mb-0 h-100">
          <div className="card-header py-2 px-3 d-flex justify-content-between align-items-center gap-2">
            <div className="d-flex align-items-center gap-3 min-width-0">
              <h6 className="mb-0 fw-semibold">Activity &amp; Leads</h6>
              <div className="d-none d-sm-flex gap-2 fs-11 text-muted">
                <span className="d-inline-flex align-items-center gap-1">
                  <i
                    className="ti ti-circle-filled fs-10"
                    style={{ color: "#e41f07" }}
                  />
                  Leads
                </span>
                <span className="d-inline-flex align-items-center gap-1">
                  <i
                    className="ti ti-circle-filled fs-10"
                    style={{ color: "#199d5b" }}
                  />
                  Calls
                </span>
                <span className="d-inline-flex align-items-center gap-1">
                  <i
                    className="ti ti-circle-filled fs-10"
                    style={{ color: "#0dcaf0" }}
                  />
                  Acts
                </span>
              </div>
            </div>
            <div ref={rWrap} className="position-relative flex-shrink-0">
              <button
                type="button"
                className="btn btn-sm btn-outline-light shadow d-inline-flex align-items-center gap-2"
                aria-label="Time range"
                aria-expanded={rOpen}
                onClick={() => setROpen((v) => !v)}
              >
                <i className="ti ti-calendar-time fs-13 text-primary" />
                <span>{RANGES[ri][2]}</span>
                <i
                  className={
                    "ti ti-chevron-" +
                    (rOpen ? "up" : "down") +
                    " fs-12 text-muted"
                  }
                />
              </button>
              {rOpen && (
                <div className="card crm-range-drop">
                  {RANGES.map(([shortLbl, , name], idx) => (
                    <button
                      key={name}
                      type="button"
                      className={"crm-cc-item" + (idx === ri ? " active" : "")}
                      onClick={() => {
                        setRi(idx);
                        setHovDay(null);
                        setROpen(false);
                      }}
                    >
                      <span className="d-inline-flex align-items-center gap-2">
                        <i
                          className={
                            "ti " +
                            (idx === ri ? "ti-check" : "ti-clock") +
                            " fs-13"
                          }
                        />
                        <span>{name}</span>
                      </span>
                      <span
                        className="badge badge-soft-secondary"
                        style={{ fontSize: 10 }}
                      >
                        {shortLbl}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div
            ref={graphRef}
            className="card-body p-3"
            style={{
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
            }}
          >
            <svg
              key={ri}
              viewBox={`0 0 ${W} ${H}`}
              className="w-100"
              style={{
                width: "100%",
                height: "auto",
                display: "block",
                overflow: "visible",
              }}
            >
              <defs>
                <linearGradient id="gL" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#e41f07" stopOpacity=".28" />
                  <stop offset="100%" stopColor="#e41f07" stopOpacity=".02" />
                </linearGradient>
                <linearGradient id="gA" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0dcaf0" stopOpacity=".24" />
                  <stop offset="100%" stopColor="#0dcaf0" stopOpacity=".02" />
                </linearGradient>
                <clipPath id={"cClip" + ri}>
                  <rect
                    className="crm-chart-clip"
                    x="0"
                    y="0"
                    width={W}
                    height={H}
                  />
                </clipPath>
              </defs>
              {[0, 1, 2, 3, 4].map((n) => {
                const val = n * step,
                  y = PT + ch - (val / maxV) * ch;
                return (
                  <g key={n}>
                    <line
                      x1={PL}
                      y1={y}
                      x2={W - PR}
                      y2={y}
                      stroke="#eceef1"
                      strokeDasharray="4 4"
                    />
                    <text
                      x={PL - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      fontSize="11"
                      fill="#8c939d"
                    >
                      {val}
                    </text>
                  </g>
                );
              })}
              {hovDay != null && lp[hovDay] && (
                <line
                  x1={lp[hovDay][0]}
                  y1={PT}
                  x2={lp[hovDay][0]}
                  y2={PT + ch}
                  stroke="#cbd5e1"
                  strokeWidth="1.2"
                  strokeDasharray="4 3"
                />
              )}
              <g clipPath={`url(#cClip${ri})`}>
                <path
                  className="crm-chart-area"
                  d={areaOf(ap)}
                  fill="url(#gA)"
                />
                <path
                  className="crm-chart-line"
                  pathLength="100"
                  d={smooth(ap)}
                  fill="none"
                  stroke="#0dcaf0"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
                <path
                  className="crm-chart-area"
                  d={smooth(cp)}
                  fill="none"
                  stroke="#199d5b"
                  strokeWidth="1.8"
                  strokeDasharray="5 4"
                  strokeLinecap="round"
                />
                <path
                  className="crm-chart-area"
                  d={areaOf(lp)}
                  fill="url(#gL)"
                />
                <path
                  className="crm-chart-line"
                  pathLength="100"
                  d={smooth(lp)}
                  fill="none"
                  stroke="#e41f07"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              </g>
              {days.map((x, i) => (
                <g
                  key={x.key}
                  style={{ cursor: "pointer" }}
                  onMouseEnter={() => setHovDay(i)}
                  onMouseLeave={() => setHovDay(null)}
                >
                  <rect
                    x={lp[i][0] - hitW / 2}
                    y={PT}
                    width={hitW}
                    height={ch + PB}
                    fill="transparent"
                  />
                  {hovDay === i && (
                    <>
                      <circle
                        cx={ap[i][0]}
                        cy={ap[i][1]}
                        r="5"
                        fill="#0dcaf0"
                        stroke="#fff"
                        strokeWidth="2"
                      />
                      <circle
                        cx={cp[i][0]}
                        cy={cp[i][1]}
                        r="4.5"
                        fill="#199d5b"
                        stroke="#fff"
                        strokeWidth="1.8"
                      />
                      <circle
                        cx={lp[i][0]}
                        cy={lp[i][1]}
                        r="5"
                        fill="#e41f07"
                        stroke="#fff"
                        strokeWidth="2"
                      />
                    </>
                  )}
                  {(x.showLbl || hovDay === i) && (
                    <text
                      x={lp[i][0]}
                      y={H - 5}
                      textAnchor="middle"
                      fontSize="11"
                      fill={hovDay === i ? "#111" : "#8c939d"}
                      fontWeight={hovDay === i ? "700" : "400"}
                    >
                      {x.lbl}
                    </text>
                  )}
                </g>
              ))}
              {hovDay != null &&
                days[hovDay] &&
                (() => {
                  const x = days[hovDay],
                    tx = Math.min(W - 186, Math.max(PL, lp[hovDay][0] - 92));
                  return (
                    <g
                      style={{
                        pointerEvents: "none",
                        filter: "drop-shadow(0 6px 14px rgba(15,23,42,.12))",
                      }}
                    >
                      <rect
                        x={tx}
                        y={2}
                        width="184"
                        height="44"
                        rx="8"
                        fill="#ffffff"
                        stroke="#e5e7eb"
                        strokeWidth="1"
                      />
                      <text
                        x={tx + 10}
                        y={17}
                        fontSize="10.5"
                        fontWeight="700"
                        fill="#111827"
                      >
                        {x.d}
                      </text>
                      <circle cx={tx + 106} cy={13.5} r="3.5" fill="#e41f07" />
                      <text
                        x={tx + 113}
                        y={17}
                        fontSize="10"
                        fontWeight="600"
                        fill="#374151"
                      >
                        {x.leads} Lead{x.leads === 1 ? "" : "s"}
                      </text>
                      <circle cx={tx + 13} cy={32.5} r="3" fill="#199d5b" />
                      <text x={tx + 19} y={36} fontSize="9.5" fill="#4b5563">
                        {x.calls} Calls
                      </text>
                      <circle cx={tx + 70} cy={32.5} r="3" fill="#0dcaf0" />
                      <text x={tx + 76} y={36} fontSize="9.5" fill="#4b5563">
                        {x.chats} Chats
                      </text>
                      <circle cx={tx + 127} cy={32.5} r="3" fill="#f7b924" />
                      <text x={tx + 133} y={36} fontSize="9.5" fill="#4b5563">
                        {x.notes} Notes
                      </text>
                    </g>
                  );
                })()}
            </svg>
            <div
              className="text-center text-muted fs-12 mt-2"
              style={{ minHeight: 18 }}
            >
              {hovDay != null && days[hovDay] ? (
                <>
                  <b>{days[hovDay].d}</b> · {days[hovDay].leads} Leads ·{" "}
                  {days[hovDay].calls} Calls · {days[hovDay].chats} Chats ·{" "}
                  {days[hovDay].notes} Notes
                </>
              ) : (
                <>
                  {rLbl} Total: <b>{days.reduce((s, x) => s + x.leads, 0)}</b>{" "}
                  Leads · <b>{days.reduce((s, x) => s + x.calls, 0)}</b> Calls ·{" "}
                  <b>{days.reduce((s, x) => s + x.chats, 0)}</b> Chats ·{" "}
                  <b>{days.reduce((s, x) => s + x.notes, 0)}</b> Notes
                </>
              )}
            </div>
          </div>
        </div>
        <div className="card mb-0 h-100">
          <div className="card-header py-2 px-3">
            <h6 className="mb-0 fw-semibold">Pipeline Breakdown</h6>
          </div>
          <div
            className="card-body p-3"
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              minWidth: 0,
            }}
          >
            <svg
              viewBox="0 0 136 136"
              className="flex-shrink-0"
              style={{ width: "clamp(104px,10.5vw,144px)", height: "auto" }}
            >
              <circle
                cx="68"
                cy="68"
                r={R}
                fill="none"
                stroke="#f1f3f5"
                strokeWidth="18"
              />
              {arcs.map((a, idx) => (
                <circle
                  key={a.s}
                  cx="68"
                  cy="68"
                  r={R}
                  fill="none"
                  stroke={a.c}
                  strokeWidth={hovStg === a.s ? 21 : 18}
                  strokeDasharray={`${ready ? a.len : 0} ${C}`}
                  strokeDashoffset={-a.off}
                  transform="rotate(-90 68 68)"
                  style={{
                    cursor: "pointer",
                    transition: `stroke-dasharray .9s cubic-bezier(.22,1,.36,1) ${idx * 80}ms, stroke-width .15s ease`,
                  }}
                  onMouseEnter={() => setHovStg(a.s)}
                  onMouseLeave={() => setHovStg(null)}
                  onClick={() => go("leads", { stage: a.s })}
                />
              ))}
              <text
                x="68"
                y="64"
                textAnchor="middle"
                fontSize="20"
                fontWeight="700"
                fill="#1f2020"
              >
                {hovStg
                  ? stgRows.find((x) => x.s === hovStg)?.n || 0
                  : leads.length}
              </text>
              <text x="68" y="81" textAnchor="middle" fontSize="11" fill="#777">
                {hovStg || "Leads"}
              </text>
            </svg>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
                flex: 1,
                minWidth: 0,
              }}
            >
              {stgRows.map((a) => (
                <div
                  key={a.s}
                  className="crm-click px-1 py-1 rounded"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 4,
                    fontSize: 12,
                  }}
                  onMouseEnter={() => setHovStg(a.s)}
                  onMouseLeave={() => setHovStg(null)}
                  onClick={() => go("leads", { stage: a.s })}
                >
                  <span
                    className="text-truncate"
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 5,
                      minWidth: 0,
                    }}
                  >
                    <i
                      className="ti ti-circle-filled fs-10 flex-shrink-0"
                      style={{ color: a.c }}
                    />
                    <span className="text-truncate">{a.s}</span>
                  </span>
                  <b className="flex-shrink-0">
                    {a.n}{" "}
                    <small className="text-muted fw-normal">
                      ({Math.round((a.n / tot) * 100)}%)
                    </small>
                  </b>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="card mb-0 h-100">
          <div className="card-header py-2 px-3 d-flex justify-content-between align-items-center">
            <h6 className="mb-0 fw-semibold">Activity Mix</h6>
            <small className="text-muted">{actList.length} total</small>
          </div>
          <div
            className="card-body p-3"
            style={{
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
              gap: 10,
            }}
          >
            {actTypes.map((a) => (
              <div key={a.k} className="crm-click w-100" onClick={a.fn}>
                <div
                  className="fs-12 mb-1"
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <span>
                    <i
                      className="ti ti-circle-filled fs-10 me-1"
                      style={{ color: a.c }}
                    />
                    {a.l}
                  </span>
                  <b>{a.n}</b>
                </div>
                <div className="crm-bar">
                  <i
                    style={{
                      width:
                        (a.n
                          ? Math.max(6, Math.round((a.n / maxAct) * 100))
                          : 0) + "%",
                      background: a.c,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
        {camps.length > 0 && (
          <div className="card mb-0 h-100 crm-meta-camp">
            <div className="card-header py-2 px-3 d-flex justify-content-between align-items-center gap-2">
              <h6 className="mb-0 fw-semibold">Top Meta Campaigns</h6>
              <button
                type="button"
                className="btn btn-sm btn-outline-light py-0 px-2"
                onClick={() => go("adreport")}
              >
                Report
              </button>
            </div>
            <div
              className="card-body p-3"
              style={{
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                gap: 8,
              }}
            >
              {camps.map((c) => (
                <div
                  key={c.campaignId}
                  className="crm-click w-100"
                  onClick={() => go("adreport")}
                >
                  <div
                    className="mb-1 fs-12"
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <span
                      className="fw-medium text-truncate"
                      style={{ flex: 1, minWidth: 0 }}
                    >
                      {c.campaign || c.name}
                    </span>
                    <small className="text-muted flex-shrink-0">
                      <b>{money(c.spend, ad.currency)}</b> · {c.metaLeads || 0}
                      M/{c.leads}C
                    </small>
                  </div>
                  <div className="crm-bar">
                    <i
                      style={{
                        width:
                          Math.max(
                            4,
                            Math.round(((+c.spend || 0) / maxSp) * 100),
                          ) + "%",
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
