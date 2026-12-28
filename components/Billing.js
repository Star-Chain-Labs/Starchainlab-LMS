"use client";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { crmCache } from "../lib/waCache";
import { inr, csv } from "../lib/store";
import { usePagination, useDebounce } from "../lib/hooks";
import { preloadLeadDetail } from "../lib/preload";
import { startCrmDrag, clearCrmDrag } from "../lib/drag";
import {
  Badge,
  Empty,
  PageHead,
  Btn,
  Pri,
  DataTable,
  Tr,
  Td,
  PaginationBar,
  RowContextMenu,
  DynamicSelect,
} from "./ui";
import { EstimateModal } from "./Modals";
import DocPreview from "./DocPreview";
import PaymentVerifications from "./PaymentVerifications";
import PaymentDetailModal from "./PaymentDetailModal";
import BillingStatCard from "./BillingStatCard";
export default function Billing({ crm, openLead, go }) {
  const [nw, setNw] = useState(false),
    [prv, setPrv] = useState(null),
    [payDetail, setPayDetail] = useState(null),
    [ctxMenu, setCtxMenu] = useState(null),
    [flt, setFlt] = useState(""),
    [q, setQ] = useState(""),
    [statusFlt, setStatusFlt] = useState(""),
    [sortBy, setSortBy] = useState("newest"),
    dq = useDebounce(q, 200);
  const { data: reqData } = useQuery(
    {
      queryKey: ["paymentRequests", "all"],
      queryFn: () => crm.api("/payments/requests"),
    },
    crmCache,
  );
  const reqByUtr = useMemo(() => {
    const m = new Map();
    for (const r of reqData?.requests || [])
      if (r.utr && !m.has(r.utr)) m.set(r.utr, r);
    return m;
  }, [reqData]);
  const reqByLead = useMemo(() => {
    const m = new Map();
    for (const r of reqData?.requests || [])
      if (r.leadId && !m.has(r.leadId)) m.set(r.leadId, r);
    return m;
  }, [reqData]);
  const leadById = useMemo(
    () => new Map((crm.leads || []).map((l) => [l.id, l])),
    [crm.leads],
  );
  const payByLead = useMemo(() => {
    const m = new Map();
    for (const p of crm.payments || []) {
      const c = m.get(p.leadId) || { total: 0, latest: p };
      c.total += +p.amount || 0;
      m.set(p.leadId, c);
    }
    return m;
  }, [crm.payments]);
  const paidTotal = useMemo(
    () => (crm.payments || []).reduce((a, p) => a + (+p.amount || 0), 0),
    [crm.payments],
  );
  const lead = (id) => leadById.get(id),
    T = (t, f = () => 1) =>
      crm.inv
        .filter((d) => d.type === t && f(d))
        .reduce((a, d) => a + (+d.amount || 0), 0);
  const paidLeadIds = useMemo(
    () => [
      ...new Set(
        (paidTotal > 0
          ? crm.payments || []
          : crm.inv.filter((d) => d.type === "Invoice" && d.status === "Paid")
        )
          .map((x) => x.leadId)
          .filter(Boolean),
      ),
    ],
    [crm.payments, crm.inv, paidTotal],
  );
  const invoicedLeadIds = useMemo(
    () => [
      ...new Set(
        (crm.inv || [])
          .filter((d) => d.type === "Invoice")
          .map((d) => d.leadId)
          .filter(Boolean),
      ),
    ],
    [crm.inv],
  );
  const estimateLeadIds = useMemo(
    () => [
      ...new Set(
        (crm.inv || [])
          .filter((d) => d.type === "Estimate")
          .map((d) => d.leadId)
          .filter(Boolean),
      ),
    ],
    [crm.inv],
  );
  const F = [
    [
      "Payment Received",
      paidTotal || T("Invoice", (d) => d.status === "Paid"),
      "report-money",
      "success",
      "#16a34a",
      "Paid",
      crm.payments || [],
      {
        leadFilter: { hasPaid: true },
        waTab: "leads",
        pipelineHighlight: {
          label: "Payment Received",
          leadIds: paidLeadIds,
          accentColor: "#16a34a",
          amountLabel: inr(
            paidTotal || T("Invoice", (d) => d.status === "Paid"),
          ),
        },
      },
    ],
    [
      "Invoiced",
      T("Invoice"),
      "file-invoice",
      "info",
      "#0284c7",
      "Invoice",
      crm.inv.filter((d) => d.type === "Invoice"),
      {
        leadFilter: { stage: "Won" },
        waTab: "leads",
        pipelineHighlight: {
          label: "Invoiced",
          leadIds: invoicedLeadIds,
          accentColor: "#0284c7",
          amountLabel: inr(T("Invoice")),
        },
      },
    ],
    [
      "Estimate",
      T("Estimate"),
      "file-report",
      "warning",
      "#d97706",
      "Estimate",
      crm.inv.filter((d) => d.type === "Estimate"),
      {
        leadFilter: { stage: "Proposal" },
        waTab: "leads",
        pipelineHighlight: {
          label: "Estimate",
          leadIds: estimateLeadIds,
          accentColor: "#d97706",
          amountLabel: inr(T("Estimate")),
        },
      },
    ],
  ];
  const qLower = dq.trim().toLowerCase();
  const statusLower = statusFlt.trim().toLowerCase();
  const rows = useMemo(() => {
    const filtered = crm.inv.filter((d) => {
      if (
        flt &&
        !(flt === "Paid"
          ? d.type === "Invoice" && d.status === "Paid"
          : d.type === flt)
      )
        return false;
      if (statusLower && String(d.status || "").toLowerCase() !== statusLower)
        return false;
      if (!qLower) return true;
      const L = leadById.get(d.leadId);
      const pi = payByLead.get(d.leadId);
      const hay =
        `${L?.name || ""} ${L?.phone || ""} ${L?.email || ""} ${d.id || ""} ${d.type || ""} ${d.status || ""} ${d.amount || ""} ${pi?.latest?.note || ""}`.toLowerCase();
      return hay.includes(qLower);
    });
    const out = [...filtered];
    if (sortBy === "oldest")
      out.sort(
        (a, b) => new Date(a.at || 0).getTime() - new Date(b.at || 0).getTime(),
      );
    else if (sortBy === "amount_desc")
      out.sort((a, b) => (+b.amount || 0) - (+a.amount || 0));
    else if (sortBy === "amount_asc")
      out.sort((a, b) => (+a.amount || 0) - (+b.amount || 0));
    else
      out.sort(
        (a, b) => new Date(b.at || 0).getTime() - new Date(a.at || 0).getTime(),
      );
    return out;
  }, [crm.inv, flt, statusLower, qLower, sortBy, leadById, payByLead]);
  const act = (d) => {
    const L = lead(d.leadId);
    return (
      <button
        type="button"
        className="btn btn-sm btn-outline-light shadow d-inline-flex align-items-center gap-1"
        onClick={(ev) => {
          ev.stopPropagation();
          setPrv({ doc: d, lead: L });
        }}
        title="View PDF"
      >
        <i className="ti ti-file-type-pdf text-danger" />
        PDF
      </button>
    );
  };
  const invRows = useMemo(
      () => rows.filter((d) => d.type === "Invoice"),
      [rows],
    ),
    estRows = useMemo(() => rows.filter((d) => d.type === "Estimate"), [rows]);
  const invPayRows = useMemo(() => {
    const payByDoc = new Map();
    for (const p of crm.payments || []) {
      const arr = payByDoc.get(p.documentId) || [];
      arr.push(p);
      payByDoc.set(p.documentId, arr);
    }
    const invIds = new Set(invRows.map((d) => d.id));
    const list = invRows.map((d) => {
      const docPays = (payByDoc.get(d.id) || []).sort(
        (a, b) => new Date(b.at || 0) - new Date(a.at || 0),
      );
      const lp = docPays[0] || null;
      const pi = payByLead.get(d.leadId);
      const paid = pi?.total || 0;
      const due = Math.max(0, (+d.amount || 0) - paid);
      const utr =
        (lp?.note || pi?.latest?.note || "").match(
          /UTR:\s*([A-Za-z0-9_-]+)/i,
        )?.[1] || "";
      const req = (utr && reqByUtr.get(utr)) || reqByLead.get(d.leadId) || null;
      return {
        key: "inv-" + d.id,
        kind: "Invoice",
        doc: d,
        leadId: d.leadId,
        amount: +d.amount || 0,
        paid,
        due,
        status: d.status,
        utr,
        method: lp?.method || (utr ? "UPI" : "-"),
        at: d.at,
        req,
        lp0: lp || pi?.latest || null,
      };
    });
    for (const p of crm.payments || []) {
      if (invIds.has(p.documentId)) continue;
      if (flt === "Invoice") continue;
      if (statusLower && statusLower !== "approved" && statusLower !== "paid")
        continue;
      const utr = p.note?.match(/UTR:\s*([A-Za-z0-9_-]+)/i)?.[1] || "";
      const req = (utr && reqByUtr.get(utr)) || reqByLead.get(p.leadId) || null;
      if (qLower) {
        const L = leadById.get(p.leadId);
        const hay =
          `${L?.name || ""} ${L?.phone || ""} ${L?.email || ""} ${p.amount || ""} ${p.method || ""} ${utr} approved paid`.toLowerCase();
        if (!hay.includes(qLower)) continue;
      }
      list.push({
        key: "pay-" + p.id,
        kind: "Payment",
        doc: null,
        leadId: p.leadId,
        amount: +p.amount || 0,
        paid: +p.amount || 0,
        due: 0,
        status: "Approved",
        utr,
        method: p.method || "UPI",
        at: p.at,
        req,
        lp0: p,
      });
    }
    if (sortBy === "oldest")
      return list.sort(
        (a, b) => new Date(a.at || 0).getTime() - new Date(b.at || 0).getTime(),
      );
    if (sortBy === "amount_desc")
      return list.sort((a, b) => b.amount - a.amount);
    if (sortBy === "amount_asc")
      return list.sort((a, b) => a.amount - b.amount);
    return list.sort(
      (a, b) => new Date(b.at || 0).getTime() - new Date(a.at || 0).getTime(),
    );
  }, [
    invRows,
    crm.payments,
    payByLead,
    reqByUtr,
    reqByLead,
    flt,
    statusLower,
    qLower,
    leadById,
    sortBy,
  ]);
  const invPg = usePagination(invPayRows, 15),
    estPg = usePagination(estRows, 15);
  const estTable = (pg) => (
    <>
      <DataTable head={["Lead", "Amount", "Status", "UTR No.", "Action"]}>
        {pg.pagedItems.map((d) => {
          const pi = payByLead.get(d.leadId),
            paid = pi?.total || 0,
            due = Math.max(0, (+d.amount || 0) - paid);
          const utr =
            pi?.latest?.note?.match(/UTR:\s*([A-Za-z0-9_-]+)/i)?.[1] || "";
          const req =
            (utr && reqByUtr.get(utr)) || reqByLead.get(d.leadId) || null;
          const L = lead(d.leadId);
          return (
            <Tr
              key={d.id}
              draggable={!!L}
              onDragStart={(ev) =>
                L &&
                startCrmDrag(ev, {
                  leadId: L.id,
                  name: L.name,
                  phone: L.phone,
                  email: L.email,
                  stage: L.stage,
                  source: L.source,
                })
              }
              onDragEnd={clearCrmDrag}
              onClick={() => openLead(d.leadId)}
              onContextMenu={(ev) => {
                ev.preventDefault();
                setCtxMenu({
                  x: ev.clientX,
                  y: ev.clientY,
                  items: [
                    {
                      icon: "user",
                      label: "Open Lead Detail",
                      onClick: () => openLead(d.leadId),
                    },
                    {
                      icon: "file-type-pdf",
                      label: "View PDF",
                      onClick: () => setPrv({ doc: d, lead: L }),
                    },
                    ...(utr
                      ? [
                          {
                            icon: "receipt",
                            label: "View Payment Details",
                            onClick: () =>
                              setPayDetail({
                                lead: L,
                                req,
                                lp0: pi?.latest,
                                status: req?.status || "Approved",
                                utr,
                                amount: pi?.latest?.amount || paid,
                              }),
                          },
                        ]
                      : []),
                  ],
                });
              }}
            >
              <Td>
                <span
                  onMouseEnter={preloadLeadDetail}
                  onTouchStart={preloadLeadDetail}
                >
                  <a
                    href={`/leads/${d.leadId}`}
                    className="fw-semibold text-primary text-decoration-underline"
                    onClick={(ev) => {
                      ev.preventDefault();
                      ev.stopPropagation();
                      openLead(d.leadId);
                    }}
                  >
                    {L?.name || "?"}
                  </a>
                </span>
              </Td>
              <Td>
                <b>{inr(d.amount)}</b>
                {paid > 0 && due > 0 && (
                  <>
                    <small className="d-block text-success">
                      Paid: {inr(paid)}
                    </small>
                    <small className="d-block text-danger fw-semibold">
                      Due: {inr(due)}
                    </small>
                  </>
                )}
              </Td>
              <Td>
                <Badge s={d.status} />
              </Td>
              <Td>
                {utr ? (
                  <button
                    type="button"
                    className="btn btn-link btn-sm p-0 fw-semibold text-primary text-decoration-underline"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setPayDetail({
                        lead: L,
                        req,
                        lp0: pi?.latest,
                        status: req?.status || "Approved",
                        utr,
                        amount: pi?.latest?.amount || paid,
                      });
                    }}
                  >
                    {utr}
                  </button>
                ) : (
                  <span className="text-muted">-</span>
                )}
              </Td>
              <Td>{act(d)}</Td>
            </Tr>
          );
        })}
      </DataTable>
      <PaginationBar
        page={pg.page}
        totalPages={pg.totalPages}
        total={pg.total}
        pageSize={pg.pageSize}
        onPage={pg.setPage}
        onPageSize={pg.setPageSize}
      />
    </>
  );
  return (
    <>
      <PageHead title="Billing" count={rows.length}>
        <Btn
          i="package-export"
          onClick={() =>
            csv("billing.csv", [
              ["Type", "Lead", "Amount", "Status", "Date"],
              ...rows.map((d) => [
                d.type,
                lead(d.leadId)?.name,
                d.amount,
                d.status,
                d.at,
              ]),
            ])
          }
        >
          Export
        </Btn>
        <Btn i="file-text" onClick={() => go?.("quotations")}>
          Quotation
        </Btn>
        <Pri onClick={() => setNw(true)}>Estimate</Pri>
      </PageHead>
      <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
            gap: 16,
          }}
        >
          {F.map(([l, v, i, c, hex, fk, items, dragMeta], k) => (
            <BillingStatCard
              key={l}
              index={k + 1}
              label={l}
              total={v}
              items={items}
              icon={i}
              color={c}
              hex={hex}
              active={flt === fk}
              dragMeta={dragMeta}
              onClick={() => setFlt(flt === fk ? "" : fk)}
            />
          ))}
        </div>
        <div className="card mb-0 border shadow-sm">
          <div
            className="card-body"
            style={{
              padding: "14px 18px",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 12,
            }}
          >
            <div style={{ flex: "1 1 260px", minWidth: 220 }}>
              <div className="input-icon input-icon-start position-relative">
                <span className="input-icon-addon text-muted" style={{ left: 10 }}>
                  <i className="ti ti-search" />
                </span>
                <input
                  type="search"
                  className="form-control"
                  style={{ height: 38, paddingLeft: 34, paddingRight: 12, fontSize: 13.5 }}
                  placeholder="Search lead, phone, email, UTR, amount…"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  aria-label="Search billing records"
                />
              </div>
            </div>
            <div style={{ flex: "0 1 175px", minWidth: 150 }}>
              <DynamicSelect
                value={flt}
                onChange={setFlt}
                placeholder="All Types"
                options={[
                  { value: "", label: "All Types" },
                  { value: "Paid", label: "Payment Received" },
                  { value: "Invoice", label: "Invoices" },
                  { value: "Estimate", label: "Estimates" },
                ]}
              />
            </div>
            <div style={{ flex: "0 1 165px", minWidth: 145 }}>
              <DynamicSelect
                value={statusFlt}
                onChange={setStatusFlt}
                placeholder="All Statuses"
                options={[
                  { value: "", label: "All Statuses" },
                  { value: "Pending", label: "Pending" },
                  { value: "Approved", label: "Approved" },
                  { value: "Paid", label: "Paid" },
                  { value: "Rejected", label: "Rejected" },
                  { value: "Sent", label: "Sent" },
                  { value: "Draft", label: "Draft" },
                ]}
              />
            </div>
            <div style={{ flex: "0 1 195px", minWidth: 165 }}>
              <DynamicSelect
                value={sortBy}
                onChange={setSortBy}
                placeholder="Sort by"
                options={[
                  { value: "newest", label: "Newest First" },
                  { value: "oldest", label: "Oldest First" },
                  { value: "amount_desc", label: "Amount: High to Low" },
                  { value: "amount_asc", label: "Amount: Low to High" },
                ]}
              />
            </div>
            {(q || flt || statusFlt || sortBy !== "newest") && (
              <button
                type="button"
                className="btn btn-outline-secondary d-inline-flex align-items-center gap-1 flex-shrink-0"
                style={{ height: 38, padding: "0 12px", fontSize: 13 }}
                title="Clear filters"
                onClick={() => {
                  setQ("");
                  setFlt("");
                  setStatusFlt("");
                  setSortBy("newest");
                }}
              >
                <i className="ti ti-x" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>
        <PaymentVerifications
          crm={crm}
          openLead={openLead}
          searchQuery={dq}
          statusFilter={statusFlt}
          sortBy={sortBy}
        />
        {(!flt || flt === "Invoice" || flt === "Paid") && (
          <div
            className="card mb-0 border shadow-sm"
            style={{ overflow: "hidden" }}
          >
            <div
              className="card-header d-flex justify-content-between align-items-center"
              style={{
                background: "#f8fafc",
                borderBottom: "1px solid #e2e8f0",
              }}
            >
              <h5 className="mb-0">
                Invoices &amp; Payments ({invPayRows.length})
              </h5>
            </div>
            <div className="card-body p-0">
              {invPayRows.length ? (
                <>
                  <DataTable
                    head={[
                      "Lead",
                      "Type",
                      "Amount",
                      "Status",
                      "UTR No.",
                      "Method & Date",
                      "Action",
                    ]}
                  >
                    {invPg.pagedItems.map((r) => {
                      const L = lead(r.leadId);
                      return (
                        <Tr
                          key={r.key}
                          draggable={!!L}
                          onDragStart={(ev) =>
                            L &&
                            startCrmDrag(ev, {
                              leadId: L.id,
                              name: L.name,
                              phone: L.phone,
                              email: L.email,
                              stage: L.stage,
                              source: L.source,
                            })
                          }
                          onDragEnd={clearCrmDrag}
                          onClick={() => openLead(r.leadId)}
                          onContextMenu={(ev) => {
                            ev.preventDefault();
                            setCtxMenu({
                              x: ev.clientX,
                              y: ev.clientY,
                              items: [
                                {
                                  icon: "user",
                                  label: "Open Lead Detail",
                                  onClick: () => openLead(r.leadId),
                                },
                                ...(r.doc
                                  ? [
                                      {
                                        icon: "file-type-pdf",
                                        label: "View PDF",
                                        onClick: () =>
                                          setPrv({ doc: r.doc, lead: L }),
                                      },
                                    ]
                                  : []),
                                ...(r.utr || r.lp0 || r.req
                                  ? [
                                      {
                                        icon: "receipt",
                                        label: "View Payment Details",
                                        onClick: () =>
                                          setPayDetail({
                                            lead: L,
                                            req: r.req,
                                            lp0: r.lp0,
                                            status:
                                              r.req?.status ||
                                              r.status ||
                                              "Approved",
                                            utr: r.utr,
                                            amount:
                                              r.lp0?.amount ||
                                              r.paid ||
                                              r.amount,
                                          }),
                                      },
                                    ]
                                  : []),
                              ],
                            });
                          }}
                        >
                          <Td>
                            <span
                              onMouseEnter={preloadLeadDetail}
                              onTouchStart={preloadLeadDetail}
                            >
                              <a
                                href={`/leads/${r.leadId}`}
                                className="fw-semibold text-primary text-decoration-underline"
                                onClick={(ev) => {
                                  ev.preventDefault();
                                  ev.stopPropagation();
                                  openLead(r.leadId);
                                }}
                              >
                                {L?.name || "?"}
                              </a>
                            </span>
                          </Td>
                          <Td>
                            <Badge
                              s={r.kind === "Invoice" ? "Invoice" : "Paid"}
                            />
                          </Td>
                          <Td>
                            <b>{inr(r.amount)}</b>
                            {r.kind === "Invoice" &&
                              r.paid > 0 &&
                              r.due > 0 && (
                                <>
                                  <small className="d-block text-success">
                                    Paid: {inr(r.paid)}
                                  </small>
                                  <small className="d-block text-danger fw-semibold">
                                    Due: {inr(r.due)}
                                  </small>
                                </>
                              )}
                          </Td>
                          <Td>
                            <Badge s={r.status} />
                          </Td>
                          <Td>
                            {r.utr ? (
                              <button
                                type="button"
                                className="btn btn-link btn-sm p-0 fw-semibold text-primary text-decoration-underline"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  setPayDetail({
                                    lead: L,
                                    req: r.req,
                                    lp0: r.lp0,
                                    status: r.req?.status || "Approved",
                                    utr: r.utr,
                                    amount: r.lp0?.amount || r.paid || r.amount,
                                  });
                                }}
                              >
                                {r.utr}
                              </button>
                            ) : (
                              <span className="text-muted">-</span>
                            )}
                          </Td>
                          <Td>
                            <span className="badge badge-soft-info me-1">
                              {r.method}
                            </span>
                            <small className="d-block text-muted">
                              {r.at
                                ? new Date(r.at).toLocaleString("en-IN")
                                : "-"}
                            </small>
                          </Td>
                          <Td>
                            {r.doc ? (
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-light shadow d-inline-flex align-items-center gap-1"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  setPrv({ doc: r.doc, lead: L });
                                }}
                                title="View PDF"
                              >
                                <i className="ti ti-file-type-pdf text-danger" />
                                PDF
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-primary"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  setPayDetail({
                                    lead: L,
                                    req: r.req,
                                    lp0: r.lp0,
                                    status: r.status,
                                    utr: r.utr,
                                    amount: r.amount,
                                  });
                                }}
                              >
                                View
                              </button>
                            )}
                          </Td>
                        </Tr>
                      );
                    })}
                  </DataTable>
                  <PaginationBar
                    page={invPg.page}
                    totalPages={invPg.totalPages}
                    total={invPg.total}
                    pageSize={invPg.pageSize}
                    onPage={invPg.setPage}
                    onPageSize={invPg.setPageSize}
                  />
                </>
              ) : (
                <Empty t="No invoices or payments yet." />
              )}
            </div>
          </div>
        )}
        {(!flt || flt === "Estimate") && (
          <div
            className="card mb-0 border shadow-sm"
            style={{ overflow: "hidden" }}
          >
            <div
              className="card-header d-flex justify-content-between align-items-center"
              style={{
                background: "#f8fafc",
                borderBottom: "1px solid #e2e8f0",
              }}
            >
              <h5 className="mb-0">Estimates ({estRows.length})</h5>
              <Pri i="plus" onClick={() => setNw(true)}>
                Create Estimate
              </Pri>
            </div>
            <div className="card-body p-0">
              {estRows.length ? (
                estTable(estPg)
              ) : (
                <Empty t="No estimates yet." />
              )}
            </div>
          </div>
        )}
      </div>
      <RowContextMenu menu={ctxMenu} onClose={() => setCtxMenu(null)} />
      <PaymentDetailModal
        detail={payDetail}
        onClose={() => setPayDetail(null)}
        onOpenLead={openLead}
      />
      {nw && (
        <EstimateModal
          leads={crm.leads}
          crm={crm}
          forceNew
          onClose={() => setNw(false)}
        />
      )}
      {prv && (
        <DocPreview
          doc={prv.doc}
          lead={prv.lead}
          crm={crm}
          onClose={() => setPrv(null)}
        />
      )}
    </>
  );
}
