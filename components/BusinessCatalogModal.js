"use client";
import { useEffect, useState } from "react";
import { csv } from "../lib/store";
import { toast } from "../lib/toast";
import { Modal, Field } from "./ui";

const EMPTY_ROW = () => ({
  product: "",
  category: "",
  price: "",
  unit: "",
  details: "",
});

export default function BusinessCatalogModal({ crm, onClose }) {
  const [company, setCompany] = useState("");
  const [work, setWork] = useState("");
  const [pitch, setPitch] = useState("");
  const [items, setItems] = useState([EMPTY_ROW()]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    crm
      .api("/settings")
      .then((s) => {
        if (!live) return;
        const c = s?.businessCatalog;
        if (c) {
          setCompany(c.company || "");
          setWork(c.work || "");
          setPitch(c.pitch || "");
          setItems(c.items?.length ? c.items : [EMPTY_ROW()]);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, []);

  const upd = (i, k, v) =>
    setItems((p) => p.map((r, idx) => (idx === i ? { ...r, [k]: v } : r)));
  const del = (i) =>
    setItems((p) =>
      p.length > 1 ? p.filter((_, idx) => idx !== i) : [EMPTY_ROW()],
    );
  const addRow = () => setItems((p) => [...p, EMPTY_ROW()]);

  const parseDelimited = (txt) => {
    const lines = String(txt || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) return [];
    const sep = lines[0].includes("\t") ? "\t" : ",";
    const splitLine = (line) => {
      if (sep === "\t") return line.split("\t").map((c) => c.trim());
      const out = [];
      let cur = "",
        q = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') q = !q;
        else if (ch === "," && !q) {
          out.push(cur.trim());
          cur = "";
        } else cur += ch;
      }
      out.push(cur.trim());
      return out;
    };
    const parsed = lines.map(splitLine).filter((cols) => cols.some(Boolean));
    const first = (parsed[0]?.[0] || "").toLowerCase();
    const startIdx =
      first.includes("product") ||
      first.includes("service") ||
      first.includes("name")
        ? 1
        : 0;
    return parsed.slice(startIdx).map((cols) => ({
      product: cols[0] || "",
      category: cols[1] || "",
      price: cols[2] || "",
      unit: cols[3] || "",
      details: cols[4] || "",
    }));
  };

  const onCsvFile = async (ev) => {
    const f = ev.target.files?.[0];
    if (!f) return;
    const rows = parseDelimited(await f.text());
    if (!rows.length) return toast.error("No valid rows found in CSV");
    setItems((p) => [
      ...p.filter((r) => r.product || r.category || r.price || r.details),
      ...rows,
    ]);
    toast.success(`Loaded ${rows.length} rows from CSV`);
  };

  const onPasteExcel = (ev) => {
    const txt = ev.clipboardData?.getData("text/plain") || "";
    if (!txt.includes("\t") && !txt.includes("\n")) return;
    const rows = parseDelimited(txt);
    if (rows.length) {
      ev.preventDefault();
      setItems((p) => [
        ...p.filter((r) => r.product || r.category || r.price || r.details),
        ...rows,
      ]);
      toast.success(`Pasted ${rows.length} Excel rows`);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const cleanItems = items.filter(
        (r) =>
          r.product.trim() ||
          r.category.trim() ||
          r.price.trim() ||
          r.details.trim(),
      );
      await crm.api("/settings", {
        method: "PUT",
        body: { businessCatalog: { company, work, pitch, items: cleanItems } },
      });
      toast.success("Business & Product Sheet saved for AI Calling");
      onClose();
    } catch (e) {
      toast.error(e.msg || "Failed to save catalog");
    }
    setSaving(false);
  };

  return (
    <Modal
      title="Business, Products & Pricing Sheet (Excel Form)"
      wide
      onClose={() => !saving && onClose()}
    >
      {loading ? (
        <div className="center py-4">
          <div className="spin" />
        </div>
      ) : (
        <>
          <div className="row g-2 mb-3">
            <div className="col-sm-4">
              <Field l="Company / Business Name">
                <input
                  className="form-control"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                />
              </Field>
            </div>
            <div className="col-sm-8">
              <Field l="What We Do (Kaam / Business Overview)">
                <input
                  className="form-control"
                  value={work}
                  onChange={(e) => setWork(e.target.value)}
                />
              </Field>
            </div>
            <div className="col-12">
              <Field l="AI Pitch / Offer / Delivery Rules">
                <input
                  className="form-control"
                  value={pitch}
                  onChange={(e) => setPitch(e.target.value)}
                />
              </Field>
            </div>
          </div>

          <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
            <small className="text-muted">
              Tip: Copy rows directly from Excel / Google Sheets and paste into
              any cell below.
            </small>
            <div className="d-flex gap-2">
              <label
                className="btn btn-sm btn-outline-light mb-0"
                style={{ cursor: "pointer" }}
              >
                <i className="ti ti-upload me-1" />
                Import CSV
                <input
                  type="file"
                  accept=".csv,.tsv,text/csv"
                  hidden
                  onChange={onCsvFile}
                />
              </label>
              <button
                type="button"
                className="btn btn-sm btn-outline-light"
                onClick={() =>
                  csv("business-catalog.csv", [
                    [
                      "Product / Service",
                      "Category / Kaam",
                      "Price",
                      "Unit",
                      "Details",
                    ],
                    ...items.map((r) => [
                      r.product,
                      r.category,
                      r.price,
                      r.unit,
                      r.details,
                    ]),
                  ])
                }
              >
                <i className="ti ti-download me-1" />
                Export CSV
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline-primary"
                onClick={addRow}
              >
                <i className="ti ti-plus me-1" />
                Add Row
              </button>
            </div>
          </div>

          <div
            className="table-responsive border rounded mb-3"
            style={{ maxHeight: 340, overflowY: "auto" }}
            onPaste={onPasteExcel}
          >
            <table
              className="table table-sm table-bordered mb-0 align-middle"
              style={{ minWidth: 820 }}
            >
              <thead
                className="table-light"
                style={{ position: "sticky", top: 0, zIndex: 1 }}
              >
                <tr>
                  <th style={{ width: 38 }}>#</th>
                  <th style={{ minWidth: 180 }}>Product / Service</th>
                  <th style={{ minWidth: 140 }}>Category / Kaam</th>
                  <th style={{ width: 120 }}>Price (₹)</th>
                  <th style={{ width: 110 }}>Unit</th>
                  <th style={{ minWidth: 220 }}>Details / Specs</th>
                  <th style={{ width: 42 }} />
                </tr>
              </thead>
              <tbody>
                {items.map((r, i) => (
                  <tr key={i}>
                    <td className="text-muted text-center">{i + 1}</td>
                    <td>
                      <input
                        className="form-control form-control-sm border-0"
                        value={r.product}
                        onChange={(e) => upd(i, "product", e.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        className="form-control form-control-sm border-0"
                        value={r.category}
                        onChange={(e) => upd(i, "category", e.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        className="form-control form-control-sm border-0"
                        value={r.price}
                        onChange={(e) => upd(i, "price", e.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        className="form-control form-control-sm border-0"
                        value={r.unit}
                        onChange={(e) => upd(i, "unit", e.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        className="form-control form-control-sm border-0"
                        value={r.details}
                        onChange={(e) => upd(i, "details", e.target.value)}
                      />
                    </td>
                    <td className="text-center">
                      <button
                        type="button"
                        className="btn btn-sm py-0 px-1 text-danger"
                        onClick={() => del(i)}
                        title="Remove row"
                      >
                        <i className="ti ti-trash" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="d-flex justify-content-end gap-2">
            <button
              type="button"
              className="btn btn-outline-light"
              disabled={saving}
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving}
              onClick={save}
            >
              <i className="ti ti-device-floppy me-1" />
              {saving ? "Saving…" : "Save Sheet for AI"}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
