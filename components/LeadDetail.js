"use client";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { crmCache } from "../lib/waCache";
import { downloadQuotationPdf } from "../lib/quotation-pdf";
import {
  STAGES,
  isOpen,
  inr,
  last10,
  LINES,
  USE_API,
  toDialogue,
  fmtFollow,
} from "../lib/store";
import { useDebounce, usePagination } from "../lib/hooks";
import { startCrmDrag, clearCrmDrag } from "../lib/drag";
import {
  Badge,
  DataTable,
  Tr,
  Td,
  Empty,
  Avatar,
  PageHead,
  Btn,
  Modal,
  Field,
  PaginationBar,
  Search,
  PriorityDropdown,
  DynamicSelect,
  fmtPhone,
} from "./ui";
import { StageModal, ActModal, EstimateModal, MeetModal } from "./Modals";
import { LeadForm, DeleteLeadModal } from "./Leads";
import DocPreview from "./DocPreview";
import PaymentVerifications from "./PaymentVerifications";
import PaymentDetailModal from "./PaymentDetailModal";
import { WaCallModal, useCallingStatus } from "./WaCalling";
const IC = {
  chat: ["message-circle-2", "info"],
  call: ["phone-check", "success"],
  note: ["note", "warning"],
  stage: ["route", "primary"],
  payment: ["cash", "success"],
  email: ["mail", "info"],
};
export default function LeadDetail({ crm, id, back, go }) {
  const l = crm.leads.find((x) => x.id === id),
    [mv, setMv] = useState(null),
    [am, setAm] = useState(null),
    [msg, setMsg] = useState(""),
    [est, setEst] = useState(false),
    [meetOpen, setMeetOpen] = useState(false),
    [ed, setEd] = useState(false),
    [delOpen, setDelOpen] = useState(false),
    [prv, setPrv] = useState(null),
    [calls, setCalls] = useState([]),
    [calRem, setCalRem] = useState(null),
    [view, setView] = useState(null),
    [waCallOpen, setWaCallOpen] = useState(false),
    [payDetail, setPayDetail] = useState(null),
    [payTab, setPayTab] = useState("all"),
    [payQ, setPayQ] = useState(""),
    [payStatus, setPayStatus] = useState(""),
    [paySort, setPaySort] = useState("newest");
  const dPayQ = useDebounce(payQ, 180);
  const { status: callingSt } = useCallingStatus(USE_API);
  const loadCalls = () => {
    if (!USE_API || !id) return;
    crm
      .api("/calls?leadId=" + encodeURIComponent(id))
      .then((r) => setCalls(r.calls || []))
      .catch(() => {});
    crm
      .api("/leads/" + encodeURIComponent(id))
      .then((r) => setCalRem(r?.calendarReminder || null))
      .catch(() => {});
  };
  useEffect(() => {
    loadCalls();
    const t = setTimeout(loadCalls, 1500);
    return () => clearTimeout(t);
  }, [id, l?.follow]);
  if (!l)
    return (
      <div className="card">
        <Empty t="Lead not found.">
          <button className="btn btn-primary" onClick={back}>
            Back
          </button>
        </Empty>
      </div>
    );
  const tl = crm.acts
      .filter((a) => a.leadId === id)
      .sort((a, b) => (a.at < b.at ? 1 : -1)),
    docs = (crm.inv || [])
      .filter((d) => d.leadId === id)
      .sort((a, b) => (a.at < b.at ? 1 : -1)),
    pays = (crm.payments || [])
      .filter((p) => p.leadId === id)
      .sort((a, b) => (a.at < b.at ? 1 : -1)),
    byAct = new Map(calls.map((c) => [c.actId, c]));
  const tlPg = usePagination(tl, 10),
    callsPg = usePagination(calls, 6);
  const [tlManualSize, setTlManualSize] = useState(false);
  const { data: qData, refetch: refetchQuots } = useQuery(
    {
      queryKey: ["leadQuotations", id],
      queryFn: () => crm.api("/quotations?leadId=" + encodeURIComponent(id)),
    },
    crmCache,
  );
  const leadQuots = Array.isArray(qData?.quotations) ? qData.quotations : [];
  const { data: reqData } = useQuery(
    {
      queryKey: ["paymentRequests", id],
      queryFn: () =>
        crm.api("/payments/requests?leadId=" + encodeURIComponent(id)),
    },
    crmCache,
  );
  const leadReqs = Array.isArray(reqData?.requests) ? reqData.requests : [];
  const sortItems = (arr, getTs, getAmt) => {
    const list = [...arr];
    if (paySort === "oldest")
      return list.sort((a, b) => (getTs(a) || 0) - (getTs(b) || 0));
    if (paySort === "amount_desc")
      return list.sort((a, b) => (getAmt(b) || 0) - (getAmt(a) || 0));
    if (paySort === "amount_asc")
      return list.sort((a, b) => (getAmt(a) || 0) - (getAmt(b) || 0));
    return list.sort((a, b) => (getTs(b) || 0) - (getTs(a) || 0));
  };
  const filteredDocs = useMemo(() => {
    const q = dPayQ.trim().toLowerCase(),
      st = payStatus.trim().toLowerCase();
    return sortItems(
      docs.filter((d) => {
        if (st && String(d.status || "").toLowerCase() !== st) return false;
        if (!q) return true;
        return `${d.id} ${d.type} ${d.amount} ${d.status} ${new Date(d.at).toLocaleString("en-IN")}`
          .toLowerCase()
          .includes(q);
      }),
      (d) => new Date(d.at || 0).getTime(),
      (d) => +d.amount || 0,
    );
  }, [docs, dPayQ, payStatus, paySort]);
  const filteredQuots = useMemo(() => {
    const q = dPayQ.trim().toLowerCase(),
      st = payStatus.trim().toLowerCase();
    return sortItems(
      leadQuots.filter((qt) => {
        if (st && String(qt.status || "").toLowerCase() !== st) return false;
        if (!q) return true;
        return `${qt.title || ""} ${qt.amount || ""} ${qt.status || ""} ${(qt.sentVia || []).join(" ")}`
          .toLowerCase()
          .includes(q);
      }),
      (qt) => qt.sentAt || qt.updatedAt || qt.createdAt || 0,
      (qt) => +qt.amount || 0,
    );
  }, [leadQuots, dPayQ, payStatus, paySort]);
  const filteredPays = useMemo(() => {
    const q = dPayQ.trim().toLowerCase(),
      st = payStatus.trim().toLowerCase();
    return sortItems(
      pays.filter((p) => {
        if (st && st !== "approved") return false;
        if (!q) return true;
        return `${p.amount || ""} ${p.method || ""} ${p.note || ""} ${p.documentId || ""}`
          .toLowerCase()
          .includes(q);
      }),
      (p) => new Date(p.at || 0).getTime(),
      (p) => +p.amount || 0,
    );
  }, [pays, dPayQ, payStatus, paySort]);
  const leadPayList = [
    ...leadReqs.map((r) => ({
      key: "req-" + r.id,
      at: r.createdAt || 0,
      amount: Number(r.amount) || 0,
      status: r.status || "Pending",
      utr: r.utr || "",
      req: r,
      lp0: null,
    })),
    ...pays
      .filter((p) => {
        const u = p.note?.match(/UTR:\s*([A-Za-z0-9_-]+)/i)?.[1] || "";
        return !u || !leadReqs.some((r) => r.utr === u);
      })
      .map((p) => ({
        key: "pay-" + p.id,
        at: new Date(p.at || 0).getTime(),
        amount: Number(p.amount) || 0,
        status: "Approved",
        utr: p.note?.match(/UTR:\s*([A-Za-z0-9_-]+)/i)?.[1] || "",
        req: null,
        lp0: p,
      })),
  ].sort((a, b) => (b.at || 0) - (a.at || 0));
  useEffect(() => {
    if (!tlManualSize)
      tlPg.setPageSize(Math.min(20, 10 + Math.max(0, leadPayList.length - 1)));
  }, [leadPayList.length, tlManualSize]);
  return (
    <>
      <PageHead title="Lead detail">
        <Btn i="chevron-left" onClick={back}>
          Back
        </Btn>
      </PageHead>
      <div className="crm-two">
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 16,
            height: "100%",
          }}
        >
          <div className="card crm-dt-card mb-0 border shadow-sm">
            <div className="crm-dt-card-body">
              <div
                className="crm-dt-card-head"
                draggable
                onDragStart={(e) =>
                  startCrmDrag(e, {
                    type: "lead",
                    leadId: l.id,
                    name: l.name,
                    phone: l.phone,
                    email: l.email,
                    stage: l.stage,
                    source: l.source,
                  })
                }
                onDragEnd={clearCrmDrag}
                title="Drag to any sidebar page"
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    minWidth: 0,
                    flex: 1,
                  }}
                >
                  <Avatar n={l.name} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <h5 className="mb-1 text-truncate">{l.name}</h5>
                    <div className="d-flex align-items-center gap-2 flex-wrap">
                      <Badge s={l.stage} />
                      <span className="fw-bold fs-13">{inr(l.value)}</span>
                    </div>
                  </div>
                </div>
                <div className="d-flex align-items-center gap-1 flex-shrink-0">
                  <a
                    href={`tel:+91${last10(l.phone)}`}
                    onClick={() => crm.startCall?.(l)}
                    className="btn btn-sm btn-outline-light shadow"
                    aria-label={`Call ${l.name}`}
                    title="Call"
                  >
                    <i className="ti ti-phone-call text-success" />
                  </a>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-light shadow"
                    onClick={() => setEd(true)}
                    title="Edit Lead"
                    aria-label="Edit Lead"
                  >
                    <i className="ti ti-edit" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-danger"
                    style={{
                      border: "1px solid #fecaca",
                      background: "#fef2f2",
                      color: "#dc2626",
                    }}
                    onClick={() => setDelOpen(true)}
                    title="Delete Lead"
                    aria-label="Delete Lead"
                  >
                    <i className="ti ti-trash" />
                  </button>
                </div>
              </div>
              <div
                className="crm-dt-card-rows"
                style={{ padding: "12px 14px", gap: 8 }}
              >
                <div className="crm-dt-card-row">
                  <span className="text-muted">
                    <i className="ti ti-phone me-1" />
                    Phone
                  </span>
                  <span className="fw-medium">{fmtPhone(l.phone)}</span>
                </div>
                <div className="crm-dt-card-row">
                  <span className="text-muted">
                    <i className="ti ti-mail me-1" />
                    Email
                  </span>
                  <span>
                    {l.email || (
                      <a
                        href="#"
                        onClick={(e) => {
                          e.preventDefault();
                          setEd(true);
                        }}
                      >
                        + Add email
                      </a>
                    )}
                  </span>
                </div>
                <div className="crm-dt-card-row">
                  <span className="text-muted">
                    <i className="ti ti-message-circle-2 me-1" />
                    Line
                  </span>
                  <span>{LINES[l.line] || "-"}</span>
                </div>
                <div className="crm-dt-card-row">
                  <span className="text-muted">
                    <i className="ti ti-users me-1" />
                    Owner
                  </span>
                  <span className="fw-medium">{l.owner}</span>
                </div>
                <div className="crm-dt-card-row">
                  <span className="text-muted">
                    <i className="ti ti-calendar-due me-1" />
                    Follow-up
                  </span>
                  <span className="d-inline-flex align-items-center justify-content-end gap-2 flex-wrap">
                    <b>{isOpen(l) ? fmtFollow(l.follow) || "Not set" : "-"}</b>
                    {calRem?.htmlLink ? (
                      <a
                        href={calRem.htmlLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="badge badge-soft-success text-decoration-none d-inline-flex align-items-center gap-1"
                        title="Open in Google Calendar"
                      >
                        <i className="ti ti-calendar-event" />
                        Calendar{" "}
                        <i
                          className="ti ti-external-link"
                          style={{ fontSize: 11 }}
                        />
                      </a>
                    ) : calRem?.eventId ? (
                      <span className="badge badge-soft-success d-inline-flex align-items-center gap-1">
                        <i className="ti ti-calendar-event" />
                        Synced
                      </span>
                    ) : null}
                  </span>
                </div>
                {isOpen(l) && (
                  <div className="crm-dt-card-row">
                    <span className="text-muted">
                      <i className="ti ti-flame me-1" />
                      Priority
                    </span>
                    <PriorityDropdown
                      small
                      value={l.followPriority || ""}
                      onChange={(v) => crm.updateLead(l.id, { followPriority: v })}
                    />
                  </div>
                )}
                {l.createdAt && (
                  <div className="crm-dt-card-row">
                    <span className="text-muted">
                      <i className="ti ti-clock me-1" />
                      Created
                    </span>
                    <span>
                      {new Date(l.createdAt).toLocaleString("en-IN", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </span>
                  </div>
                )}
                {(l.aiCallOutcome || l.transferredTo) && (
                  <div className="crm-dt-card-row">
                    <span className="text-muted">
                      <i className="ti ti-sparkles me-1" />
                      AI Call
                    </span>
                    <span>
                      <b>{l.aiCallOutcome || l.aiCallStatus}</b>
                      {l.transferredTo ? ` → ${l.transferredTo}` : ""}
                    </span>
                  </div>
                )}
              </div>
              <div style={{ padding: "0 14px 14px" }}>
                <label
                  className="d-flex align-items-center justify-content-between gap-2 px-3 py-2 rounded border mb-3"
                  htmlFor="opt-out"
                  style={{
                    background: l.optedOut ? "#fef2f2" : "#f8fafc",
                    borderColor: l.optedOut ? "#fecaca" : "#e2e8f0",
                    cursor: "pointer",
                  }}
                >
                  <span
                    className={
                      l.optedOut
                        ? "text-danger fw-medium small"
                        : "text-muted fw-medium small"
                    }
                  >
                    <i className="ti ti-phone-off me-1" />
                    Opted out (Do Not Call)
                  </span>
                  <input
                    id="opt-out"
                    type="checkbox"
                    checked={!!l.optedOut}
                    onChange={(e) =>
                      crm.updateLead(l.id, { optedOut: e.target.checked })
                    }
                    style={{
                      width: 17,
                      height: 17,
                      accentColor: "#e41f07",
                      margin: 0,
                      cursor: "pointer",
                    }}
                  />
                </label>
                <label className="form-label small text-muted mb-1">
                  Stage
                </label>
                <DynamicSelect
                  className="mb-3"
                  ariaLabel="Lead Stage"
                  value={l.stage}
                  onChange={setMv}
                  options={STAGES}
                />
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                    gap: 8,
                  }}
                >
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-light shadow w-100"
                    style={{
                      border: "1px solid #16a34a",
                      color: "#15803d",
                      fontWeight: 600,
                    }}
                    onClick={() =>
                      go
                        ? go("waweb", {
                            waPhone: last10(l.phone),
                            waName: l.name,
                          })
                        : window.dispatchEvent(
                            new CustomEvent("crm-open-wa", {
                              detail: { phone: last10(l.phone), name: l.name },
                            }),
                          )
                    }
                  >
                    <i className="ti ti-message-circle-2 me-1" />
                    WhatsApp
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary w-100"
                    onClick={() => setAm("call")}
                  >
                    <i className="ti ti-phone-check me-1" />
                    Call note
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-light shadow w-100"
                    onClick={() => setAm("chat")}
                  >
                    <i className="ti ti-message-circle-2 me-1" />
                    Chat note
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-light shadow w-100"
                    onClick={() => setAm("note")}
                  >
                    <i className="ti ti-note me-1" />
                    Note
                  </button>
                  {callingSt.state === "connected" && (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-light shadow w-100"
                      style={{
                        gridColumn: "1 / -1",
                        border: "1px solid #16a34a",
                        color: "#15803d",
                      }}
                      onClick={() => setWaCallOpen(true)}
                    >
                      <i className="ti ti-phone-calling me-1" />
                      WhatsApp Call
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-light shadow w-100"
                    onClick={() => {
                      setMsg("");
                      setEst(true);
                    }}
                  >
                    <i className="ti ti-file-report me-1" />
                    Estimate
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-primary shadow-sm w-100"
                    onClick={() => go?.("quotations", { quotLeadId: l.id })}
                  >
                    <i className="ti ti-file-text me-1" />
                    Send Quote
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-primary shadow-sm w-100"
                    style={{
                      gridColumn: "1 / -1",
                      border: "1px solid #bfdbfe",
                      background: "#eff6ff",
                      color: "#1d4ed8",
                      fontWeight: 600,
                    }}
                    onClick={() => setMeetOpen(true)}
                  >
                    <i className="ti ti-video me-1" />
                    Schedule Google Meet
                  </button>
                  {l.stage !== "Lost" && (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-danger w-100"
                      style={{
                        gridColumn: "1 / -1",
                        border: "1px solid #fecaca",
                        background: "#fef2f2",
                        color: "#dc2626",
                        fontWeight: 600,
                      }}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Mark "${l.name}" as Not Interested (Lost)?`,
                          )
                        ) {
                          crm.moveStage(
                            l.id,
                            "Lost",
                            "Marked Not Interested",
                            "",
                          );
                          crm.updateLead(l.id, { optedOut: true });
                        }
                      }}
                    >
                      <i className="ti ti-ban me-1" />
                      Not Interested
                    </button>
                  )}
                </div>
                {msg && (
                  <small className="text-success d-block mt-2">{msg}</small>
                )}
              </div>
            </div>
          </div>
          <div
            className="card mb-0 border shadow-sm"
            style={{
              overflow: "hidden",
              flex: "1 1 auto",
              display: "flex",
              flexDirection: "column",
            }}
          >
            <div
              className="card-header d-flex justify-content-between align-items-center py-2 px-3"
              style={{
                background: "#f8fafc",
                borderBottom: "1px solid #e2e8f0",
              }}
            >
              <h6 className="mb-0 fw-bold">Payments</h6>
              <span className="badge badge-soft-success">
                {inr(pays.reduce((s, p) => s + (+p.amount || 0), 0))}
              </span>
            </div>
            <div className="card-body p-0">
              {leadPayList.length ? (
                <table
                  className="table table-sm table-hover align-middle mb-0"
                  style={{
                    width: "100%",
                    tableLayout: "fixed",
                    borderCollapse: "collapse",
                    fontSize: 12.5,
                  }}
                >
                  <thead>
                    <tr style={{ background: "#f1f5f9" }}>
                      <th
                        style={{
                          textAlign: "left",
                          padding: "8px 14px",
                          borderBottom: "1px solid #cbd5e1",
                          fontWeight: 600,
                          color: "#475569",
                        }}
                      >
                        Payment
                      </th>
                      <th
                        style={{
                          textAlign: "right",
                          padding: "8px 14px",
                          borderBottom: "1px solid #cbd5e1",
                          fontWeight: 600,
                          color: "#475569",
                        }}
                      >
                        Date
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {leadPayList.map((item) => {
                      const stCls =
                        item.status === "Approved"
                          ? "success"
                          : item.status === "Rejected"
                            ? "danger"
                            : "warning";
                      return (
                        <tr
                          key={item.key}
                          style={{ cursor: "pointer" }}
                          onClick={() =>
                            setPayDetail({
                              lead: l,
                              req: item.req,
                              lp0: item.lp0,
                              status: item.status,
                              utr: item.utr,
                              amount: item.amount,
                            })
                          }
                        >
                          <td
                            style={{
                              textAlign: "left",
                              padding: "10px 14px",
                              borderBottom: "1px solid #e2e8f0",
                              verticalAlign: "middle",
                            }}
                          >
                            <div
                              className="fw-bold text-primary text-decoration-underline"
                              style={{ fontSize: 13.5 }}
                            >
                              {inr(item.amount)}
                            </div>
                            <span className={`badge badge-soft-${stCls} mt-1`}>
                              {item.status}
                            </span>
                          </td>
                          <td
                            style={{
                              textAlign: "right",
                              padding: "10px 14px",
                              borderBottom: "1px solid #e2e8f0",
                              verticalAlign: "middle",
                              color: "#475569",
                            }}
                          >
                            <div className="fw-medium text-dark">
                              {item.at
                                ? new Date(item.at).toLocaleDateString("en-IN")
                                : "-"}
                            </div>
                            <small className="text-muted">
                              {item.at
                                ? new Date(item.at).toLocaleTimeString(
                                    "en-IN",
                                    { hour: "2-digit", minute: "2-digit" },
                                  )
                                : ""}
                            </small>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <div className="p-3 text-center text-muted small">
                  No payments yet.
                </div>
              )}
            </div>
          </div>
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 20,
            height: "100%",
          }}
        >
          <div
            className="card mb-0 border shadow-sm"
            style={{
              height: "100%",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >
            <div className="card-header d-flex justify-content-between align-items-center">
              <h5 className="mb-0">Timeline</h5>
              <span className="badge badge-soft-primary">{tl.length}</span>
            </div>
            <div
              className="card-body p-0"
              style={{
                flex: 1,
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
              }}
            >
              {tl.length ? (
                <>
                  <ul className="tl px-3 py-2">
                    {tlPg.pagedItems.map((a) => {
                      const c = byAct.get(a.id),
                        ic = IC[a.type] || IC.note;
                      return (
                        <li key={a.id}>
                          <span
                            className={`avatar avatar-sm rounded-circle bg-soft-${ic[1]} flex-shrink-0`}
                          >
                            <span className={"avatar-title text-" + ic[1]}>
                              <i className={"ti ti-" + ic[0]} />
                            </span>
                          </span>
                          <div>
                            {a.text}
                            {(a.rec || c?.rec) && (
                              <>
                                {" "}
                                ·{" "}
                                <a
                                  href={a.rec || c.rec}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  Recording
                                </a>
                              </>
                            )}
                            {c &&
                              (c.summary ||
                                c.transcript ||
                                (c.hasAudio &&
                                  (c.status === "pending" ||
                                    c.status === "failed"))) && (
                                <>
                                  {" "}
                                  ·{" "}
                                  <a
                                    href="#"
                                    onClick={(e) => {
                                      e.preventDefault();
                                      setView(c);
                                    }}
                                  >
                                    {c.summary || c.transcript
                                      ? "Summary & Transcript"
                                      : c.status === "pending"
                                        ? "Processing…"
                                        : "AI Error"}
                                  </a>
                                </>
                              )}
                            <small className="text-muted d-block">
                              {new Date(a.at).toLocaleString("en-IN")} · {a.by}
                            </small>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  <PaginationBar
                    page={tlPg.page}
                    totalPages={tlPg.totalPages}
                    total={tlPg.total}
                    pageSize={tlPg.pageSize}
                    onPage={tlPg.setPage}
                    onPageSize={(sz) => {
                      setTlManualSize(true);
                      tlPg.setPageSize(sz);
                    }}
                  />
                </>
              ) : (
                <div className="p-3">
                  <Empty t="No notes recorded yet." />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 20,
          marginTop: 20,
        }}
      >
        <div className="card mb-0">
          <div className="card-header d-flex justify-content-between align-items-center flex-wrap gap-2">
            <h5 className="mb-0">Payment Activity</h5>
            <div className="d-flex align-items-center gap-2 flex-wrap">
              <button
                type="button"
                className="btn btn-sm"
                style={{
                  border: "1px solid #bfdbfe",
                  background: "#eff6ff",
                  color: "#1d4ed8",
                  fontWeight: 500,
                }}
                onClick={() => go?.("quotations", { quotLeadId: l.id })}
              >
                <i className="ti ti-file-text me-1" />
                Send Quotation
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{
                  border: "1px solid #cbd5e1",
                  background: "#fff",
                  color: "#0f172a",
                  fontWeight: 500,
                }}
                onClick={() => {
                  setMsg("");
                  setEst(true);
                }}
              >
                <i className="ti ti-file-report me-1 text-warning" />
                Send Estimate
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  const inv = docs.find((d) => d.type === "Invoice");
                  if (inv) {
                    setPrv(inv);
                    return;
                  }
                  const se =
                    docs.find(
                      (d) => d.type === "Estimate" && d.status === "Sent",
                    ) || docs.find((d) => d.type === "Estimate");
                  if (se) {
                    const created = crm.toInvoice?.(se.id);
                    if (created) {
                      setPrv(created);
                      return;
                    }
                  }
                  setEst(true);
                }}
              >
                <i className="ti ti-file-invoice me-1" />
                Send Invoice
              </button>
            </div>
          </div>
          <div className="card-body">
            <div className="d-flex gap-2 flex-wrap mb-3 pb-2 border-bottom align-items-center justify-content-between">
              <div className="d-flex gap-2 flex-wrap">
                {[
                  ["all", "All"],
                  [
                    "verify",
                    `Payments & Verifications (${leadReqs.length || pays.length})`,
                  ],
                  ["docs", `Estimates & Invoices (${docs.length})`],
                  ["quots", `Quotations (${leadQuots.length})`],
                ].map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    className={`btn btn-sm ${payTab === k ? "btn-primary" : "btn-outline-light text-dark shadow-sm"}`}
                    onClick={() => setPayTab(k)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <div
                className="d-flex gap-2 flex-wrap align-items-center"
                style={{ flex: "1 1 360px", justifyContent: "flex-end" }}
              >
                <div
                  style={{ minWidth: 180, flex: "1 1 190px", maxWidth: 260 }}
                >
                  <Search
                    value={payQ}
                    onChange={(e) => setPayQ(e.target.value)}
                    ph="Search UTR, amount, title…"
                  />
                </div>
                <DynamicSelect
                  sm
                  ariaLabel="Filter by status"
                  value={payStatus}
                  onChange={setPayStatus}
                  options={[
                    { value: "", label: "All Status" },
                    "Approved",
                    "Pending",
                    "Rejected",
                    "Sent",
                    "Paid",
                    "Converted",
                    "Draft",
                  ]}
                />
                <DynamicSelect
                  sm
                  ariaLabel="Sort by"
                  value={paySort}
                  onChange={setPaySort}
                  options={[
                    { value: "newest", label: "Newest First" },
                    { value: "oldest", label: "Oldest First" },
                    { value: "amount_desc", label: "Amount: High → Low" },
                    { value: "amount_asc", label: "Amount: Low → High" },
                  ]}
                />
                {(payQ || payStatus || paySort !== "newest") && (
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-secondary"
                    onClick={() => {
                      setPayQ("");
                      setPayStatus("");
                      setPaySort("newest");
                    }}
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            {(payTab === "all" || payTab === "verify") && (
              <div className={payTab === "all" ? "mb-4" : ""}>
                {payTab === "all" && (
                  <h6 className="fw-bold text-muted small text-uppercase mb-2">
                    Payments &amp; Verifications (
                    {leadReqs.length || filteredPays.length})
                  </h6>
                )}
                {leadReqs.length > 0 || !filteredPays.length ? (
                  <PaymentVerifications
                    crm={crm}
                    leadId={l.id}
                    compact={payTab === "all"}
                    embedded
                    searchQuery={dPayQ}
                    statusFilter={payStatus}
                    sortBy={paySort}
                  />
                ) : (
                  <div className="border rounded overflow-hidden">
                    <DataTable
                      head={[
                        "Amount",
                        "Method",
                        "UTR No.",
                        "For",
                        "Date & Time",
                      ]}
                    >
                      {filteredPays.map((p) => {
                        const doc = docs.find((d) => d.id === p.documentId);
                        const utr =
                          p.note?.match(/UTR:\s*([A-Za-z0-9_-]+)/i)?.[1] || "";
                        return (
                          <Tr
                            key={p.id}
                            onClick={() =>
                              setPayDetail({
                                lead: l,
                                req: null,
                                lp0: p,
                                status: "Approved",
                                utr,
                                amount: p.amount,
                              })
                            }
                          >
                            <Td>
                              <b className="text-success">{inr(p.amount)}</b>
                            </Td>
                            <Td>
                              <span className="badge badge-soft-info">
                                {p.method}
                              </span>
                            </Td>
                            <Td>
                              {utr ? (
                                <button
                                  type="button"
                                  className="btn btn-link btn-sm p-0 fw-semibold text-primary text-decoration-underline"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setPayDetail({
                                      lead: l,
                                      req: null,
                                      lp0: p,
                                      status: "Approved",
                                      utr,
                                      amount: p.amount,
                                    });
                                  }}
                                >
                                  {utr}
                                </button>
                              ) : (
                                "-"
                              )}
                            </Td>
                            <Td className="text-muted">
                              {doc
                                ? `${doc.type} (${doc.id})`
                                : `Doc ${p.documentId}`}
                            </Td>
                            <Td className="text-muted text-nowrap">
                              {new Date(p.at).toLocaleString("en-IN")}
                            </Td>
                          </Tr>
                        );
                      })}
                    </DataTable>
                  </div>
                )}
              </div>
            )}

            {(payTab === "all" || payTab === "docs") && (
              <div className={payTab === "all" ? "mb-4" : ""}>
                {payTab === "all" && (
                  <h6 className="fw-bold text-muted small text-uppercase mb-2">
                    Estimates &amp; Invoices ({filteredDocs.length})
                  </h6>
                )}
                {filteredDocs.length ? (
                  <div className="border rounded overflow-hidden">
                    <DataTable
                      head={["Type", "Amount", "Date & Time", "Status", "PDF"]}
                    >
                      {filteredDocs.map((d) => (
                        <Tr key={d.id}>
                          <Td>
                            <Badge s={d.type} />
                          </Td>
                          <Td>
                            <b>{inr(d.amount)}</b>
                          </Td>
                          <Td className="text-muted text-nowrap">
                            {new Date(d.at).toLocaleString("en-IN")}
                          </Td>
                          <Td>
                            <Badge s={d.status} />
                          </Td>
                          <Td>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-light shadow d-inline-flex align-items-center gap-1"
                              onClick={() => setPrv(d)}
                              title="View PDF"
                            >
                              <i className="ti ti-file-type-pdf text-danger" />
                              PDF
                            </button>
                          </Td>
                        </Tr>
                      ))}
                    </DataTable>
                  </div>
                ) : (
                  <div className="text-muted small py-2">
                    No matching estimates or invoices.
                  </div>
                )}
              </div>
            )}

            {(payTab === "all" || payTab === "quots") && (
              <div>
                {payTab === "all" && (
                  <h6 className="fw-bold text-muted small text-uppercase mb-2">
                    Quotations ({filteredQuots.length})
                  </h6>
                )}
                {filteredQuots.length ? (
                  <div className="border rounded overflow-hidden">
                    <DataTable
                      head={[
                        "Title",
                        "Amount",
                        "Date & Time",
                        "Sent Via",
                        "Status",
                        "PDF",
                      ]}
                    >
                      {filteredQuots.map((qt) => (
                        <Tr key={qt.id}>
                          <Td className="fw-semibold">{qt.title}</Td>
                          <Td>
                            {qt.amount > 0 ? (
                              <b className="text-primary">{inr(qt.amount)}</b>
                            ) : (
                              "-"
                            )}
                          </Td>
                          <Td className="text-muted text-nowrap">
                            {new Date(
                              qt.sentAt || qt.updatedAt || qt.createdAt,
                            ).toLocaleString("en-IN")}
                          </Td>
                          <Td>
                            {Array.isArray(qt.sentVia) && qt.sentVia.length
                              ? qt.sentVia.join(", ")
                              : "-"}
                          </Td>
                          <Td>
                            <Badge s={qt.status} />
                          </Td>
                          <Td>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-light shadow d-inline-flex align-items-center gap-1"
                              onClick={() =>
                                downloadQuotationPdf({
                                  title: qt.title,
                                  amount: qt.amount,
                                  leadName: l.name,
                                  html: qt.html,
                                  plainText: qt.plainText,
                                })
                              }
                              title="Download Quotation PDF"
                            >
                              <i className="ti ti-file-type-pdf text-danger" />
                              PDF
                            </button>
                          </Td>
                        </Tr>
                      ))}
                    </DataTable>
                  </div>
                ) : (
                  <div className="text-muted small py-2">
                    No matching quotations.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="card mb-0">
          <div className="card-header d-flex justify-content-between align-items-center">
            <h5 className="mb-0">Call Recordings &amp; Summaries</h5>
            <span className="badge badge-soft-primary">{calls.length}</span>
          </div>
          <div className="card-body">
            {calls.length ? (
              <>
                <ul className="tl">
                  {callsPg.pagedItems.map((c) => (
                    <li
                      key={c.id}
                      className="justify-content-between align-items-center flex-wrap gap-2"
                    >
                      <div>
                        <b>{c.direction}</b> · {Math.floor(c.duration / 60)}m{" "}
                        {c.duration % 60}s
                        <small className="text-muted d-block">
                          {new Date(c.at).toLocaleString("en-IN")}
                        </small>
                      </div>
                      <div className="d-flex align-items-center gap-2">
                        {c.rec && (
                          <a
                            className="btn btn-sm btn-outline-light shadow"
                            href={c.rec}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <i className="ti ti-phone-call me-1" />
                            Listen
                          </a>
                        )}
                        {(c.summary ||
                          c.transcript ||
                          (c.hasAudio &&
                            (c.status === "pending" ||
                              c.status === "failed"))) && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-light shadow"
                            onClick={() => setView(c)}
                          >
                            <i className="ti ti-sparkles me-1" />
                            {c.summary || c.transcript
                              ? "Summary"
                              : c.status === "pending"
                                ? "Processing…"
                                : "Error"}
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
                <PaginationBar
                  page={callsPg.page}
                  totalPages={callsPg.totalPages}
                  total={callsPg.total}
                  pageSize={callsPg.pageSize}
                  onPage={callsPg.setPage}
                  onPageSize={callsPg.setPageSize}
                />
              </>
            ) : (
              <Empty t="No synced calls yet." />
            )}
          </div>
        </div>
      </div>
      {view && (
        <Modal title={`Call Summary — ${l.name}`} onClose={() => setView(null)}>
          <p className="text-muted fs-13 mb-3">
            {view.direction} · {Math.floor(view.duration / 60)}m{" "}
            {view.duration % 60}s · {new Date(view.at).toLocaleString("en-IN")}
          </p>
          <div className="mb-3">
            <h6 className="mb-2">Summary</h6>
            {view.summary ? (
              <div
                className="p-2 rounded border bg-light"
                style={{ whiteSpace: "pre-wrap" }}
              >
                {view.summary}
              </div>
            ) : (
              <p className="text-muted mb-0">
                {view.error ||
                  (view.status === "pending"
                    ? "Summary is being generated…"
                    : "No summary available yet.")}
              </p>
            )}
          </div>
          <div>
            <h6 className="mb-2">Transcription</h6>
            {view.transcript ? (
              <div
                className="p-2 rounded border bg-light"
                style={{ maxHeight: 260, overflowY: "auto" }}
              >
                {toDialogue(view.transcript).map((d, i) => (
                  <div key={i} className="mb-2">
                    <b>{d.who}:</b> <span>{d.text}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-muted mb-0">No transcription available yet.</p>
            )}
          </div>
        </Modal>
      )}
      {est && (
        <EstimateModal
          lead={l}
          crm={crm}
          forceNew
          onClose={() => {
            setEst(false);
            setMsg("Estimate PDF sent & WhatsApp opened.");
          }}
        />
      )}
      {ed && <LeadForm crm={crm} lead={l} onClose={() => setEd(false)} />}
      {delOpen && (
        <DeleteLeadModal
          lead={l}
          crm={crm}
          onClose={() => setDelOpen(false)}
          onDeleted={() => back?.()}
        />
      )}
      <PaymentDetailModal
        detail={payDetail}
        onClose={() => setPayDetail(null)}
      />
      {prv && (
        <DocPreview doc={prv} lead={l} crm={crm} onClose={() => setPrv(null)} />
      )}
      {mv && mv !== l.stage && (
        <StageModal
          lead={l}
          to={mv}
          onClose={() => setMv(null)}
          onSave={(n, f) => {
            crm.moveStage(id, mv, n, f);
            setMv(null);
          }}
        />
      )}
      {am && (
        <ActModal
          leads={crm.leads}
          lead={l}
          type={am}
          onClose={() => setAm(null)}
          onSave={(...a) => {
            crm.logAct(...a);
            setAm(null);
          }}
        />
      )}
      {waCallOpen && (
        <WaCallModal
          lead={l}
          phone={last10(l.phone)}
          onClose={() => setWaCallOpen(false)}
          onEnded={() => setTimeout(loadCalls, 1500)}
        />
      )}
      {meetOpen && (
        <MeetModal
          lead={l}
          crm={crm}
          onClose={() => setMeetOpen(false)}
          onScheduled={() => setTimeout(loadCalls, 1000)}
        />
      )}
    </>
  );
}
