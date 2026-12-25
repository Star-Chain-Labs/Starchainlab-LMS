"use client";
import { useState } from "react";
import { Modal, Field, Btn } from "./ui";
import { toast } from "../lib/toast";

const CATS = [
  { id: "upi", label: "UPI (Default)" },
  { id: "bep20", label: "BEP20 (Crypto/USDT)" },
  { id: "token", label: "Token" },
  { id: "other", label: "Other" },
];

const resizeQrImage = (file) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(new Error("Failed to read image"));
    r.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file"));
      img.onload = () => {
        const max = 420;
        const scale = Math.min(
          1,
          max / Math.max(img.width || max, img.height || max),
        );
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        c.getContext("2d").drawImage(img, 0, 0, w, h);
        resolve(c.toDataURL("image/png"));
      };
      img.src = r.result;
    };
    r.readAsDataURL(file);
  });

export default function AiQrModal({ config, onSave, onClose }) {
  const init = config || { enabled: false, qrs: [] };
  const [enabled, setEnabled] = useState(!!init.enabled);
  const [qrs, setQrs] = useState(() =>
    (Array.isArray(init.qrs) ? init.qrs : []).map((q, i) => ({
      ...q,
      priority: q.priority || i + 1,
    })),
  );
  const [saving, setSaving] = useState(false);

  const upd = (idx, patch) =>
    setQrs((prev) => prev.map((q, i) => (i === idx ? { ...q, ...patch } : q)));
  const setDefaultUpi = (idx) =>
    setQrs((prev) =>
      prev.map((q, i) =>
        q.category === "upi" ? { ...q, isDefault: i === idx } : q,
      ),
    );
  const move = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= qrs.length) return;
    const next = [...qrs];
    [next[idx], next[target]] = [next[target], next[idx]];
    setQrs(next.map((q, i) => ({ ...q, priority: i + 1 })));
  };
  const addQr = () => {
    setQrs((prev) => [
      ...prev,
      {
        id: `qr_${Date.now().toString(36)}`,
        label: `Payment QR ${prev.length + 1}`,
        category: "upi",
        priority: prev.length + 1,
        isDefault: !prev.some((q) => q.category === "upi" && q.isDefault),
        active: true,
        upiId: "",
        imageData: "",
        instructions: "",
      },
    ]);
  };
  const uploadImg = async (idx, file) => {
    if (!file) return;
    try {
      const dataUrl = await resizeQrImage(file);
      upd(idx, { imageData: dataUrl });
    } catch (e) {
      toast.error(e.message || "Could not load QR image");
    }
  };
  const save = async () => {
    setSaving(true);
    try {
      const clean = [...qrs]
        .sort((a, b) => (Number(a.priority) || 99) - (Number(b.priority) || 99))
        .map((q, i) => ({ ...q, priority: Number(q.priority) || i + 1 }));
      await onSave({ enabled, qrs: clean });
      onClose();
    } catch (e) {
      toast.error(e.msg || "Failed to save QR settings");
    }
    setSaving(false);
  };

  return (
    <Modal
      title="Set Payment QRs for AI & Leads"
      wide
      onClose={() => !saving && onClose()}
    >
      <div className="p-3 rounded bg-light border mb-3">
        <div
          className="form-check d-flex align-items-center gap-2 mb-1"
          style={{ paddingLeft: 0 }}
        >
          <input
            id="aiqr-en"
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            style={{
              width: 18,
              height: 18,
              accentColor: "#16a34a",
              cursor: "pointer",
            }}
          />
          <label
            className="fw-semibold mb-0"
            htmlFor="aiqr-en"
            style={{ cursor: "pointer" }}
          >
            Allow AI to send configured Payment QRs on WhatsApp
          </label>
        </div>
        <small className="text-muted d-block">
          When <b>OFF</b>, AI will <b>never</b> send any QR code — instead it
          generates a <b>Follow-up</b> and syncs it to <b>Google Calendar</b>.
          When <b>ON</b>, AI sends UPI by default (or BEP20/Token if asked), and
          auto-switches to the next priority QR if a client reports it is not
          working.
        </small>
      </div>

      <div className="d-flex justify-content-between align-items-center mb-2">
        <span className="fw-semibold small text-uppercase text-muted">
          Configured QRs ({qrs.length})
        </span>
        <button
          type="button"
          className="btn btn-sm btn-outline-primary"
          style={{ border: "1px solid #2563eb", color: "#2563eb" }}
          onClick={addQr}
        >
          <i className="ti ti-plus me-1" />
          Add QR
        </button>
      </div>

      <div
        className="d-flex flex-column gap-3 mb-3"
        style={{
          maxHeight: 440,
          overflowY: "auto",
          overflowX: "hidden",
          paddingRight: 2,
        }}
      >
        {!qrs.length && (
          <div className="text-center text-muted py-4 border rounded">
            No QRs configured yet. Click <b>Add QR</b> to add UPI, BEP20, or
            Token QR.
          </div>
        )}
        {qrs.map((q, idx) => (
          <div
            key={q.id || idx}
            className="border rounded-3 p-3 bg-white shadow-sm"
          >
            <div className="d-flex align-items-center justify-content-between gap-2 flex-wrap pb-2 mb-2 border-bottom">
              <div className="d-flex align-items-center gap-2 flex-wrap">
                <span className="badge badge-soft-dark">#{q.priority}</span>
                <span className="fw-semibold">{q.label || "Payment QR"}</span>
                <span className="badge badge-soft-info">
                  {String(q.category || "upi").toUpperCase()}
                </span>
                {q.category === "upi" && q.isDefault && (
                  <span className="badge badge-soft-success">Default UPI</span>
                )}
              </div>
              <div className="d-flex align-items-center gap-2 flex-wrap">
                <div className="btn-group btn-group-sm">
                  <button
                    type="button"
                    className="btn btn-outline-secondary py-0 px-2"
                    onClick={() => move(idx, -1)}
                    title="Move higher priority"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-secondary py-0 px-2"
                    onClick={() => move(idx, 1)}
                    title="Move lower priority"
                  >
                    ↓
                  </button>
                </div>
                {q.category === "upi" && (
                  <label
                    className="d-inline-flex align-items-center gap-1 small mb-0"
                    style={{ cursor: "pointer" }}
                  >
                    <input
                      type="radio"
                      name="defaultUpiQr"
                      checked={!!q.isDefault}
                      onChange={() => setDefaultUpi(idx)}
                    />{" "}
                    Default
                  </label>
                )}
                <label
                  className="d-inline-flex align-items-center gap-1 small mb-0"
                  style={{ cursor: "pointer" }}
                >
                  <input
                    type="checkbox"
                    checked={q.active !== false}
                    onChange={(e) => upd(idx, { active: e.target.checked })}
                  />{" "}
                  Active
                </label>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-danger py-0 px-2"
                  onClick={() =>
                    setQrs((prev) => prev.filter((_, i) => i !== idx))
                  }
                  title="Remove QR"
                >
                  <i className="ti ti-trash" />
                </button>
              </div>
            </div>

            <div
              className="d-grid gap-2"
              style={{
                gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
              }}
            >
              <Field l="Label">
                <input
                  className="form-control form-control-sm"
                  value={q.label}
                  onChange={(e) => upd(idx, { label: e.target.value })}
                  placeholder="e.g. Primary UPI"
                />
              </Field>
              <Field l="Type">
                <select
                  className="form-select form-select-sm"
                  value={q.category}
                  onChange={(e) => upd(idx, { category: e.target.value })}
                >
                  {CATS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field l="Priority">
                <input
                  type="number"
                  min={1}
                  max={99}
                  className="form-control form-control-sm"
                  value={q.priority}
                  onChange={(e) =>
                    upd(idx, { priority: Number(e.target.value) || 1 })
                  }
                />
              </Field>
              <Field
                l={
                  q.category === "upi"
                    ? "UPI ID (auto QR if no image)"
                    : "Wallet / Token Address"
                }
              >
                <input
                  className="form-control form-control-sm"
                  value={q.upiId}
                  onChange={(e) => upd(idx, { upiId: e.target.value })}
                  placeholder={
                    q.category === "upi" ? "name@upi" : "0x... address"
                  }
                />
              </Field>
              <Field l="Instructions / Caption (optional)">
                <input
                  className="form-control form-control-sm"
                  value={q.instructions}
                  onChange={(e) => upd(idx, { instructions: e.target.value })}
                  placeholder="e.g. Send UTR after payment"
                />
              </Field>
              <Field l="QR Image (optional)">
                <div className="d-flex align-items-center gap-2">
                  <label
                    className="btn btn-sm btn-outline-secondary mb-0"
                    style={{ whiteSpace: "nowrap" }}
                  >
                    <i className="ti ti-upload me-1" />
                    {q.imageData ? "Replace" : "Upload QR"}
                    <input
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={(e) => uploadImg(idx, e.target.files?.[0])}
                    />
                  </label>
                  {q.imageData && (
                    <>
                      <img
                        src={q.imageData}
                        alt={q.label}
                        width={34}
                        height={34}
                        className="rounded border flex-shrink-0"
                        style={{ objectFit: "cover" }}
                      />
                      <button
                        type="button"
                        className="btn btn-sm btn-link text-danger p-0"
                        onClick={() => upd(idx, { imageData: "" })}
                      >
                        Clear
                      </button>
                    </>
                  )}
                </div>
              </Field>
            </div>
          </div>
        ))}
      </div>

      <div className="d-flex justify-content-end gap-2 pt-2 border-top">
        <Btn onClick={onClose} disabled={saving}>
          Cancel
        </Btn>
        <button
          type="button"
          className="btn btn-primary"
          disabled={saving}
          onClick={save}
        >
          {saving ? "Saving…" : "Save QR Settings"}
        </button>
      </div>
    </Modal>
  );
}
