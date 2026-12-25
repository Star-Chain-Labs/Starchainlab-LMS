"use client";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { crmCache } from "../lib/waCache";
import { inr, csv } from "../lib/store";
import { usePagination } from "../lib/hooks";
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
    [flt, setFlt] = useState("");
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
  const rows = crm.inv.filter(
    (d) =>
      !flt ||
      (flt === "Paid"
        ? d.type === "Invoice" && d.status === "Paid"
        : d.type === flt),
  );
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
      const utr = p.note?.match(/UTR:\s*([A-Za-z0-9_-]+)/i)?.[1] || "";
      const req = (utr && reqByUtr.get(utr)) || reqByLead.get(p.leadId) || null;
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
    return list.sort(
      (a, b) => new Date(b.at || 0).getTime() - new Date(a.at || 0).getTime(),
    );
  }, [invRows, crm.payments, payByLead, reqByUtr, reqByLead]);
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
        <PaymentVerifications crm={crm} openLead={openLead} />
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
