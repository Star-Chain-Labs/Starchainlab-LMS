"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  queryDataNode,
  drillDownNode,
  rollUpNode,
  collapseNodeToRoot,
  zoomTimeGrain,
  TIME_GRAINS,
} from "../lib/dash-nodes";
import { extractItemDay, extractItemTimestamp } from "../lib/dash-series";
import { STAGES, inr, day, isOpen, followDay } from "../lib/store";
import EChartBox from "./EChartBox";
import { DataTable, Tr, Td, Badge, PRIO_META } from "./ui";

function daysSince(ms) {
  if (!ms) return "—";
  const d = Math.max(0, Math.floor((Date.now() - ms) / 864e5));
  return `${d}d`;
}

export default function FocusModal({ node, data, onChangeNode, onClose, openLead }) {
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState({ key: "date", dir: "desc" });
  const [selectedLeadId, setSelectedLeadId] = useState(null);
  const chartBoxRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") {
        if (selectedLeadId) setSelectedLeadId(null);
        else onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, selectedLeadId]);

  useEffect(() => {
    const el = chartBoxRef.current;
    if (!el || !node) return;
    const onWheel = (e) => {
      e.preventDefault();
      onChangeNode(zoomTimeGrain(node, e.deltaY < 0 ? "in" : "out"));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [node, onChangeNode]);

  const res = useMemo(() => (node ? queryDataNode(node, data) : null), [node, data]);
  const records = res?.records || [];

  // Lead-level lookup for enrichment (last note, days since contact, timeline)
  const leads = data?.leads || [];
  const acts = data?.acts || [];
  const calls = data?.calls || [];
  const inv = data?.inv || [];
  const payments = data?.payments || [];
  const t = day();

  const lastActByLead = useMemo(() => {
    const m = new Map();
    acts.forEach((a) => {
      const ts = extractItemTimestamp(a);
      const prev = m.get(a.leadId);
      if (!prev || ts > prev.ts) m.set(a.leadId, { ts, text: a.text || a.type || "" });
    });
    return m;
  }, [acts]);

  const enriched = useMemo(() => {
    return records.map((r) => {
      const lid = r.leadId || (r.phone ? r.id : "");
      const la = lid ? lastActByLead.get(lid) : null;
      const ts = la?.ts || extractItemTimestamp(r);
      return {
        ...r,
        _lid: lid,
        _val: Number(r.value ?? r.amount ?? 0),
        _ts: ts,
        _lastNote: la?.text || r.text || "—",
        _daysSince: daysSince(ts),
      };
    });
  }, [records, lastActByLead]);

  const kpis = useMemo(() => {
    const cnt = enriched.length;
    const totalVal = enriched.reduce((s, r) => s + r._val, 0);
    const avgVal = cnt ? Math.round(totalVal / cnt) : 0;
    const won = enriched.filter((r) => r.stage === "Won").length;
    const lost = enriched.filter((r) => r.stage === "Lost").length;
    const open = enriched.filter((r) => isOpen(r)).length;
    const od = enriched.filter((r) => isOpen(r) && r.follow && followDay(r.follow) < t).length;
    const latestTs = enriched.reduce((m, r) => Math.max(m, r._ts || 0), 0);
    return {
      cnt,
      totalVal: inr(totalVal),
      avgVal: inr(avgVal),
      won,
      lost,
      open,
      od,
      lastAct: latestTs ? daysSince(latestTs) + " ago" : "—",
    };
  }, [enriched, t]);

  // Time-series chart grouped by selected grain
  const timeBars = useMemo(() => {
    const g = node?.timeGrain || "day";
    const map = new Map();
    enriched.forEach((r) => {
      const d = extractItemDay(r);
      if (!d) return;
      let key = d;
      if (g === "month") key = d.slice(0, 7);
      else if (g === "week") {
        const dt = new Date(`${d}T00:00:00Z`);
        const wk = Math.ceil(dt.getUTCDate() / 7);
        key = `${d.slice(0, 7)} W${wk}`;
      } else if (g === "hour") {
        const hr = r._ts ? new Date(r._ts).getHours() : 0;
        key = `${String(hr).padStart(2, "0")}:00`;
      }
      map.set(key, (map.get(key) || 0) + 1);
    });
    return Array.from(map.entries())
      .sort((a, b) => (a[0] > b[0] ? 1 : -1))
      .slice(-16)
      .map(([label, val]) => ({ label, val, disp: String(val), color: "#0dcaf0" }));
  }, [enriched, node?.timeGrain]);

  // 4 side-by-side breakdown charts (only shown if >= 2 distinct values)
  const breakdowns = useMemo(() => {
    const palette = ["#0dcaf0", "#e41f07", "#198754", "#ffc107", "#7b4bd6", "#6366f1"];
    const mk = (fn) => {
      const m = new Map();
      enriched.forEach((r) => {
        const k = fn(r);
        if (k) m.set(k, (m.get(k) || 0) + 1);
      });
      return Array.from(m.entries()).map(([label, val], i) => ({
        label,
        val,
        disp: String(val),
        color: palette[i % palette.length],
      }));
    };
    const stageBars = STAGES.map((s, i) => ({
      label: s,
      val: enriched.filter((r) => r.stage === s).length,
      disp: String(enriched.filter((r) => r.stage === s).length),
      color: palette[i % palette.length],
    })).filter((b) => b.val > 0);
    const ownerBars = mk((r) => r.owner || r.by || "");
    const valStageBars = STAGES.map((s, i) => {
      const sumV = enriched.filter((r) => r.stage === s).reduce((a, r) => a + r._val, 0);
      return { label: s, val: sumV, disp: inr(sumV), color: palette[i % palette.length] };
    }).filter((b) => b.val > 0);
    const fuBars = mk((r) => {
      const fd = followDay(r.follow);
      if (!fd) return "Not Set";
      if (fd < t) return "Overdue";
      if (fd === t) return "Today";
      return "Upcoming";
    });
    return {
      stage: stageBars.length >= 2 ? stageBars : null,
      owner: ownerBars.length >= 2 ? ownerBars : null,
      valStage: valStageBars.length >= 2 ? valStageBars : null,
      followup: fuBars.length >= 2 ? fuBars : null,
    };
  }, [enriched, t]);

  const filteredTable = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? enriched.filter((r) =>
          `${r.name || ""} ${r.phone || ""} ${r.owner || ""} ${r.source || ""} ${r.stage || ""} ${r._lastNote || ""}`
            .toLowerCase()
            .includes(q),
        )
      : enriched;
    return [...list].sort((a, b) => {
      const dir = sortBy.dir === "asc" ? 1 : -1;
      if (sortBy.key === "value") return (a._val - b._val) * dir;
      if (sortBy.key === "name") return String(a.name || "").localeCompare(String(b.name || "")) * dir;
      return ((a._ts || 0) - (b._ts || 0)) * dir;
    });
  }, [enriched, search, sortBy]);

  if (!node || !res || typeof document === "undefined") return null;

  const breadcrumbs = [...(node.history || []), node];
  const singleLeadId =
    selectedLeadId ||
    (enriched.length === 1 && enriched[0]._lid ? enriched[0]._lid : null);
  const activeLead = singleLeadId ? leads.find((l) => l.id === singleLeadId) : null;

  const handleDrill = (field, value) => {
    onChangeNode(
      drillDownNode(node, {
        filter: { field, op: field === "day" ? "day" : "eq", value, label: value },
      }),
    );
  };

  const toggleSort = (key) => {
    setSortBy((s) => ({ key, dir: s.key === key && s.dir === "desc" ? "asc" : "desc" }));
  };

  return createPortal(
    <div
      className="crm-ov"
      style={{ position: "fixed", inset: 0, zIndex: 10050, display: "flex", alignItems: "center", justifyContent: "center", padding: 12 }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Focus view: ${node.label}`}
    >
      <div
        className="card mb-0 shadow-lg"
        style={{
          width: "min(1180px, 96vw)",
          height: "min(860px, 90vh)",
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="card-header py-3 px-4 d-flex flex-wrap justify-content-between align-items-center gap-2 bg-white" style={{ flexShrink: 0 }}>
          <div className="d-flex flex-column gap-1 min-width-0">
            {breadcrumbs.length > 1 && (
              <div className="d-flex flex-wrap align-items-center gap-1 fs-12 text-muted">
                {breadcrumbs.map((b, idx) => (
                  <span key={`${b.id}-${idx}`} className="d-inline-flex align-items-center gap-1">
                    {idx > 0 && <i className="ti ti-chevron-right fs-11" />}
                    <button
                      type="button"
                      className="btn btn-sm p-0 border-0 text-decoration-none"
                      style={{
                        fontSize: 12,
                        fontWeight: idx === breadcrumbs.length - 1 ? 700 : 500,
                        color: idx === breadcrumbs.length - 1 ? "#0f172a" : "#64748b",
                      }}
                      onClick={() => {
                        setSelectedLeadId(null);
                        if (idx < breadcrumbs.length - 1) {
                          onChangeNode({ ...b, history: breadcrumbs.slice(0, idx) });
                        }
                      }}
                    >
                      {b.label}
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="d-flex align-items-center gap-2 flex-wrap">
              <h5 className="mb-0 fw-bold">{node.label}</h5>
              <span className="badge badge-soft-primary">{res.headline}</span>
              <span className="badge badge-soft-secondary">{res.timeLabel}</span>
              <span className="badge badge-soft-info">Grain: {node.timeGrain || "day"}</span>
              {res.delta && <span className="badge badge-soft-success">{res.delta}</span>}
            </div>
          </div>

          <div className="d-flex align-items-center gap-2 flex-shrink-0">
            {selectedLeadId && (
              <button type="button" className="btn btn-sm btn-outline-light text-dark border" onClick={() => setSelectedLeadId(null)}>
                ← Back to Records
              </button>
            )}
            {(node.history?.length || 0) > 0 && (
              <>
                <button type="button" className="btn btn-sm btn-outline-light text-dark border" onClick={() => onChangeNode(rollUpNode(node))}>
                  ← Back
                </button>
                <button type="button" className="btn btn-sm btn-outline-light text-dark border" onClick={() => onChangeNode(collapseNodeToRoot(node))}>
                  ↺ Collapse all
                </button>
              </>
            )}
            <div className="btn-group btn-group-sm" role="group" aria-label="Time grain zoom">
              {TIME_GRAINS.map((g) => (
                <button
                  key={g}
                  type="button"
                  className={`btn btn-sm ${node.timeGrain === g ? "btn-primary" : "btn-outline-light text-dark border"}`}
                  style={{ fontSize: 11, textTransform: "capitalize" }}
                  onClick={() => onChangeNode({ ...node, timeGrain: g })}
                >
                  {g}
                </button>
              ))}
            </div>
            <button type="button" className="btn-close" aria-label="Close" onClick={onClose} />
          </div>
        </div>

        <div
          className="card-body p-3 px-4"
          style={{
            flex: "1 1 0%",
            minHeight: 0,
            overflowY: "auto",
            overflowX: "hidden",
            WebkitOverflowScrolling: "touch",
          }}
        >
          {activeLead ? (
            <div className="d-flex flex-column gap-3">
              <div className="card mb-0 border bg-light">
                <div className="card-body p-3 d-flex flex-wrap justify-content-between align-items-center gap-3">
                  <div>
                    <h5 className="mb-1 fw-bold">{activeLead.name}</h5>
                    <div className="text-muted fs-13">
                      {activeLead.phone} · {activeLead.email || "No email"} · Source: {activeLead.source || "Direct"} · Owner: {activeLead.owner}
                    </div>
                  </div>
                  <div className="d-flex align-items-center gap-2">
                    <span className="badge badge-soft-info">{activeLead.stage}</span>
                    <span className="badge badge-soft-success">{inr(activeLead.value)}</span>
                    {openLead && (
                      <button type="button" className="btn btn-sm btn-primary" onClick={() => openLead(activeLead.id)}>
                        Open Full Lead Page
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <div className="row g-3">
                <div className="col-md-6">
                  <div className="card mb-0 h-100">
                    <div className="card-header py-2"><h6 className="mb-0">Timeline &amp; Messages</h6></div>
                    <div className="card-body p-2 overflow-auto" style={{ maxHeight: 240 }}>
                      {acts.filter((a) => a.leadId === activeLead.id).slice(0, 15).map((a) => (
                        <div key={a.id} className="py-1 border-bottom fs-12">
                          <b>{a.type}</b>: {a.text}
                          <div className="text-muted fs-11">{String(a.at || "").slice(0, 16).replace("T", " ")}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="col-md-6">
                  <div className="card mb-0 h-100">
                    <div className="card-header py-2"><h6 className="mb-0">Calls, Quotations &amp; Payments</h6></div>
                    <div className="card-body p-2 overflow-auto" style={{ maxHeight: 240 }}>
                      <div className="fs-12 mb-2">
                        <b>Calls:</b> {calls.filter((c) => c.leadId === activeLead.id).length} ·{" "}
                        <b>Quotations:</b> {inv.filter((d) => d.leadId === activeLead.id).length} ·{" "}
                        <b>Payments:</b> {payments.filter((p) => p.leadId === activeLead.id).length}
                      </div>
                      {payments.filter((p) => p.leadId === activeLead.id).map((p) => (
                        <div key={p.id} className="py-1 border-bottom fs-12 text-success">
                          Paid {inr(p.amount)} ({p.method || "UPI"})
                        </div>
                      ))}
                      {inv.filter((d) => d.leadId === activeLead.id).map((d) => (
                        <div key={d.id} className="py-1 border-bottom fs-12">
                          {d.type} · {inr(d.amount)} ({d.status})
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div
                className="mb-3"
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(115px, 1fr))",
                  gap: 8,
                }}
              >
                {[
                  ["Records", kpis.cnt],
                  ["Total Value", kpis.totalVal],
                  ["Avg Value", kpis.avgVal],
                  ["Won", kpis.won],
                  ["Lost", kpis.lost],
                  ["Open", kpis.open],
                  ["Overdue", kpis.od],
                  ["Last Activity", kpis.lastAct],
                ].map(([lbl, val]) => (
                  <div key={lbl} className="border rounded p-2 bg-light text-center" style={{ minWidth: 0 }}>
                    <div className="text-muted fs-11 text-truncate">{lbl}</div>
                    <div className="fw-bold fs-14 text-truncate">{val}</div>
                  </div>
                ))}
              </div>

              <div ref={chartBoxRef} className="border rounded p-2 mb-3 bg-white">
                <div className="d-flex justify-content-between align-items-center px-2 mb-1">
                  <span className="fs-12 fw-semibold">Records Over Time ({node.timeGrain || "day"})</span>
                  <span className="fs-11 text-muted">Scroll wheel to zoom grain</span>
                </div>
                <EChartBox type="area" bars={timeBars} height={165} />
              </div>

              {(breakdowns.stage || breakdowns.owner || breakdowns.valStage || breakdowns.followup) && (
                <div
                  className="mb-3"
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
                    gap: 10,
                  }}
                >
                  {breakdowns.stage && (
                    <div className="border rounded p-2 bg-white" style={{ minWidth: 0 }}>
                      <div className="fs-12 fw-semibold mb-1">By Stage</div>
                      <EChartBox type="funnel" bars={breakdowns.stage} height={150} onClickItem={(v) => handleDrill("stage", v)} />
                    </div>
                  )}
                  {breakdowns.owner && (
                    <div className="border rounded p-2 bg-white" style={{ minWidth: 0 }}>
                      <div className="fs-12 fw-semibold mb-1">By Owner</div>
                      <EChartBox type="hbar" bars={breakdowns.owner} height={150} onClickItem={(v) => handleDrill("owner", v)} />
                    </div>
                  )}
                  {breakdowns.valStage && (
                    <div className="border rounded p-2 bg-white" style={{ minWidth: 0 }}>
                      <div className="fs-12 fw-semibold mb-1">Value by Stage</div>
                      <EChartBox type="column" bars={breakdowns.valStage} height={150} onClickItem={(v) => handleDrill("stage", v)} />
                    </div>
                  )}
                  {breakdowns.followup && (
                    <div className="border rounded p-2 bg-white" style={{ minWidth: 0 }}>
                      <div className="fs-12 fw-semibold mb-1">Follow-up Status</div>
                      <EChartBox type="donut" bars={breakdowns.followup} subtitle={`${kpis.cnt} leads`} height={150} onClickItem={(v) => handleDrill("followup_status", v)} />
                    </div>
                  )}
                </div>
              )}

              <div className="d-flex justify-content-between align-items-center mb-2 gap-2">
                <span className="fs-12 fw-semibold">Underlying Records ({filteredTable.length})</span>
                <input
                  type="search"
                  className="form-control form-control-sm"
                  style={{ maxWidth: 260 }}
                  placeholder="Search name, phone, owner, note..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>

              <DataTable
                head={[
                  "Name",
                  "Phone",
                  "Source",
                  "Stage",
                  "Priority",
                  "Owner",
                  "Value",
                  "Follow-up",
                  "Last Note",
                  "Days Since",
                ]}
              >
                {filteredTable.slice(0, 40).map((r, i) => {
                  const pm = PRIO_META[r.followPriority];
                  return (
                    <Tr
                      key={r.id || i}
                      onClick={r._lid ? () => setSelectedLeadId(r._lid) : undefined}
                    >
                      <Td className="fw-medium">{r.name || r.campaign || r.phone || r.id}</Td>
                      <Td className="text-muted">{r.phone || "—"}</Td>
                      <Td>{r.source || "—"}</Td>
                      <Td><Badge s={r.stage || r.status || r.type || "—"} /></Td>
                      <Td>
                        {pm ? (
                          <span className="badge" style={{ background: pm.bg, color: pm.color, fontWeight: 600 }}>
                            {r.followPriority}
                          </span>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </Td>
                      <Td>{r.owner || r.by || "—"}</Td>
                      <Td>{r._val ? inr(r._val) : "—"}</Td>
                      <Td>{r.follow ? String(r.follow).slice(0, 10) : "—"}</Td>
                      <Td wrap>
                        <span style={{ whiteSpace: "normal", wordBreak: "break-word", display: "block", maxWidth: 320 }}>
                          {r._lastNote}
                        </span>
                      </Td>
                      <Td className="text-muted">{r._daysSince}</Td>
                    </Tr>
                  );
                })}
              </DataTable>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
