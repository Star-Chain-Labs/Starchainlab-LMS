"use client";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { crmCache } from "../lib/waCache";
import { inr, day, csv, OWNERS } from "../lib/store";
import { toast } from "../lib/toast";
import {
  DataTable,
  Tr,
  Td,
  Empty,
  PaginationBar,
  Modal,
  Field,
  DynamicSelect,
  Btn,
  Pri,
  PageSkeleton,
} from "./ui";
import EChartBox from "./EChartBox";

const SEV_META = {
  Healthy: { cls: "success", icon: "circle-check" },
  Warning: { cls: "warning", icon: "alert-circle" },
  Stuck: { cls: "danger", icon: "clock-exclamation" },
  Critical: { cls: "danger", icon: "flame" },
};

function addMonth(ym, delta) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

export default function PipelineAnalytics({ crm, openLead }) {
  const isAdmin = String(crm?.me?.role || "").toLowerCase() === "admin";
  const curMonth = day().slice(0, 7);
  const [month, setMonth] = useState(curMonth);
  const [ownerFlt, setOwnerFlt] = useState("");
  const [stageFlt, setStageFlt] = useState("");
  const [statusFlt, setStatusFlt] = useState("");
  const [sortBy, setSortBy] = useState("priority");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  const [explainKey, setExplainKey] = useState(null);
  const [snoozeDeal, setSnoozeDeal] = useState(null);
  const [snoozeUntil, setSnoozeUntil] = useState(day(3));
  const [snoozeReason, setSnoozeReason] = useState("");
  const [snoozeBusy, setSnoozeBusy] = useState(false);

  const [cfgOpen, setCfgOpen] = useState(false);
  const [cfgDraft, setCfgDraft] = useState(null);
  const [cfgBusy, setCfgBusy] = useState(false);

  const fcQ = useQuery(
    {
      queryKey: ["pipelineForecast", month, ownerFlt],
      queryFn: () =>
        crm.api(
          `/pipeline/forecast?month=${encodeURIComponent(month)}&owner=${encodeURIComponent(ownerFlt)}`,
        ),
    },
    crmCache,
  );

  const ageQ = useQuery(
    {
      queryKey: ["pipelineAgeing", ownerFlt, stageFlt, statusFlt, sortBy, page, pageSize],
      queryFn: () =>
        crm.api(
          `/pipeline/ageing?owner=${encodeURIComponent(ownerFlt)}&stage=${encodeURIComponent(stageFlt)}&status=${encodeURIComponent(statusFlt)}&sort=${encodeURIComponent(sortBy)}&page=${page}&pageSize=${pageSize}`,
        ),
    },
    crmCache,
  );

  const trendQ = useQuery(
    {
      queryKey: ["pipelineTrend", month],
      queryFn: () => crm.api(`/pipeline/forecast/trend?month=${encodeURIComponent(month)}`),
    },
    crmCache,
  );

  const cfgQ = useQuery(
    {
      queryKey: ["pipelineStageConfig"],
      queryFn: () => crm.api("/settings/stages"),
      enabled: isAdmin && cfgOpen,
    },
    crmCache,
  );

  const fc = fcQ.data;
  const age = ageQ.data;
  const trend = trendQ.data;

  const ownerBars = useMemo(
    () =>
      (fc?.byOwner || []).map((o) => ({
        label: o.owner,
        val: o.expected,
        disp: inr(o.expected),
        color: "#0284c7",
      })),
    [fc],
  );

  const stageBars = useMemo(
    () =>
      (fc?.byStage || []).map((s) => ({
        label: s.stage,
        val: s.expected,
        disp: inr(s.expected),
        color: "#6366f1",
      })),
    [fc],
  );

  const trendBars = useMemo(
    () =>
      (trend?.snapshots || []).map((s) => ({
        label: String(s.snapshotDate || "").slice(5),
        val: s.expected,
        disp: inr(s.expected),
        color: "#16a34a",
      })),
    [trend],
  );

  const submitSnooze = async () => {
    if (!snoozeDeal || !snoozeReason.trim()) return toast.error("Snooze reason is required");
    setSnoozeBusy(true);
    try {
      await crm.api(`/deals/${encodeURIComponent(snoozeDeal.id)}/snooze`, {
        method: "POST",
        body: { until: `${snoozeUntil}T23:59:00+05:30`, reason: snoozeReason.trim() },
      });
      toast.success("Alert snoozed");
      setSnoozeDeal(null);
      setSnoozeReason("");
      ageQ.refetch();
    } catch (e) {
      toast.error(e?.msg || "Failed to snooze");
    }
    setSnoozeBusy(false);
  };

  const openConfig = async () => {
    setCfgOpen(true);
    try {
      const r = await crm.api("/settings/stages");
      setCfgDraft({
        stages: r.stages || {},
        monthlyTargets: r.monthlyTargets || {},
        calibration: r.calibration || [],
      });
    } catch {}
  };

  const saveConfig = async () => {
    if (!cfgDraft) return;
    setCfgBusy(true);
    try {
      await crm.api("/settings/stages", {
        method: "PUT",
        body: { stages: cfgDraft.stages, monthlyTargets: cfgDraft.monthlyTargets },
      });
      toast.success("Stage SLA & forecast settings saved");
      setCfgOpen(false);
      fcQ.refetch();
      ageQ.refetch();
    } catch (e) {
      toast.error(e?.msg || "Failed to save stage settings");
    }
    setCfgBusy(false);
  };

  if (fcQ.isPending && !fc && ageQ.isPending && !age) {
    return <PageSkeleton />;
  }

  if (fcQ.isError || ageQ.isError) {
    return (
      <div className="alert alert-danger">
        Unable to load forecast &amp; ageing analytics. Please refresh and try again.
      </div>
    );
  }

  const explainDeals = explainKey ? fc?.explain?.[explainKey] || [] : [];
  const heatmapStages = Object.keys(age?.heatmap || {});

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Top Toolbar: Month Selector, Owner Filter, Settings & Export */}
      <div className="card mb-0 border shadow-sm">
        <div
          className="card-body"
          style={{
            padding: "12px 16px",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <Btn i="chevron-left" onClick={() => setMonth((m) => addMonth(m, -1))}>
              Prev
            </Btn>
            <input
              type="month"
              className="form-control form-control-sm"
              style={{ width: 155 }}
              value={month}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
              aria-label="Forecast Month"
            />
            <Btn i="chevron-right" onClick={() => setMonth((m) => addMonth(m, 1))}>
              Next Month
            </Btn>
            <span className="badge badge-soft-info">
              {fc?.isPastMonth ? "Past Month (Actuals & Snapshots)" : `${fc?.days_left ?? 0} days left in month`}
            </span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {isAdmin && (
              <div style={{ minWidth: 160 }}>
                <DynamicSelect
                  value={ownerFlt}
                  onChange={(v) => {
                    setOwnerFlt(v);
                    setPage(1);
                  }}
                  placeholder="All Owners"
                  options={[
                    { value: "", label: "All Owners" },
                    ...OWNERS.map((o) => ({ value: o, label: o })),
                  ]}
                />
              </div>
            )}
            <Btn
              i="download"
              onClick={() =>
                csv(`stuck-deals-${day()}.csv`, [
                  ["Deal", "Owner", "Stage", "Amount", "Days in Stage", "SLA", "Severity", "Priority", "Reason", "Next Action"],
                  ...(age?.items || []).map((d) => [
                    d.name,
                    d.owner,
                    d.stage,
                    d.amount,
                    d.days_in_stage,
                    d.sla_days,
                    d.age_status,
                    d.priority,
                    d.reason,
                    d.next_action,
                  ]),
                ])
              }
            >
              Export CSV
            </Btn>
            {isAdmin && (
              <Btn i="settings" onClick={openConfig}>
                Stage SLA &amp; Targets
              </Btn>
            )}
          </div>
        </div>
      </div>

      {/* Summary Row (click any number to Explain) */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(165px, 1fr))",
          gap: 12,
        }}
      >
        {[
          ["won", "Won", fc?.won || 0, "success", "trophy"],
          ["expected", "Expected", fc?.expected || 0, "primary", "chart-line"],
          ["commit", "Commit (p ≥ 70%)", fc?.commit || 0, "info", "circle-check"],
          ["best_case", "Best Case (p ≥ 25%)", fc?.best_case || 0, "warning", "trending-up"],
          ["pipeline", "Total Pipeline", fc?.pipeline || 0, "secondary", "stack-2"],
        ].map(([k, lbl, val, col, ic]) => (
          <button
            key={k}
            type="button"
            className="card mb-0 border shadow-sm text-start crm-click"
            style={{ padding: "12px 14px", background: "#fff" }}
            onClick={() => setExplainKey(k)}
            title="Click to see contributing deals & formula"
          >
            <div className="d-flex align-items-center justify-content-between mb-1">
              <small className="text-muted fw-medium">{lbl}</small>
              <i className={`ti ti-${ic} text-${col}`} />
            </div>
            <div className="fw-bold" style={{ fontSize: 18 }}>{inr(val)}</div>
            <small className="text-primary" style={{ fontSize: 11 }}>
              Explain breakdown →
            </small>
          </button>
        ))}
        {fc?.target > 0 && (
          <div className="card mb-0 border shadow-sm" style={{ padding: "12px 14px" }}>
            <small className="text-muted fw-medium">Monthly Target / Gap</small>
            <div className="fw-bold" style={{ fontSize: 18 }}>{inr(fc.target)}</div>
            <small className={fc.gap > 0 ? "text-danger fw-medium" : "text-success fw-medium"}>
              {fc.gap > 0 ? `Gap: ${inr(fc.gap)}` : "Target Achieved"}
            </small>
          </div>
        )}
      </div>

      {/* Ageing Heatmap: Stage x Status */}
      <div className="card mb-0 border shadow-sm">
        <div className="card-header d-flex justify-content-between align-items-center flex-wrap gap-2">
          <h5 className="mb-0">Stage Ageing Heatmap (Click cell to filter)</h5>
          {(stageFlt || statusFlt) && (
            <Btn
              i="x"
              onClick={() => {
                setStageFlt("");
                setStatusFlt("");
                setPage(1);
              }}
            >
              Clear Filter ({stageFlt || "All"} · {statusFlt || "All"})
            </Btn>
          )}
        </div>
        <div className="card-body p-0">
          {heatmapStages.length ? (
            <DataTable head={["Stage", "Healthy", "Warning", "Stuck", "Critical"]}>
              {heatmapStages.map((st) => (
                <Tr key={st}>
                  <Td><b>{st}</b></Td>
                  {["Healthy", "Warning", "Stuck", "Critical"].map((sev) => {
                    const cell = age.heatmap[st]?.[sev] || { count: 0, value: 0 };
                    const active = stageFlt === st && statusFlt === sev;
                    return (
                      <Td key={sev}>
                        <button
                          type="button"
                          className={`btn btn-sm w-100 text-start ${active ? "btn-primary" : "btn-outline-light text-dark border"}`}
                          onClick={() => {
                            setStageFlt(active ? "" : st);
                            setStatusFlt(active ? "" : sev);
                            setPage(1);
                          }}
                        >
                          <div className="fw-bold">{cell.count} deals</div>
                          <small className={active ? "text-white-50" : "text-muted"}>{inr(cell.value)}</small>
                        </button>
                      </Td>
                    );
                  })}
                </Tr>
              ))}
            </DataTable>
          ) : (
            <Empty t="No open deals in pipeline yet." />
          )}
        </div>
      </div>

      {/* Stuck Deals Alert Table */}
      <div className="card mb-0 border shadow-sm">
        <div className="card-header d-flex justify-content-between align-items-center flex-wrap gap-2">
          <h5 className="mb-0">
            Open Deals Ageing &amp; Priority ({age?.total ?? 0})
          </h5>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <div style={{ minWidth: 140 }}>
              <DynamicSelect
                value={statusFlt}
                onChange={(v) => {
                  setStatusFlt(v);
                  setPage(1);
                }}
                placeholder="All Severities"
                options={[
                  { value: "", label: "All Severities" },
                  { value: "Critical", label: "Critical" },
                  { value: "Stuck", label: "Stuck" },
                  { value: "Warning", label: "Warning" },
                  { value: "Healthy", label: "Healthy" },
                ]}
              />
            </div>
            <div style={{ minWidth: 145 }}>
              <DynamicSelect
                value={sortBy}
                onChange={setSortBy}
                options={[
                  { value: "priority", label: "Sort: Priority" },
                  { value: "days", label: "Sort: Days in Stage" },
                  { value: "amount", label: "Sort: Amount" },
                ]}
              />
            </div>
          </div>
        </div>
        <div className="card-body p-0">
          {age?.items?.length ? (
            <>
              <DataTable head={["Deal", "Owner", "Amount", "Stage", "Age / SLA", "Severity", "Reason & Next Action", "Action"]}>
                {age.items.map((d) => {
                  const sm = SEV_META[d.age_status] || SEV_META.Healthy;
                  return (
                    <Tr key={d.id} onClick={() => openLead?.(d.id)}>
                      <Td>
                        <b>{d.name}</b>
                        {d.is_snoozed && (
                          <small className="d-block text-muted">
                            Snoozed until {String(d.snoozed_until).slice(0, 10)}
                          </small>
                        )}
                      </Td>
                      <Td>{d.owner || "—"}</Td>
                      <Td><b>{inr(d.amount)}</b></Td>
                      <Td>{d.stage}</Td>
                      <Td>
                        <b>{d.days_in_stage}d</b> / {d.sla_days}d
                        {d.age_estimated && (
                          <span className="badge badge-soft-secondary ms-1" title="Estimated from updated_at">
                            est.
                          </span>
                        )}
                      </Td>
                      <Td>
                        <span className={`badge badge-soft-${sm.cls} d-inline-flex align-items-center gap-1`}>
                          <i className={`ti ti-${sm.icon}`} />
                          <span>{d.age_status}</span>
                        </span>
                      </Td>
                      <Td>
                        <div className="small text-dark">{d.reason}</div>
                        <small className="text-primary d-block">Next: {d.next_action}</small>
                      </Td>
                      <Td>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-light text-dark border"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSnoozeDeal(d);
                          }}
                        >
                          <i className="ti ti-bell-off me-1" />
                          Snooze
                        </button>
                      </Td>
                    </Tr>
                  );
                })}
              </DataTable>
              <PaginationBar
                page={age.page}
                totalPages={age.totalPages}
                total={age.total}
                pageSize={age.pageSize}
                onPage={setPage}
                onPageSize={(ps) => {
                  setPageSize(ps);
                  setPage(1);
                }}
              />
            </>
          ) : (
            <Empty t="No deals match the selected ageing filters." />
          )}
        </div>
      </div>

      {/* Overdue Open Deals (Past close date — excluded from forecast) */}
      {fc?.overdue?.length > 0 && (
        <div className="card mb-0 border border-danger shadow-sm">
          <div className="card-header d-flex justify-content-between align-items-center bg-soft-danger">
            <h5 className="mb-0 text-danger">
              Overdue Close Dates ({fc.overdue.length}) — Excluded from Forecast
            </h5>
            <b>Total: {inr(fc.overdue_total)}</b>
          </div>
          <div className="card-body p-0">
            <DataTable head={["Deal", "Owner", "Stage", "Amount", "Expected Close Date"]}>
              {fc.overdue.map((d) => (
                <Tr key={d.id} onClick={() => openLead?.(d.id)}>
                  <Td><b>{d.name}</b></Td>
                  <Td>{d.owner || "—"}</Td>
                  <Td>{d.stage}</Td>
                  <Td><b>{inr(d.amount)}</b></Td>
                  <Td className="text-danger fw-semibold">{d.expected_close_date}</Td>
                </Tr>
              ))}
            </DataTable>
          </div>
        </div>
      )}

      {/* Charts: Forecast by Owner, Stage, and Snapshot Trend */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
          gap: 14,
        }}
      >
        <div className="card mb-0 border shadow-sm">
          <div className="card-header"><h6 className="mb-0">Expected Forecast by Owner</h6></div>
          <div className="card-body">
            {ownerBars.length ? <EChartBox type="hbar" bars={ownerBars} height={190} /> : <Empty t="No forecast data." />}
          </div>
        </div>
        <div className="card mb-0 border shadow-sm">
          <div className="card-header"><h6 className="mb-0">Expected Forecast by Stage</h6></div>
          <div className="card-body">
            {stageBars.length ? <EChartBox type="column" bars={stageBars} height={190} /> : <Empty t="No forecast data." />}
          </div>
        </div>
        <div className="card mb-0 border shadow-sm">
          <div className="card-header"><h6 className="mb-0">Monthly Forecast Snapshot Trend</h6></div>
          <div className="card-body">
            {trendBars.length ? <EChartBox type="area" bars={trendBars} height={190} /> : <Empty t="Daily 23:55 IST snapshots will appear here." />}
          </div>
        </div>
      </div>

      {/* Explain This Number Modal */}
      {explainKey && (
        <Modal title={`Explain Forecast: ${explainKey.replace("_", " ").toUpperCase()}`} onClose={() => setExplainKey(null)} wide>
          {explainDeals.length ? (
            <DataTable head={["Deal", "Stage", "Status", "Amount", "Stage P", "Age F", "Act F", "Slip F", "Final p", "Contribution"]}>
              {explainDeals.map((d) => (
                <Tr key={d.id} onClick={() => openLead?.(d.id)}>
                  <Td><b>{d.name}</b></Td>
                  <Td>{d.stage}</Td>
                  <Td>{d.status}</Td>
                  <Td>{inr(d.amount)}</Td>
                  <Td>{d.stage_probability}</Td>
                  <Td>{d.age_factor}</Td>
                  <Td>{d.activity_factor}</Td>
                  <Td>{d.slip_factor}</Td>
                  <Td><b>{Math.round(d.p * 100)}%</b></Td>
                  <Td><b>{inr(explainKey === "expected" ? (d.status === "won" ? d.amount : d.expected_amount) : d.amount)}</b></Td>
                </Tr>
              ))}
            </DataTable>
          ) : (
            <Empty t="No deals contributed to this metric." />
          )}
        </Modal>
      )}

      {/* Snooze Modal */}
      {snoozeDeal && (
        <Modal title={`Snooze Alert — ${snoozeDeal.name}`} onClose={() => !snoozeBusy && setSnoozeDeal(null)}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <Field l="Snooze Until *">
              <input type="date" className="form-control" min={day(1)} value={snoozeUntil} onChange={(e) => setSnoozeUntil(e.target.value)} />
            </Field>
            <Field l="Reason *">
              <input className="form-control" placeholder="e.g. Client travelling until Friday" value={snoozeReason} onChange={(e) => setSnoozeReason(e.target.value)} />
            </Field>
            <div className="d-flex justify-content-end gap-2">
              <Btn onClick={() => setSnoozeDeal(null)}>Cancel</Btn>
              <Pri disabled={snoozeBusy} onClick={submitSnooze}>{snoozeBusy ? "Saving…" : "Confirm Snooze"}</Pri>
            </div>
          </div>
        </Modal>
      )}

      {/* Admin Stage SLA & Calibration Modal */}
      {cfgOpen && (
        <Modal title="Stage SLA, Probabilities & Calibration (Admin)" onClose={() => !cfgBusy && setCfgOpen(false)} wide>
          {!cfgDraft && cfgQ.isPending ? (
            <div className="p-4 text-center text-muted">Loading settings…</div>
          ) : cfgDraft ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <Field l={`Monthly Target for ${month} (INR)`}>
                <input
                  type="number"
                  className="form-control"
                  style={{ maxWidth: 240 }}
                  value={cfgDraft.monthlyTargets?.[month] || ""}
                  onChange={(e) =>
                    setCfgDraft((prev) => ({
                      ...prev,
                      monthlyTargets: { ...prev.monthlyTargets, [month]: Number(e.target.value) || 0 },
                    }))
                  }
                />
              </Field>
              <DataTable head={["Stage", "Probability (0–1)", "SLA (days)", "Suggested Next Action"]}>
                {Object.entries(cfgDraft.stages || {}).map(([st, c]) => (
                  <Tr key={st}>
                    <Td><b>{st}</b></Td>
                    <Td>
                      <input
                        type="number"
                        step="0.05"
                        min="0"
                        max="1"
                        className="form-control form-control-sm"
                        style={{ width: 90 }}
                        value={c.default_probability}
                        onChange={(e) =>
                          setCfgDraft((prev) => ({
                            ...prev,
                            stages: { ...prev.stages, [st]: { ...c, default_probability: Number(e.target.value) } },
                          }))
                        }
                      />
                    </Td>
                    <Td>
                      <input
                        type="number"
                        min="1"
                        className="form-control form-control-sm"
                        style={{ width: 90 }}
                        value={c.sla_days}
                        onChange={(e) =>
                          setCfgDraft((prev) => ({
                            ...prev,
                            stages: { ...prev.stages, [st]: { ...c, sla_days: Number(e.target.value) } },
                          }))
                        }
                      />
                    </Td>
                    <Td>
                      <input
                        className="form-control form-control-sm"
                        value={c.next_action || ""}
                        onChange={(e) =>
                          setCfgDraft((prev) => ({
                            ...prev,
                            stages: { ...prev.stages, [st]: { ...c, next_action: e.target.value } },
                          }))
                        }
                      />
                    </Td>
                  </Tr>
                ))}
              </DataTable>

              {cfgDraft.calibration?.length > 0 && (
                <div className="border rounded p-3 bg-light">
                  <h6 className="fw-semibold mb-2">Calibration Suggestions (n ≥ 30 closed deals)</h6>
                  {cfgDraft.calibration.map((s) => (
                    <div key={s.stage} className="d-flex justify-content-between align-items-center py-1 border-bottom small">
                      <span>
                        <b>{s.stage}</b> ({s.sampleSize} deals, {s.wins} won): Prob {s.currentProbability} → <b>{s.suggestedProbability}</b> · SLA {s.currentSlaDays}d → <b>{s.suggestedSlaDays}d</b>
                      </span>
                      <Btn
                        i="check"
                        onClick={() =>
                          setCfgDraft((prev) => ({
                            ...prev,
                            stages: {
                              ...prev.stages,
                              [s.stage]: {
                                ...prev.stages[s.stage],
                                default_probability: s.suggestedProbability,
                                sla_days: s.suggestedSlaDays,
                              },
                            },
                          }))
                        }
                      >
                        Apply
                      </Btn>
                    </div>
                  ))}
                </div>
              )}

              <div className="d-flex justify-content-end gap-2">
                <Btn onClick={() => setCfgOpen(false)}>Cancel</Btn>
                <Pri disabled={cfgBusy} onClick={saveConfig}>{cfgBusy ? "Saving…" : "Save Settings"}</Pri>
              </div>
            </div>
          ) : null}
        </Modal>
      )}
    </div>
  );
}
