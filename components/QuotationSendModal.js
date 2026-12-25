"use client";
import { useState } from "react";
import { downloadQuotationPdf } from "../lib/quotation-pdf";
import { playNote } from "../lib/sound";
import { toast } from "../lib/toast";
import { Btn, Field, Modal } from "./ui";

export default function QuotationSendModal({
  quotation,
  lead,
  crm,
  onSent,
  onClose,
}) {
  const qTitle = quotation?.title || "Software Development Quotation";
  const qAmt = Number(quotation?.amount || 0);
  const slug =
    qTitle.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 40) || "Quotation";

  const [to, setTo] = useState(lead?.email || "");
  const [cc, setCc] = useState("");
  const [bcc, setBcc] = useState("");
  const [showCc, setShowCc] = useState(true);
  const [subject, setSubject] = useState(
    `Quotation: ${qTitle} — StarChain Labs`,
  );
  const [emailBody, setEmailBody] = useState(() =>
    [
      `Hello ${lead?.name || "Sir/Madam"},`,
      "",
      "Greetings from StarChain Labs!",
      `Please find attached our official proposal & quotation for "${qTitle}"${qAmt > 0 ? ` (Quotation Value: ₹${qAmt.toLocaleString("en-IN")})` : ""}.`,
      "",
      "We have outlined the complete scope of work, modules, deliverables, and commercial terms in the attached PDF. Please review it and let us know if you would like to schedule a quick call to discuss further.",
      "",
      "Warm regards,",
      "StarChain Labs",
      "Phone: +91 7974653513 | Email: info@starchainlabs.com",
      "Website: https://www.starchainlabs.com",
    ].join("\n"),
  );
  const [alsoWa, setAlsoWa] = useState(true);
  const [busy, setBusy] = useState(false);

  const send = async (e) => {
    e?.preventDefault?.();
    if (!to.trim() && !alsoWa)
      return toast.error("Enter recipient email or enable WhatsApp send");
    const channel =
      to.trim() && alsoWa ? "both" : to.trim() ? "email" : "whatsapp";
    setBusy(true);
    try {
      const r = await crm.api("/quotations", {
        method: "POST",
        body: {
          action: "send",
          id: quotation?.id || undefined,
          leadId: lead?.id || quotation?.leadId,
          title: qTitle,
          amount: qAmt,
          html: quotation?.html || "",
          plainText: quotation?.plainText || "",
          channel,
          to: to.trim(),
          cc: cc.trim(),
          bcc: bcc.trim(),
          subject: subject.trim(),
          emailBody: emailBody.trim(),
        },
      });
      playNote();
      const via = [
        r.emailed ? `Email (${r.emailedTo})` : "",
        r.waSent ? "WhatsApp PDF" : "",
      ]
        .filter(Boolean)
        .join(" & ");
      toast.success(`Quotation sent via ${via}!`);
      if (r.warnings?.length) toast.error(r.warnings.join(" | "));
      onSent?.(r);
      onClose();
    } catch (err) {
      toast.error(err?.msg || "Failed to send quotation");
    }
    setBusy(false);
  };

  return (
    <Modal
      title={`Compose & Send Quotation — ${lead?.name || "Client"}`}
      wide
      onClose={() => !busy && onClose()}
    >
      <form onSubmit={send}>
        <div className="d-flex justify-content-between align-items-center mb-2">
          <span className="badge badge-soft-primary">
            Gmail Compose + WhatsApp PDF
          </span>
          <button
            type="button"
            className="btn btn-sm btn-link p-0"
            onClick={() => setShowCc((v) => !v)}
          >
            {showCc ? "Hide Cc/Bcc" : "Show Cc/Bcc"}
          </button>
        </div>

        <div className="row g-2 mb-2">
          <div className="col-12">
            <Field l="To (Client Email)">
              <input
                type="email"
                className="form-control form-control-sm"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="client@example.com"
                required={alsoWa ? false : true}
              />
            </Field>
          </div>
          {showCc && (
            <>
              <div className="col-12 col-md-6">
                <Field l="Cc (optional)">
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    value={cc}
                    onChange={(e) => setCc(e.target.value)}
                    placeholder="cc1@example.com, cc2@example.com"
                  />
                </Field>
              </div>
              <div className="col-12 col-md-6">
                <Field l="Bcc (optional)">
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    value={bcc}
                    onChange={(e) => setBcc(e.target.value)}
                    placeholder="bcc@example.com"
                  />
                </Field>
              </div>
            </>
          )}
          <div className="col-12">
            <Field l="Subject">
              <input
                type="text"
                className="form-control form-control-sm"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                required
              />
            </Field>
          </div>
        </div>

        <Field l="Email Message">
          <textarea
            className="form-control form-control-sm"
            rows={7}
            value={emailBody}
            onChange={(e) => setEmailBody(e.target.value)}
          />
        </Field>

        <div className="p-2 rounded bg-light border d-flex align-items-center justify-content-between gap-2 flex-wrap mb-3">
          <div className="d-flex align-items-center gap-2">
            <span className="badge bg-danger text-white">PDF</span>
            <span className="small fw-semibold">{slug}.pdf</span>
            {qAmt > 0 && (
              <span className="badge badge-soft-success">
                ₹{qAmt.toLocaleString("en-IN")}
              </span>
            )}
          </div>
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            onClick={() =>
              downloadQuotationPdf({
                title: qTitle,
                amount: qAmt,
                leadName: lead?.name || "",
                html: quotation?.html || "",
                plainText: quotation?.plainText || "",
              })
            }
          >
            <i className="ti ti-download me-1" />
            Preview PDF
          </button>
        </div>

        <div
          className="p-2 rounded border mb-3"
          style={{ background: "#f0fdf4" }}
        >
          <label
            className="d-flex align-items-center gap-2 mb-0 small fw-medium"
            style={{ cursor: "pointer" }}
          >
            <input
              type="checkbox"
              checked={alsoWa}
              onChange={(e) => setAlsoWa(e.target.checked)}
              style={{ width: 17, height: 17, accentColor: "#16a34a" }}
            />
            <span>
              Also send Quotation PDF + template message directly on{" "}
              <b>WhatsApp Web</b> ({lead?.phone || "Lead number"})
            </span>
          </label>
        </div>

        <div className="d-flex justify-content-end gap-2">
          <Btn onClick={onClose} disabled={busy}>
            Cancel
          </Btn>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            <i className="ti ti-send me-1" />
            {busy
              ? "Sending…"
              : alsoWa && to.trim()
                ? "Send Email & WhatsApp PDF"
                : alsoWa
                  ? "Send WhatsApp PDF"
                  : "Send Email PDF"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
