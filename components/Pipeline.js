"use client";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { crmCache } from "../lib/waCache";
import {
  STAGES,
  OWNERS,
  inr,
  day,
  last10,
  followDay,
  fmtFollow,
} from "../lib/store";
import { startCrmDrag, clearCrmDrag } from "../lib/drag";
import { StageModal, EstimateModal } from "./Modals";
import {
  PageHead,
  Avatar,
  Badge,
  STG,
  Lnk,
  RowContextMenu,
  fmtPhone,
} from "./ui";
import PaymentDetailModal from "./PaymentDetailModal";
import PipelineAnalytics from "./PipelineAnalytics";

export default function Pipeline({ crm, openLead, go, filter }) {
  const [viewMode, setViewMode] = useState("board"),
    [drag, setDrag] = useState(null),
    [mv, setMv] = useState(null),
    [est, setEst] = useState(null),
    [o, setO] = useState(""),
    [payDetail, setPayDetail] = useState(null),
    [ctxMenu, setCtxMenu] = useState(null),
    [hlFilter, setHlFilter] = useState(() =>
      filter?.filterKey ? filter : null,
    ),
    t = day();
  useEffect(() => {
    if (filter?.filterKey) setHlFilter(filter);
  }, [filter]);
  const { data: reqData } = useQuery(
    {
      queryKey: ["paymentRequests", "all"],
      queryFn: () => crm.api("/payments/requests"),
    },
    crmCache,
  );
  const { data: quotData } = useQuery(
    { queryKey: ["quotations"], queryFn: () => crm.api("/quotations") },
    crmCache,
  );

  const reqsByLead = useMemo(() => {
    const m = new Map();
    for (const r of reqData?.requests || []) {
      if (!r.leadId) continue;
      const arr = m.get(r.leadId) || [];
      arr.push(r);
      m.set(r.leadId, arr);
    }
    for (const arr of m.values())
      arr.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return m;
  }, [reqData]);

  const quotsByLead = useMemo(() => {
    const m = new Map();
    for (const q of quotData?.quotations || []) {
      if (!q.leadId) continue;
      const arr = m.get(q.leadId) || [];
      arr.push(q);
      m.set(q.leadId, arr);
    }
    for (const arr of m.values())
      arr.sort(
        (a, b) =>
          (b.sentAt || b.updatedAt || b.createdAt || 0) -
          (a.sentAt || a.updatedAt || a.createdAt || 0),
      );
    return m;
  }, [quotData]);

  const payByLead = useMemo(() => {
    const m = new Map();
    for (const p of crm.payments || []) {
      const cur = m.get(p.leadId) || { total: 0, list: [] };
      cur.total += +p.amount || 0;
      cur.list.push(p);
      m.set(p.leadId, cur);
    }
    for (const cur of m.values()) {
      cur.list.sort(
        (a, b) => new Date(b.at || 0).getTime() - new Date(a.at || 0).getTime(),
      );
      cur.latest = cur.list[0] || null;
    }
    return m;
  }, [crm.payments]);

  const metaByLead = useMemo(() => {
    const m = new Map();
    for (const l of crm.leads || []) {
      const pi = payByLead.get(l.id);
      const reqs = reqsByLead.get(l.id) || [];
      const quots = quotsByLead.get(l.id) || [];
      const req = reqs[0] || null;
      const paid = pi?.total || 0;
      const lp0 = pi?.latest || null;
      const latestQuot =
        quots.find((x) => x.status === "Sent" && x.amount > 0) ||
        quots.find((x) => x.amount > 0) ||
        null;
      const latestValue = latestQuot
        ? Number(latestQuot.amount)
        : Number(l.value) || 0;
      const due = Math.max(0, latestValue - paid);
      const reqTs = req?.createdAt || 0;
      const payTs = lp0?.at ? new Date(lp0.at).getTime() : 0;
      const latestIsPay = payTs > reqTs && lp0;
      const status = latestIsPay
        ? "Approved"
        : req?.status || (paid > 0 ? "Approved" : "");
      const utr =
        (latestIsPay
          ? lp0?.note?.match(/UTR:\s*([A-Za-z0-9_-]+)/i)?.[1] || ""
          : req?.utr) ||
        req?.utr ||
        lp0?.note?.match(/UTR:\s*([A-Za-z0-9_-]+)/i)?.[1] ||
        "";
      const latestAmt = latestIsPay
        ? +lp0.amount || 0
        : req
          ? Number(req.amount) || 0
          : paid;
      m.set(l.id, {
        paid,
        latestValue,
        due,
        lp0,
        req,
        status,
        utr,
        latestAmt,
        latestQuot,
      });
    }
    return m;
  }, [crm.leads, payByLead, reqsByLead, quotsByLead]);

  const ls = crm.leads.filter((l) => !o || l.owner === o);
  const hlAccent = hlFilter?.accentColor || "#e41f07";
  const hlLeadSet = useMemo(
    () => (Array.isArray(hlFilter?.leadIds) ? new Set(hlFilter.leadIds) : null),
    [hlFilter],
  );
  const isLeadHighlighted = useMemo(() => {
    if (!hlFilter) return () => false;
    return (l) => {
      if (hlLeadSet) return hlLeadSet.has(l.id);
      const lf = hlFilter.leadFilter;
      if (!lf) return false;
      if (lf.hasPaid && !(payByLead.get(l.id)?.total > 0)) return false;
      if (lf.stage && l.stage !== lf.stage) return false;
      if (lf.owner && l.owner !== lf.owner) return false;
      if (lf.source && l.source !== lf.source) return false;
      if (lf.openOnly && (l.stage === "Won" || l.stage === "Lost"))
        return false;
      if (lf.createdToday && String(l.createdAt || "").slice(0, 10) !== t)
        return false;
      if (lf.followToday && followDay(l.follow) !== t) return false;
      if (
        lf.followOverdue &&
        (!l.follow ||
          followDay(l.follow) >= t ||
          l.stage === "Won" ||
          l.stage === "Lost")
      )
        return false;
      return true;
    };
  }, [hlFilter, hlLeadSet, payByLead, t]);
  const matchedCount = useMemo(
    () => (hlFilter ? ls.filter(isLeadHighlighted).length : 0),
    [hlFilter, ls, isLeadHighlighted],
  );
  return (
    <>
      <PageHead title="Pipeline">
        <div className="btn-group btn-group-sm" role="group" aria-label="Pipeline view">
          <button
            type="button"
            className={`btn btn-sm ${viewMode === "board" ? "btn-primary" : "btn-outline-light text-dark border"}`}
            onClick={() => setViewMode("board")}
          >
            Board
          </button>
          <button
            type="button"
            className={`btn btn-sm ${viewMode === "forecast" ? "btn-primary" : "btn-outline-light text-dark border"}`}
            onClick={() => setViewMode("forecast")}
          >
            Forecast &amp; Stuck Deals
          </button>
        </div>
        {viewMode === "board" && (
          <select
            className="form-select w-auto"
            aria-label="Owner"
            value={o}
            onChange={(e) => setO(e.target.value)}
          >
            <option value="">All owners</option>
            {OWNERS.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        )}
      </PageHead>
      {viewMode === "forecast" ? (
        <PipelineAnalytics crm={crm} openLead={openLead} />
      ) : (
        <>
      {hlFilter && (
        <div
          className="d-flex align-items-center justify-content-between flex-wrap gap-2 rounded-2 px-3 py-2 mb-3"
          style={{
            background: `${hlAccent}12`,
            border: `1px solid ${hlAccent}44`,
          }}
        >
          <div className="d-flex align-items-center gap-2">
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: "50%",
                background: hlAccent,
                display: "inline-block",
              }}
            />
            <span className="fw-semibold" style={{ color: hlAccent }}>
              {hlFilter.label || hlFilter.filterLabel}
            </span>
            {hlFilter.amountLabel && (
              <span className="badge bg-white text-dark border fw-semibold">
                {hlFilter.amountLabel}
              </span>
            )}
            <span className="text-muted fs-13">
              · {matchedCount} matching lead{matchedCount === 1 ? "" : "s"}{" "}
              highlighted
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-outline-light bg-white shadow-sm"
            onClick={() => setHlFilter(null)}
          >
            <i className="ti ti-x me-1" />
            Clear Highlight
          </button>
        </div>
      )}
      <div className="d-flex overflow-x-auto align-items-start gap-3 pb-3">
        {STAGES.map((s) => {
          const c = ls.filter((l) => l.stage === s);
          const colMatched = hlFilter ? c.filter(isLeadHighlighted) : [];
          const colHasMatch =
            colMatched.length > 0 || hlFilter?.leadFilter?.stage === s;
          const sortedC = hlFilter
            ? [...c].sort(
                (a, b) =>
                  (isLeadHighlighted(b) ? 1 : 0) -
                  (isLeadHighlighted(a) ? 1 : 0),
              )
            : c;
          const stageVal = c.reduce(
            (a, l) =>
              a + (metaByLead.get(l.id)?.latestValue ?? (+l.value || 0)),
            0,
          );
          const stagePaid = c.reduce(
            (a, l) => a + (metaByLead.get(l.id)?.paid || 0),
            0,
          );
          const stageDue = c.reduce(
            (a, l) => a + (metaByLead.get(l.id)?.due || 0),
            0,
          );
          return (
            <div
              key={s}
              className="kanban-list-items p-2 rounded border"
              style={
                hlFilter
                  ? colHasMatch
                    ? {
                        border: `2px solid ${hlAccent}`,
                        background: `${hlAccent}08`,
                        transition: "all .2s ease",
                      }
                    : {
                        opacity: 0.55,
                        filter: "blur(1px)",
                        transition: "all .2s ease",
                      }
                  : undefined
              }
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                const l = crm.leads.find((x) => x.id === drag);
                if (l && l.stage !== s) setMv({ l, to: s });
                setDrag(null);
              }}
            >
              <div
                className="card mb-0 border-0 shadow crm-click"
                onClick={() => go?.("leads", { stage: s })}
              >
                <div className="card-body p-2">
                  <h6 className="d-flex align-items-center mb-1">
                    <i
                      className="ti ti-circle-filled fs-10 me-1"
                      style={{ color: STG[s][1] }}
                    />
                    {s}
                    {hlFilter && colMatched.length > 0 && (
                      <span
                        className="badge ms-auto"
                        style={{
                          background: hlAccent,
                          color: "#fff",
                          fontSize: 10.5,
                        }}
                      >
                        {colMatched.length} match
                      </span>
                    )}
                  </h6>
                  <div className="fw-medium">
                    {c.length} Leads · {inr(stageVal)}
                  </div>
                  {(stagePaid > 0 || stageDue > 0) && stageVal > 0 && (
                    <div
                      className="d-flex align-items-center gap-2 mt-1"
                      style={{ fontSize: 11 }}
                    >
                      {stagePaid > 0 && (
                        <span className="text-success fw-semibold">
                          Paid: {inr(stagePaid)}
                        </span>
                      )}
                      {stageDue > 0 && (
                        <span className="text-danger fw-semibold">
                          Due: {inr(stageDue)}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
              <div className="kanban-drag-wrap">
                {sortedC.map((l) => {
                  const pm = metaByLead.get(l.id) || {
                    paid: 0,
                    latestValue: +l.value || 0,
                    due: +l.value || 0,
                    lp0: null,
                    req: null,
                    status: "",
                    utr: "",
                    latestAmt: 0,
                  };
                  const hasPay = pm.paid > 0 || pm.status || pm.utr;
                  const isMatch = hlFilter ? isLeadHighlighted(l) : false;
                  return (
                    <div
                      key={l.id}
                      className="card kanban-card border mb-0 mt-3 shadow crm-click"
                      style={
                        hlFilter
                          ? isMatch
                            ? {
                                border: `2px solid ${hlAccent}`,
                                boxShadow: `0 0 0 3px ${hlAccent}22, 0 8px 20px rgba(15,23,42,0.08)`,
                                transition: "all .2s ease",
                              }
                            : {
                                filter: "blur(1.5px)",
                                opacity: 0.42,
                                transition: "all .2s ease",
                              }
                          : undefined
                      }
                      draggable
                      onDragStart={(e) => {
                        setDrag(l.id);
                        startCrmDrag(e, {
                          leadId: l.id,
                          name: l.name,
                          phone: l.phone,
                          email: l.email,
                          stage: l.stage,
                          source: l.source,
                        });
                      }}
                      onDragEnd={clearCrmDrag}
                      onClick={() => openLead(l.id)}
                      onContextMenu={(ev) => {
                        ev.preventDefault();
                        setCtxMenu({
                          x: ev.clientX,
                          y: ev.clientY,
                          items: [
                            {
                              icon: "user",
                              label: "Open Lead Detail",
                              onClick: () => openLead(l.id),
                            },
                            {
                              icon: "file-text",
                              label: "Send Quotation",
                              onClick: () =>
                                go?.("quotations", { quotLeadId: l.id }),
                            },
                            {
                              icon: "file-report",
                              label: "Send Estimate",
                              onClick: () => setEst(l),
                            },
                            ...(pm.lp0 || pm.req
                              ? [
                                  {
                                    icon: "receipt",
                                    label: "View Payment Details",
                                    onClick: () =>
                                      setPayDetail({
                                        lead: l,
                                        req: pm.req,
                                        lp0: pm.lp0,
                                        status: pm.status,
                                        utr: pm.utr,
                                        amount: pm.latestAmt,
                                      }),
                                  },
                                ]
                              : []),
                          ],
                        });
                      }}
                    >
                      <div className="card-body">
                        <div
                          className="card-topbar mb-3 pt-1"
                          style={{ background: STG[s][1] }}
                        />
                        <div className="d-flex align-items-center mb-2">
                          <Avatar n={l.name} />
                          <h6 className="fw-medium fs-14 mb-0 text-truncate">
                            <Lnk onClick={() => openLead(l.id)}>{l.name}</Lnk>
                          </h6>
                        </div>
                        <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
                          <span className="text-default fw-semibold d-flex align-items-center">
                            <i className="ti ti-report-money text-dark me-1" />
                            {inr(pm.latestValue)}
                          </span>
                          {pm.status && <Badge s={pm.status} />}
                        </div>
                        {(pm.latestValue > 0 || hasPay) && (
                          <div
                            className="rounded px-2 py-1 mb-2"
                            style={{
                              background: "#f8fafc",
                              border: "1px solid #e2e8f0",
                              fontSize: 11.5,
                            }}
                          >
                            <div className="d-flex align-items-center justify-content-between gap-2">
                              <span className="text-success fw-semibold">
                                Paid: {inr(pm.paid)}
                              </span>
                              {pm.latestValue > 0 && (
                                <span
                                  className={`fw-semibold ${pm.due > 0 ? "text-danger" : "text-success"}`}
                                >
                                  {pm.due > 0
                                    ? `Due: ${inr(pm.due)}`
                                    : "Settled"}
                                </span>
                              )}
                            </div>
                            {(pm.utr || pm.latestAmt > 0) && (
                              <div className="d-flex align-items-center justify-content-between gap-2 mt-1">
                                <span className="text-muted">
                                  Recent: <b>{inr(pm.latestAmt)}</b>
                                </span>
                                {pm.utr && (
                                  <button
                                    type="button"
                                    className="btn btn-link btn-sm p-0 fw-semibold text-primary text-decoration-underline"
                                    style={{ fontSize: 11 }}
                                    onClick={(ev) => {
                                      ev.stopPropagation();
                                      setPayDetail({
                                        lead: l,
                                        req: pm.req,
                                        lp0: pm.lp0,
                                        status: pm.status,
                                        utr: pm.utr,
                                        amount: pm.latestAmt,
                                      });
                                    }}
                                  >
                                    UTR: {pm.utr}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                        <p className="text-default d-flex align-items-center justify-content-between mb-2">
                          <span>
                            <i className="ti ti-phone text-dark me-1" />
                            {fmtPhone(l.phone)}
                          </span>
                          <a
                            href={`tel:+91${last10(l.phone)}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              crm.startCall?.(l);
                            }}
                            className="btn btn-sm btn-outline-light shadow px-2 py-1"
                            aria-label={`Call ${l.name}`}
                            title="Call"
                          >
                            <i className="ti ti-phone-call text-success" />
                          </a>
                        </p>
                        <p className="text-default d-flex align-items-center mb-2">
                          <i className="ti ti-users text-dark me-1" />
                          {l.owner}
                        </p>
                        {l.follow && (
                          <p
                            className={
                              "d-flex align-items-center mb-2 " +
                              (followDay(l.follow) < t &&
                              s !== "Won" &&
                              s !== "Lost"
                                ? "text-danger"
                                : "text-default")
                            }
                          >
                            <i className="ti ti-calendar-due me-1" />
                            {fmtFollow(l.follow)}
                          </p>
                        )}
                        <div
                          className="border-top pt-3 d-flex align-items-center gap-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <select
                            className="form-select form-select-sm"
                            style={{ flex: 1, minWidth: 0 }}
                            aria-label="Change stage"
                            value={l.stage}
                            onChange={(e) => setMv({ l, to: e.target.value })}
                          >
                            {STAGES.map((x) => (
                              <option key={x}>{x}</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-primary shadow flex-shrink-0"
                            onClick={() =>
                              go?.("quotations", { quotLeadId: l.id })
                            }
                            title="Send Quotation"
                            aria-label="Send Quotation"
                          >
                            <i className="ti ti-file-text" />
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-light shadow flex-shrink-0"
                            onClick={() => setEst(l)}
                            title="Send Estimate"
                            aria-label="Send Estimate"
                          >
                            <i className="ti ti-file-report" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
                {!c.length && (
                  <div className="text-center text-muted p-3">Empty</div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {mv && (
        <StageModal
          lead={mv.l}
          to={mv.to}
          onClose={() => setMv(null)}
          onSave={(n, f) => {
            crm.moveStage(mv.l.id, mv.to, n, f);
            setMv(null);
          }}
        />
      )}
      {est && (
        <EstimateModal lead={est} crm={crm} onClose={() => setEst(null)} />
      )}
      <PaymentDetailModal
        detail={payDetail}
        onClose={() => setPayDetail(null)}
        onOpenLead={openLead}
      />
      <RowContextMenu menu={ctxMenu} onClose={() => setCtxMenu(null)} />
        </>
      )}
    </>
  );
}
