"use client";
import { useEffect, useState } from "react";
import { inr } from "../lib/store";
import { Btn, Modal, fmtPhone } from "./ui";

export function buildShotSrc(req) {
  const driveId = req?.driveUrl?.match(/\/d\/([a-zA-Z0-9_-]+)/)?.[1] || "";
  const raw = req?.screenshotUrl || "";
  if (raw && driveId)
    return `${raw}${raw.includes("?") ? "&" : "?"}driveId=${encodeURIComponent(driveId)}`;
  if (raw) return raw;
  return driveId
    ? `/api/payments/screenshot/shot.jpg?driveId=${encodeURIComponent(driveId)}`
    : "";
}

export default function PaymentDetailModal({
  detail,
  onClose,
  onOpenLead,
  onApprove,
  onReject,
  busy = false,
}) {
  const [imgErr, setImgErr] = useState(false);
  useEffect(() => {
    setImgErr(false);
  }, [detail]);

  if (!detail) return null;
  const { lead, req, lp0, status, utr, amount } = detail;
  const s = req?.scan || {};
  const stCls =
    status === "Approved"
      ? "success"
      : status === "Rejected"
        ? "danger"
        : "warning";
  const paidWhen = req?.createdAt || lp0?.at;
  const paidBy =
    s.payerName || req?.payerName || req?.payerEmail || lp0?.note || "-";
  const txId = s.txId || s.transactionId || "";
  const driveId = req?.driveUrl?.match(/\/d\/([a-zA-Z0-9_-]+)/)?.[1] || "";
  const shotSrc = buildShotSrc(req);
  const driveThumb = driveId
    ? `https://drive.google.com/thumbnail?id=${driveId}&sz=w1000`
    : "";

  const row = (label, val) => (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 10,
        paddingBottom: 4,
        borderBottom: "1px solid #e2e8f0",
        flexWrap: "wrap",
      }}
    >
      <span className="text-muted" style={{ flexShrink: 0 }}>
        {label}
      </span>
      <span
        className="text-end"
        style={{ wordBreak: "break-word", maxWidth: "100%" }}
      >
        {val}
      </span>
    </div>
  );

  return (
    <Modal
      title={`Payment Details — ${lead?.name || req?.payerName || "Client"}`}
      wide
      onClose={onClose}
    >
      <div className="crm-pay-grid">
        {/* LEFT: Payment Screenshot */}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div
            className="p-2 rounded border bg-white text-center"
            style={{
              flex: 1,
              minHeight: 220,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {shotSrc && !imgErr ? (
              <img
                src={shotSrc}
                alt="Payment Screenshot"
                className="img-fluid rounded"
                style={{ maxHeight: 360, width: "100%", objectFit: "contain" }}
                onError={(e) => {
                  if (driveThumb && e.currentTarget.dataset.fb !== "1") {
                    e.currentTarget.dataset.fb = "1";
                    e.currentTarget.src = driveThumb;
                  } else {
                    setImgErr(true);
                  }
                }}
              />
            ) : (
              <div className="text-muted small p-3">
                <i className="ti ti-photo-off d-block fs-24 mb-1" />
                Screenshot unavailable locally
              </div>
            )}
          </div>
          {req?.driveUrl && (
            <a
              href={req.driveUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-sm btn-outline-primary w-100"
            >
              <i className="ti ti-brand-google-drive me-1" />
              Open in Google Drive
            </a>
          )}
        </div>

        {/* RIGHT: All Payment Details */}
        <div
          className="p-2 p-sm-3 rounded bg-light border"
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          <div>
            <div className="d-flex align-items-center justify-content-between mb-2 pb-2 border-bottom">
              <div style={{ minWidth: 0 }}>
                <div className="fw-bold text-truncate">
                  {lead?.name || req?.payerName || "-"}
                </div>
                {lead?.phone && (
                  <small className="text-muted">{fmtPhone(lead.phone)}</small>
                )}
              </div>
              <div className="text-end flex-shrink-0 ms-2">
                <div className="fw-bold text-success fs-15">{inr(amount)}</div>
                <span className={`badge badge-soft-${stCls}`}>
                  {status || "Pending"}
                </span>
              </div>
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 5,
                fontSize: 12,
              }}
            >
              {row("UTR No.", <b>{utr || "-"}</b>)}
              {txId && txId !== utr && row("Transaction ID", <b>{txId}</b>)}
              {row(
                "Paid By (Client)",
                <b>
                  {paidBy}
                  {s.payerUpi ? ` (${s.payerUpi})` : ""}
                </b>,
              )}
              {req?.payerEmail && row("Email", <b>{req.payerEmail}</b>)}
              {row("Method / App", <b>{s.app || lp0?.method || "UPI"}</b>)}
              {s.payeeUpi && row("Paid To UPI (Admin)", <b>{s.payeeUpi}</b>)}
              {s.paidToUs === true &&
                row(
                  "AI Check",
                  <span className="badge badge-soft-success">
                    Our UPI Verified
                  </span>,
                )}
              {s.paidToUs === false &&
                row(
                  "AI Check",
                  <span className="badge badge-soft-danger">UPI Mismatch</span>,
                )}
              {row(
                "Date & Time",
                <b>
                  {paidWhen ? new Date(paidWhen).toLocaleString("en-IN") : "-"}
                </b>,
              )}
              {req?.reviewedBy &&
                row(
                  "Reviewed By",
                  <b>
                    {req.reviewedBy}
                    {req?.reviewedAt
                      ? ` · ${new Date(req.reviewedAt).toLocaleString("en-IN")}`
                      : ""}
                  </b>,
                )}
              {(req?.rejectReason || req?.reason) &&
                row(
                  "Rejection Reason",
                  <b className="text-danger">
                    {req.rejectReason || req.reason}
                  </b>,
                )}
              {s.summary && (
                <div className="text-muted pt-1" style={{ fontSize: 11.5 }}>
                  <i>{s.summary}</i>
                </div>
              )}
            </div>
          </div>

          {status === "Pending" && onApprove && onReject && (
            <div className="d-flex gap-2 flex-wrap pt-2 mt-2 border-top">
              <button
                type="button"
                className="btn btn-sm btn-success flex-grow-1"
                disabled={busy}
                onClick={onApprove}
              >
                {busy ? "Approving…" : "Approve & Send Invoice"}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline-danger"
                disabled={busy}
                onClick={onReject}
              >
                Reject
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="d-flex justify-content-end gap-2 pt-2 mt-3 border-top">
        {onOpenLead && lead?.id && (
          <Btn
            onClick={() => {
              const id = lead.id;
              onClose();
              onOpenLead(id);
            }}
          >
            Open Lead Detail
          </Btn>
        )}
        <Btn onClick={onClose}>Close</Btn>
      </div>
    </Modal>
  );
}
