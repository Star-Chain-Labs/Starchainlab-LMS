"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { inr, USE_API } from "../lib/store";
import { downloadDocPdf, waDocUrl } from "../lib/pdf";
import { UPI_ID, upiPayUrl, upiQrDataUrl } from "../lib/upi";
import { playNote } from "../lib/sound";
import { toast } from "../lib/toast";
import { Modal, computeDropdownPos, fmtPhone } from "./ui";
import { sendDocAuto } from "./Modals";
export default function DocPreview({ doc, lead, crm, onClose }) {
  const [mail, setMail] = useState(lead?.email || ""),
    [bz, setBz] = useState(false),
    [msg, setMsg] = useState(""),
    [err, setErr] = useState("");
  const [qr, setQr] = useState(""),
    [showPay, setShowPay] = useState(false),
    [pAmt, setPAmt] = useState(""),
    [pBy, setPBy] = useState(lead?.name || ""),
    [pUtr, setPUtr] = useState("");
  const [payDropOpen, setPayDropOpen] = useState(false);
  const [paySearch, setPaySearch] = useState("");
  const [payPos, setPayPos] = useState(null);
  const payDropRef = useRef(null);
  const payMenuRef = useRef(null);
  const payInputRef = useRef(null);
  const amt = Number(doc.amount || 0),
    wa = waDocUrl({ doc, lead }),
    isEst = doc.type === "Estimate";
  const pays = useMemo(
    () =>
      [...(crm?.payments || [])]
        .filter((p) => p.leadId === doc.leadId || p.documentId === doc.id)
        .sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0)),
    [crm?.payments, doc.leadId, doc.id],
  );
  const [selPayId, setSelPayId] = useState(() => pays[0]?.id || "all");
  const selPays = useMemo(
    () => (selPayId === "all" ? pays : pays.filter((p) => p.id === selPayId)),
    [pays, selPayId],
  );
  const paid = pays.reduce((s, p) => s + (+p.amount || 0), 0),
    left = Math.max(0, amt - paid);
  const filteredPays = useMemo(() => {
    const q = paySearch.trim().toLowerCase();
    if (!q) return pays;
    return pays.filter((p) =>
      `${p.amount || ""} ${p.method || ""} ${p.note || ""} ${p.at ? new Date(p.at).toLocaleString("en-IN") : ""}`
        .toLowerCase()
        .includes(q),
    );
  }, [pays, paySearch]);
  useEffect(() => {
    if (!payDropOpen) return;
    const upd = () => {
      const r = payDropRef.current?.getBoundingClientRect();
      if (r) setPayPos(computeDropdownPos(r, r.width, 290));
    };
    upd();
    setTimeout(() => payInputRef.current?.focus(), 20);
    const onDoc = (e) => {
      if (
        payDropRef.current?.contains(e.target) ||
        payMenuRef.current?.contains(e.target)
      )
        return;
      setPayDropOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setPayDropOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", upd);
    window.addEventListener("scroll", upd, true);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", upd);
      window.removeEventListener("scroll", upd, true);
    };
  }, [payDropOpen]);
  const needQr = (isEst || left > 0) && doc.status !== "Paid";
  const upiLink = upiPayUrl({ doc, lead, amount: left || amt });
  useEffect(() => {
    if (!needQr) {
      setQr("");
      return;
    }
    let live = true;
    (async () => {
      if (USE_API) {
        try {
          const r = await crm.api(`/documents/${doc.id}/qr`);
          if (live && r?.qrDataUrl && left === amt) {
            setQr(r.qrDataUrl);
            return;
          }
        } catch {}
      }
      const u = await upiQrDataUrl({
        doc,
        lead,
        amount: left || amt,
        width: 180,
      });
      if (live) setQr(u);
    })();
    return () => {
      live = false;
    };
  }, [needQr, doc.id, amt, left, lead?.name]);
  useEffect(() => {
    setPAmt(String(left || amt || ""));
  }, [left, amt]);
  const recordPay = (ev) => {
    ev.preventDefault();
    setErr("");
    setMsg("");
    const note = [
      pBy ? `Paid by ${pBy.trim()}` : "",
      pUtr ? `UTR: ${pUtr.trim()}` : "",
    ]
      .filter(Boolean)
      .join(" • ");
    if (
      crm?.addPayment?.({
        documentId: doc.id,
        amount: Number(pAmt || 0),
        method: "UPI",
        note,
      })
    ) {
      setPUtr("");
      setMsg(`UPI payment ${inr(pAmt)} recorded.`);
    }
  };
  const sendWaDirect = async () => {
    setBz(true);
    setErr("");
    setMsg("");
    try {
      await crm.flush?.();
      await crm.api(`/documents/${doc.id}/send`, {
        method: "POST",
        body: {
          channel: "whatsapp",
          ...(selPayId && selPayId !== "all" ? { paymentId: selPayId } : {}),
        },
      });
      playNote();
      toast.success(`${doc.type} PDF sent directly on WhatsApp!`);
      setMsg(`${doc.type} PDF sent directly on WhatsApp.`);
    } catch (x) {
      const m = x.msg || "WhatsApp Web send failed";
      setErr(m);
      toast.error(m);
    }
    setBz(false);
  };
  const sendBoth = async () => {
    const m = String(mail || lead?.email || "").trim();
    if (!m || !m.includes("@"))
      return setErr("Please enter client email below to send PDF via Email.");
    setBz(true);
    setErr("");
    setMsg("");
    try {
      const r = await sendDocAuto({
        doc,
        lead,
        email: m,
        crm,
        paymentId: selPayId !== "all" ? selPayId : "",
      });
      playNote();
      setMsg(
        `${doc.type} PDF sent to ${r?.to || m}${r?.waSent ? " & WhatsApp" : ""}.`,
      );
    } catch (x) {
      setErr(x.msg || "Failed to send email");
    }
    setBz(false);
  };
  return (
    <Modal
      title={`${doc.type} Preview — ${lead?.name || ""}`}
      wide
      onClose={onClose}
    >
      <div className="d-flex gap-2 flex-wrap mb-3">
        <button
          type="button"
          className="btn btn-sm btn-outline-light shadow"
          onClick={() =>
            downloadDocPdf({
              doc,
              lead,
              ownerName: lead?.owner,
              payments: selPays,
            })
          }
        >
          <i className="ti ti-download me-1" />
          Download PDF
        </button>
        {wa && USE_API && (
          <button
            type="button"
            className="btn btn-sm btn-outline-light shadow"
            disabled={bz}
            style={{
              border: "1px solid #16a34a",
              color: "#15803d",
              fontWeight: 600,
            }}
            onClick={sendWaDirect}
          >
            <i className="ti ti-brand-whatsapp me-1" />
            {bz ? "Sending…" : "Send WhatsApp PDF"}
          </button>
        )}
        {USE_API && (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={bz}
            onClick={sendBoth}
          >
            <i className="ti ti-mail me-1" />
            {bz ? "Sending…" : "Send Mail + WhatsApp"}
          </button>
        )}
        {doc.status !== "Draft" &&
          doc.status !== "Converted" &&
          left > 0 &&
          crm?.addPayment && (
            <button
              type="button"
              className="btn btn-sm btn-outline-light shadow"
              onClick={() => setShowPay((v) => !v)}
            >
              <i className="ti ti-cash me-1" />
              {showPay ? "Hide Payment Form" : "Record Payment"}
            </button>
          )}
      </div>
      {!isEst && pays.length > 0 && (
        <div ref={payDropRef} className="mb-3 position-relative">
          <label className="form-label small fw-semibold mb-1">
            Invoice Reference Payment (Recent → Oldest)
          </label>
          <button
            type="button"
            className="bg-white rounded-2 px-3 py-2"
            style={{
              width: "100%",
              minHeight: 38,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              border: "1px solid #94a3b8",
              cursor: "pointer",
              textAlign: "left",
            }}
            onClick={() => setPayDropOpen((o) => !o)}
          >
            <span
              className="text-truncate fw-semibold text-dark"
              style={{ fontSize: 13 }}
            >
              {selPayId === "all"
                ? `All Payments Combined (${pays.length} payment${pays.length > 1 ? "s" : ""} · ${inr(paid)})`
                : (() => {
                    const p = pays.find((x) => x.id === selPayId);
                    const u =
                      p?.note?.match(/UTR:\s*([A-Za-z0-9_-]+)/i)?.[1] || "";
                    return p
                      ? `${inr(p.amount)} · ${p.method}${u ? ` · UTR: ${u}` : ""} · ${new Date(p.at).toLocaleString("en-IN")}`
                      : "Select payment";
                  })()}
            </span>
            <span
              className="badge bg-light text-dark border flex-shrink-0"
              style={{ fontSize: 11 }}
            >
              <i className={`ti ti-chevron-${payDropOpen ? "up" : "down"}`} />
            </span>
          </button>
          {payDropOpen &&
            payPos &&
            (typeof document !== "undefined"
              ? createPortal(
                  <div
                    ref={payMenuRef}
                    className="bg-white border rounded-3"
                    style={{
                      position: "fixed",
                      left: payPos.left,
                      top: payPos.top,
                      bottom: payPos.bottom,
                      width: payPos.width,
                      zIndex: 10050,
                      overflow: "hidden",
                      boxShadow: "0 14px 32px rgba(15,23,42,0.24)",
                      borderColor: "#94a3b8",
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div
                      className="p-2 border-bottom"
                      style={{ background: "#f8fafc" }}
                    >
                      <div className="input-group input-group-sm">
                        <span className="input-group-text bg-white border-end-0">
                          <i className="ti ti-search text-muted" />
                        </span>
                        <input
                          ref={payInputRef}
                          type="text"
                          className="form-control border-start-0"
                          placeholder="Search by amount, UTR, method, date..."
                          value={paySearch}
                          onChange={(e) => setPaySearch(e.target.value)}
                        />
                        {paySearch && (
                          <button
                            type="button"
                            className="btn btn-outline-secondary"
                            onClick={() => setPaySearch("")}
                          >
                            <i className="ti ti-x" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div
                      style={{
                        maxHeight: Math.max(110, payPos.maxHeight - 48),
                        overflowY: "auto",
                      }}
                    >
                      <table
                        className="table table-sm table-hover mb-0"
                        style={{
                          fontSize: 12,
                          borderCollapse: "collapse",
                          width: "100%",
                        }}
                      >
                        <thead
                          style={{
                            position: "sticky",
                            top: 0,
                            background: "#f1f5f9",
                            zIndex: 1,
                          }}
                        >
                          <tr>
                            <th
                              className="py-2 px-3"
                              style={{
                                textAlign: "left",
                                borderBottom: "1px solid #cbd5e1",
                                color: "#475569",
                              }}
                            >
                              Amount
                            </th>
                            <th
                              className="py-2 px-3"
                              style={{
                                textAlign: "left",
                                borderBottom: "1px solid #cbd5e1",
                                borderLeft: "1px solid #e2e8f0",
                                color: "#475569",
                              }}
                            >
                              UTR / Note
                            </th>
                            <th
                              className="py-2 px-3"
                              style={{
                                textAlign: "left",
                                borderBottom: "1px solid #cbd5e1",
                                borderLeft: "1px solid #e2e8f0",
                                color: "#475569",
                              }}
                            >
                              Date &amp; Time
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {!filteredPays.length ? (
                            <tr>
                              <td
                                colSpan={3}
                                className="p-3 text-center text-muted small"
                              >
                                No matching payments found
                              </td>
                            </tr>
                          ) : (
                            filteredPays.map((p, idx) => {
                              const u =
                                p.note?.match(
                                  /UTR:\s*([A-Za-z0-9_-]+)/i,
                                )?.[1] || "";
                              const active = selPayId === p.id;
                              return (
                                <tr
                                  key={p.id}
                                  className={active ? "table-primary" : ""}
                                  style={{ cursor: "pointer" }}
                                  onClick={() => {
                                    setSelPayId(p.id);
                                    setPayDropOpen(false);
                                    setPaySearch("");
                                  }}
                                >
                                  <td
                                    className="py-2 px-3 fw-semibold text-success"
                                    style={{
                                      textAlign: "left",
                                      borderBottom: "1px solid #e2e8f0",
                                    }}
                                  >
                                    {inr(p.amount)}{" "}
                                    {idx === 0 && !paySearch && (
                                      <span className="badge badge-soft-primary ms-1">
                                        Recent
                                      </span>
                                    )}
                                  </td>
                                  <td
                                    className="py-2 px-3 text-muted"
                                    style={{
                                      textAlign: "left",
                                      borderBottom: "1px solid #e2e8f0",
                                      borderLeft: "1px solid #e2e8f0",
                                    }}
                                  >
                                    {u ? `UTR: ${u}` : p.note || p.method}
                                  </td>
                                  <td
                                    className="py-2 px-3 text-muted text-nowrap"
                                    style={{
                                      textAlign: "left",
                                      borderBottom: "1px solid #e2e8f0",
                                      borderLeft: "1px solid #e2e8f0",
                                    }}
                                  >
                                    {new Date(p.at).toLocaleString("en-IN")}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                          {!paySearch && (
                            <tr
                              className={
                                selPayId === "all" ? "table-primary" : ""
                              }
                              style={{ cursor: "pointer" }}
                              onClick={() => {
                                setSelPayId("all");
                                setPayDropOpen(false);
                              }}
                            >
                              <td
                                className="py-2 px-3 fw-semibold"
                                style={{
                                  textAlign: "left",
                                  borderBottom: "1px solid #e2e8f0",
                                }}
                              >
                                All ({inr(paid)})
                              </td>
                              <td
                                className="py-2 px-3 text-muted"
                                style={{
                                  textAlign: "left",
                                  borderBottom: "1px solid #e2e8f0",
                                  borderLeft: "1px solid #e2e8f0",
                                }}
                              >
                                All {pays.length} payment
                                {pays.length > 1 ? "s" : ""} combined
                              </td>
                              <td
                                className="py-2 px-3 text-muted"
                                style={{
                                  textAlign: "left",
                                  borderBottom: "1px solid #e2e8f0",
                                  borderLeft: "1px solid #e2e8f0",
                                }}
                              >
                                —
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>,
                  document.body,
                )
              : null)}
        </div>
      )}
      {showPay &&
        doc.status !== "Draft" &&
        doc.status !== "Converted" &&
        left > 0 &&
        crm?.addPayment && (
          <form
            onSubmit={(ev) => {
              recordPay(ev);
              setShowPay(false);
            }}
            className="mb-3 p-2 rounded border bg-light"
            style={{ fontSize: 12 }}
          >
            <b className="d-block mb-2">
              Record UPI Payment ({UPI_ID})
              {isEst ? " — Full payment auto-generates Paid Invoice" : ""}
            </b>
            <div className="row g-2 align-items-center">
              <div className="col-sm-3">
                <input
                  type="number"
                  min="1"
                  max={left}
                  className="form-control form-control-sm"
                  placeholder="Amount"
                  value={pAmt}
                  onChange={(e) => setPAmt(e.target.value)}
                  required
                />
              </div>
              <div className="col-sm-4">
                <input
                  type="text"
                  className="form-control form-control-sm"
                  placeholder="Payer Name"
                  value={pBy}
                  onChange={(e) => setPBy(e.target.value)}
                />
              </div>
              <div className="col-sm-3">
                <input
                  type="text"
                  className="form-control form-control-sm"
                  placeholder="UTR / Ref No."
                  value={pUtr}
                  onChange={(e) => setPUtr(e.target.value)}
                />
              </div>
              <div className="col-sm-2 d-grid">
                <button type="submit" className="btn btn-sm btn-primary">
                  Save
                </button>
              </div>
            </div>
          </form>
        )}
      {!lead?.email && USE_API && (
        <div className="alert alert-warning py-2 mb-2">
          <small className="d-block fw-semibold mb-1">
            <i className="ti ti-alert-triangle me-1" />
            Client email missing — enter email to send PDF:
          </small>
          <input
            type="email"
            className="form-control form-control-sm"
            placeholder="client@example.com"
            value={mail}
            onChange={(e) => setMail(e.target.value)}
          />
        </div>
      )}
      {err && <p className="text-danger fw-medium mb-2">{err}</p>}
      {msg && <div className="alert alert-success py-2 mb-2">{msg}</div>}
      <div
        className="border rounded overflow-hidden bg-white shadow-sm"
        style={{ fontSize: 12 }}
      >
        <div
          style={{
            background: "#2b2d30",
            color: "#fff",
            padding: "18px 20px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderBottom: "4px solid #f5b935",
          }}
        >
          <div className="d-flex align-items-center gap-2">
            <img
              src="/logo.png"
              alt="StarChain Labs"
              style={{
                height: 30,
                width: "auto",
                objectFit: "contain",
                background: "#fff",
                borderRadius: 6,
                padding: "3px 8px",
              }}
            />
          </div>
          <div className="text-end" style={{ fontSize: 10, color: "#d1d5db" }}>
            <div>
              <b style={{ color: "#f5b935" }}>Phone:</b> +91 84190 73042
            </div>
            <div>
              <b style={{ color: "#f5b935" }}>Web:</b> starchainlabs.com
            </div>
          </div>
        </div>
        <div style={{ padding: 18 }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: 12,
              marginBottom: 16,
            }}
          >
            <div>
              <div className="text-muted" style={{ fontSize: 10 }}>
                To:
              </div>
              <b style={{ fontSize: 14 }}>
                {String(lead?.name || "Client").toUpperCase()}
              </b>
              <div className="text-muted">{fmtPhone(lead?.phone)}</div>
              {(mail || lead?.email) && (
                <div className="text-muted">{mail || lead?.email}</div>
              )}
            </div>
            <div className="text-end">
              <div
                style={{
                  fontSize: 20,
                  fontWeight: 800,
                  color: "#2b2d30",
                  letterSpacing: 1,
                }}
              >
                {String(doc.type || "Estimate").toUpperCase()}
              </div>
              <div className="text-muted">No: {doc.id}</div>
              <div className="text-muted">Status: {doc.status}</div>
              <div className="text-muted">
                Date:{" "}
                {new Date(doc.at || Date.now()).toLocaleDateString("en-IN")}
              </div>
            </div>
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 88px 40px 94px",
              fontWeight: 700,
              fontSize: 10,
            }}
          >
            <div
              style={{
                background: "#f5b935",
                color: "#1f2020",
                padding: "7px 10px",
              }}
            >
              ITEM DESCRIPTION
            </div>
            <div
              style={{
                background: "#2b2d30",
                color: "#fff",
                padding: "7px 8px",
                textAlign: "right",
              }}
            >
              PRICE
            </div>
            <div
              style={{
                background: "#2b2d30",
                color: "#fff",
                padding: "7px 8px",
                textAlign: "right",
              }}
            >
              QTY
            </div>
            <div
              style={{
                background: "#2b2d30",
                color: "#fff",
                padding: "7px 10px",
                textAlign: "right",
              }}
            >
              TOTAL
            </div>
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 88px 40px 94px",
              background: "#f9fafb",
              padding: "10px 0",
              borderBottom: "1px solid #e5e7eb",
              alignItems: "center",
            }}
          >
            <div style={{ padding: "0 10px" }}>
              <b>
                {doc.type} — {lead?.name || "Client"}
              </b>
              <div className="text-muted" style={{ fontSize: 10 }}>
                CRM Services &amp; Consultation
              </div>
            </div>
            <div
              style={{
                padding: "0 8px",
                textAlign: "right",
                whiteSpace: "nowrap",
              }}
            >
              {inr(amt)}
            </div>
            <div style={{ padding: "0 8px", textAlign: "right" }}>1</div>
            <div
              style={{
                padding: "0 10px",
                textAlign: "right",
                fontWeight: 700,
                whiteSpace: "nowrap",
              }}
            >
              {inr(amt)}
            </div>
          </div>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-end",
              marginTop: 14,
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            {needQr ? (
              <div
                className="d-flex align-items-center gap-2"
                style={{ fontSize: 10, color: "#6b7280" }}
              >
                {qr && (
                  <div className="border rounded p-1 bg-white text-center">
                    <img
                      src={qr}
                      alt="UPI QR"
                      style={{ width: 84, height: 84, display: "block" }}
                    />
                  </div>
                )}
                <div>
                  <b style={{ color: "#1f2020" }}>SCAN &amp; PAY (UPI)</b>
                  <div className="fw-bold text-dark mt-1">{UPI_ID}</div>
                  <div>GPay • PhonePe • Paytm</div>
                  <div>Ref: {doc.id}</div>
                  <a
                    href={upiLink}
                    className="btn btn-sm btn-outline-light shadow mt-1 py-0 px-2"
                    style={{ fontSize: 10 }}
                  >
                    Pay via UPI App
                  </a>
                </div>
              </div>
            ) : (
              <div style={{ fontSize: 10, color: "#6b7280" }}>
                <b style={{ color: "#1f2020" }}>PAYMENT INFO</b>
                <div>UPI ID: {UPI_ID}</div>
                <div>Ref: {doc.id}</div>
              </div>
            )}
            <div style={{ minWidth: 180 }}>
              <div className="d-flex justify-content-between px-2 mb-1">
                <span>Sub Total</span>
                <b>{inr(amt)}</b>
              </div>
              {paid > 0 && (
                <div className="d-flex justify-content-between px-2 mb-1 text-success">
                  <span>Paid</span>
                  <b>-{inr(paid)}</b>
                </div>
              )}
              <div
                style={{
                  background: "#f5b935",
                  color: "#1f2020",
                  padding: "6px 10px",
                  fontWeight: 800,
                  display: "flex",
                  justifyContent: "space-between",
                }}
              >
                <span>{paid > 0 ? "BALANCE DUE" : "GRAND TOTAL"}</span>
                <span>{inr(left)}</span>
              </div>
            </div>
          </div>
          {pays.length > 0 && (
            <div
              className="mt-3 p-2 rounded border bg-light"
              style={{ fontSize: 11 }}
            >
              <b className="d-block mb-1">Payments Received ({pays.length})</b>
              {pays.map((p) => (
                <div
                  key={p.id}
                  className="d-flex justify-content-between border-top pt-1 mt-1"
                >
                  <span>
                    <b className="text-success">{inr(p.amount)}</b> • {p.method}{" "}
                    {p.note && <span className="text-muted">({p.note})</span>}
                  </span>
                  <span className="text-muted">
                    {new Date(p.at).toLocaleString("en-IN")}
                  </span>
                </div>
              ))}
            </div>
          )}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-end",
              marginTop: 18,
              paddingTop: 10,
              borderTop: "1px dashed #e5e7eb",
              fontSize: 10,
            }}
          >
            <div>
              <b>Thank you for your business!</b>
              <div className="text-muted">Valid for 15 days from issue.</div>
            </div>
            <div className="text-end">
              <b>{lead?.owner || "Authorized Signatory"}</b>
              <div className="text-muted">StarChain Labs</div>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
