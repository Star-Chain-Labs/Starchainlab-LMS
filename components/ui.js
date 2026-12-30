"use client";
import {
  Children,
  isValidElement,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { COUNTRIES } from "../lib/countries";
export const STG = {
  New: ["info", "rgb(13,202,240)"],
  "Not Connected": ["danger", "rgb(239,68,68)"],
  Contacted: ["warning", "rgb(247,185,36)"],
  Interested: ["primary", "rgb(228,31,7)"],
  Proposal: ["secondary", "rgb(123,75,214)"],
  Won: ["success", "rgb(25,157,91)"],
  Lost: ["danger", "rgb(100,100,100)"],
};
export const PRIO_META = {
  Cold: { cls: "info", color: "#0284c7", bg: "#e0f2fe", rowBg: "rgba(2,132,199,0.06)" },
  Warm: { cls: "warning", color: "#d97706", bg: "#fef3c7", rowBg: "rgba(217,119,6,0.08)" },
  Hot: { cls: "danger", color: "#ea580c", bg: "#ffedd5", rowBg: "rgba(234,88,12,0.09)" },
  "Very Hot": { cls: "danger", color: "#b91c1c", bg: "#fee2e2", rowBg: "rgba(185,28,28,0.11)" },
};
export function PriorityIcon({ p, color, size = 14 }) {
  const c = color || PRIO_META[p]?.color || "currentColor";
  if (p === "Cold")
    return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><path d="M12 2v20M2 12h20M4.93 4.93l14.14 14.14M19.07 4.93L4.93 19.07" /></svg>;
  if (p === "Warm")
    return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" /></svg>;
  if (p === "Hot")
    return <svg width={size} height={size} viewBox="0 0 24 24" fill={c} fillOpacity=".18" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><path d="M12 2c.5 3.5-2 5.5-2 8.5a4 4 0 0 0 8 0c0-2-1-3.5-2-5 2.5 1.5 4 4.2 4 7.2A8 8 0 1 1 4 12.7c0-3.5 2.2-6.5 5-8.2-.2 1.8.8 3.2 2 4-.2-2.2.3-4.5 1-6.5z" /></svg>;
  if (p === "Very Hot")
    return <svg width={size} height={size} viewBox="0 0 24 24" fill={c} stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><path d="M12 2c.5 3.5-2 5.5-2 8.5a4 4 0 0 0 8 0c0-2-1-3.5-2-5 2.5 1.5 4 4.2 4 7.2A8 8 0 1 1 4 12.7c0-3.5 2.2-6.5 5-8.2-.2 1.8.8 3.2 2 4-.2-2.2.3-4.5 1-6.5z" /></svg>;
  return null;
}
export function PriorityDropdown({ value = "", onChange, small = false, allowClear = true, placeholder = "Priority" }) {
  const [o, setO] = useState(false), [pos, setPos] = useState(null), wrap = useRef(null), drop = useRef(null);
  const opts = ["Cold", "Warm", "Hot", "Very Hot"];
  const m = PRIO_META[value];
  useEffect(() => {
    if (!o) return;
    const close = () => setO(false);
    const onK = (e) => { if (e.key === "Escape" || e.key === "Esc" || e.keyCode === 27) { e.stopPropagation(); setO(false); } };
    const onM = (e) => { if (wrap.current && !wrap.current.contains(e.target) && (!drop.current || !drop.current.contains(e.target))) setO(false); };
    document.addEventListener("keydown", onK, true); document.addEventListener("mousedown", onM); window.addEventListener("scroll", close, true); window.addEventListener("resize", close);
    return () => { document.removeEventListener("keydown", onK, true); document.removeEventListener("mousedown", onM); window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); };
  }, [o]);
  const toggle = (e) => {
    e?.stopPropagation();
    if (o) { setO(false); return; }
    if (wrap.current) {
      const r = wrap.current.getBoundingClientRect();
      setPos(computeDropdownPos(r, Math.max(156, r.width), allowClear ? 210 : 170));
    }
    setO(true);
  };
  const pick = (v, e) => { e?.stopPropagation(); onChange?.(v); setO(false); };
  return (
    <div ref={wrap} className="position-relative d-inline-block" style={{ width: small ? "auto" : "100%", flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
      <button type="button" className={"btn btn-outline-light d-flex align-items-center justify-content-between gap-2 " + (small ? "btn-sm py-1 px-2" : "w-100")} style={{ background: m ? m.bg : "#fff", color: m ? m.color : "#475569", borderColor: m ? m.color + "55" : "#cbd5e1", fontWeight: m ? 600 : 500, fontSize: small ? 12 : 13, whiteSpace: "nowrap", flexShrink: 0 }} onClick={toggle} aria-expanded={o} aria-label="Follow-up priority">
        <span className="d-inline-flex align-items-center gap-1" style={{ whiteSpace: "nowrap" }}>{m && <PriorityIcon p={value} color={m.color} size={small ? 13 : 14} />}{value || placeholder}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, transition: "transform .15s", transform: o ? "rotate(180deg)" : "none" }}><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {o && pos && typeof document !== "undefined" && createPortal(
        <div ref={drop} className="card crm-cc-drop" style={{ position: "fixed", left: pos.left, ...(pos.top != null ? { top: pos.top } : { bottom: pos.bottom }), width: pos.width, zIndex: 10060, margin: 0, border: "1px solid #cbd5e1", borderRadius: 10, boxShadow: "0 14px 32px rgba(15,23,42,0.14), 0 2px 6px rgba(15,23,42,0.06)" }} onClick={(e) => e.stopPropagation()}>
          <div className="crm-cc-list" style={{ display: "flex", flexDirection: "column", gap: 4, padding: 6 }}>
            {opts.map((p) => {
              const pm = PRIO_META[p], act = value === p;
              return <button key={p} type="button" className={"crm-cc-item" + (act ? " active" : "")} style={{ background: act ? pm.bg : pm.rowBg, color: pm.color, fontWeight: act ? 700 : 600, padding: "8px 12px", borderRadius: 7, border: act ? `1px solid ${pm.color}66` : "1px solid transparent" }} onClick={(e) => pick(p, e)}><span className="d-inline-flex align-items-center gap-2"><PriorityIcon p={p} color={pm.color} size={14} />{p}</span>{act && <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="flex-shrink-0"><path d="M20 6 9 17l-5-5" /></svg>}</button>;
            })}
            {allowClear && value && <button type="button" className="crm-cc-item text-muted border-top mt-1 pt-2" style={{ padding: "8px 12px", borderRadius: 7 }} onClick={(e) => pick("", e)}><span>Clear priority</span></button>}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
const DS = {
  Draft: "secondary",
  Sent: "info",
  Converted: "warning",
  Paid: "success",
  Estimate: "warning",
  Invoice: "info",
};
export const Badge = ({ s }) => (
  <span className={"badge badge-soft-" + (STG[s]?.[0] || DS[s] || "secondary")}>
    {s}
  </span>
);
const CL = ["info", "danger", "success", "warning", "primary"];
export const Avatar = ({ n = "" }) => {
  const c = CL[(n.charCodeAt(0) || 0) % 5];
  return (
    <span className={`avatar rounded-circle bg-soft-${c} flex-shrink-0 me-2`}>
      <span className={"avatar-title text-" + c}>
        {n.slice(0, 2).toUpperCase()}
      </span>
    </span>
  );
};
export function Modal({ title, onClose, wide, children }) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const k = (e) => {
      if (e.key === "Escape" || e.key === "Esc" || e.keyCode === 27) {
        e.preventDefault();
        onClose?.();
      }
    };
    document.addEventListener("keydown", k, true);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", k, true);
    };
  }, [onClose]);
  const el = (
    <div
      className="crm-ov"
      style={{ zIndex: 9999 }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="card crm-md mb-0"
        style={
          wide ? { maxWidth: "min(1020px, 95vw)", width: "100%" } : undefined
        }
        role="dialog"
        aria-label={title}
      >
        <div className="card-header d-flex justify-content-between align-items-center">
          <h5 className="mb-0">{title}</h5>
          <button
            className="btn btn-icon btn-sm btn-outline-light"
            onClick={onClose}
            aria-label="Close"
          >
            <i className="ti ti-x" />
          </button>
        </div>
        <div className="card-body">{children}</div>
      </div>
    </div>
  );
  return typeof document !== "undefined" ? createPortal(el, document.body) : el;
}
export const Empty = ({ t, children }) => (
  <div className="text-center text-muted" style={{ padding: "36px 24px" }}>
    <i className="ti ti-box fs-24 d-block" style={{ marginBottom: 10 }} />
    <p className="mb-2" style={{ marginBottom: 8 }}>{t}</p>
    {children}
  </div>
);
export const Field = ({ l, children }) => (
  <div className="mb-3">
    <label className="form-label">{l}</label>
    {children}
  </div>
);
export function FollowInput({ value, onChange, min, small = false }) {
  const s = String(value || "")
      .trim()
      .replace(" ", "T"),
    d = s.slice(0, 10),
    tm = s.includes("T") ? s.split("T")[1].slice(0, 5) : "";
  const cls = "form-control" + (small ? " form-control-sm" : "");
  return (
    <div className="d-flex gap-2 align-items-center flex-wrap">
      <input
        className={cls}
        style={{ flex: "1 1 135px", minWidth: 125 }}
        type="date"
        min={min}
        value={d}
        onChange={(e) => {
          const nd = e.target.value;
          onChange(nd ? (tm ? `${nd}T${tm}` : nd) : "");
        }}
      />
      <input
        className={cls}
        style={{ width: small ? 108 : 124 }}
        type="time"
        value={tm}
        disabled={!d}
        title="Follow-up time (IST)"
        aria-label="Follow-up time"
        onChange={(e) => {
          const nt = e.target.value;
          onChange(d ? (nt ? `${d}T${nt}` : d) : "");
        }}
      />
    </div>
  );
}
export const PageHead = ({ title, count, children }) => (
  <div className="d-flex align-items-center justify-content-between gap-2 mb-4 flex-wrap">
    <div>
      <h4 className="mb-1">
        {title}
        {count != null && (
          <span className="badge badge-soft-primary ms-2">{count}</span>
        )}
      </h4>
      <nav aria-label="breadcrumb">
        <ol className="breadcrumb mb-0 p-0">
          <li className="breadcrumb-item">Home</li>
          <li className="breadcrumb-item active">{title}</li>
        </ol>
      </nav>
    </div>
    {children ? <div className="crm-head-actions">{children}</div> : null}
  </div>
);
export const Btn = ({ i, children, ...p }) => (
  <button className="btn btn-outline-light shadow" {...p}>
    {i && <i className={"ti ti-" + i + " me-1"} />}
    {children}
  </button>
);
export const Pri = ({ i = "square-rounded-plus-filled", children, ...p }) => (
  <button className="btn btn-primary" {...p}>
    <i className={"ti ti-" + i + " me-1"} />
    {children}
  </button>
);
export const Search = ({ value, onChange, ph = "Search" }) => (
  <div className="input-icon input-icon-start position-relative">
    <span className="input-icon-addon text-dark">
      <i className="ti ti-search" />
    </span>
    <input
      className="form-control"
      placeholder={ph}
      value={value}
      onChange={onChange}
    />
  </div>
);
const flatRows = (nodes, out = []) => {
  Children.forEach(nodes, (n) => {
    if (Array.isArray(n)) flatRows(n, out);
    else if (isValidElement(n)) out.push(n);
  });
  return out;
};
const PRIO_SORT = { cold: 1, warm: 2, hot: 3, "very hot": 4 };
const cellText = (node) => {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(cellText).filter(Boolean).join(" ");
  if (isValidElement(node)) {
    if (typeof node.props?.s === "string" && node.props?.children == null) return node.props.s;
    if (typeof node.props?.value === "string" && node.props?.onChange) return node.props.value;
    if (String(node.props?.className || "").includes("avatar-title")) return "";
    return cellText(node.props?.children);
  }
  return "";
};
const parseSortVal = (raw) => {
  const s = String(raw || "").replace(/\s+/g, " ").trim();
  if (!s || s === "-" || s === "—" || /^not set$/i.test(s)) return { empty: true };
  const sl = s.toLowerCase();
  if (PRIO_SORT[sl]) return { kind: "num", val: PRIO_SORT[sl] };
  if (/^₹\s*-?[\d,]+(\.\d+)?/.test(s) || /^-?[\d,]+(\.\d+)?$/.test(s)) {
    const num = Number(s.replace(/[₹,\s]/g, "").match(/^-?\d+(\.\d+)?/)?.[0]);
    if (Number.isFinite(num)) return { kind: "num", val: num };
  }
  const isoM = s.match(/^(\d{4}-\d{2}-\d{2})(?:\s*[·T]\s*(\d{1,2}):(\d{2})(?:\s*(AM|PM))?)?/i);
  if (isoM) {
    let hh = Number(isoM[2] || 0);
    const mm = Number(isoM[3] || 0), ap = (isoM[4] || "").toUpperCase();
    if (ap === "PM" && hh < 12) hh += 12;
    if (ap === "AM" && hh === 12) hh = 0;
    const ts = Date.parse(`${isoM[1]}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00`);
    if (Number.isFinite(ts)) return { kind: "num", val: ts };
  }
  const dmyM = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
  if (dmyM) {
    const yr = dmyM[3].length === 2 ? `20${dmyM[3]}` : dmyM[3];
    const ts = Date.parse(`${yr}-${dmyM[2].padStart(2, "0")}-${dmyM[1].padStart(2, "0")}T00:00:00`);
    if (Number.isFinite(ts)) return { kind: "num", val: ts };
  }
  if (/[a-z]{3}/i.test(s) && /\d{4}/.test(s)) {
    const ts = Date.parse(s.replace("·", " "));
    if (Number.isFinite(ts)) return { kind: "num", val: ts };
  }
  return { kind: "str", val: s };
};
const cmpSortVal = (aRaw, bRaw, dir) => {
  const a = parseSortVal(aRaw), b = parseSortVal(bRaw);
  if (a.empty && b.empty) return 0;
  if (a.empty) return 1;
  if (b.empty) return -1;
  const mult = dir === "desc" ? -1 : 1;
  if (a.kind === "num" && b.kind === "num") return (a.val - b.val) * mult;
  return String(a.val).localeCompare(String(b.val), undefined, { numeric: true, sensitivity: "base" }) * mult;
};
export function DataTable({ head, children, renderCard: customCard }) {
  const [sortCol, setSortCol] = useState(null);
  const rawRows = flatRows(children),
    selI = head.findIndex((h) => /^select$/i.test(String(h))),
    actI = head.findIndex((h) => /^actions?$/i.test(String(h)));
  const titleI = head.findIndex((_, i) => i !== selI && i !== actI);
  const rows = useMemo(() => {
    if (!sortCol || sortCol.idx < 0 || sortCol.idx >= head.length) return rawRows;
    const { idx, dir } = sortCol;
    return [...rawRows].sort((ra, rb) => {
      const ca = Children.toArray(ra.props?.children)[idx];
      const cb = Children.toArray(rb.props?.children)[idx];
      return cmpSortVal(cellText(ca), cellText(cb), dir);
    });
  }, [rawRows, sortCol, head.length]);
  const toggleSort = (idx) => {
    setSortCol((cur) => {
      if (!cur || cur.idx !== idx) return { idx, dir: "asc" };
      if (cur.dir === "asc") return { idx, dir: "desc" };
      return null;
    });
  };
  const renderCard = (row, idx) => {
    if (customCard) return customCard(row, idx);
    const cells = Children.toArray(row.props?.children),
      onClk = row.props?.onClick;
    const selCell = selI >= 0 ? cells[selI] : null,
      actCell = actI >= 0 ? cells[actI] : null,
      titleCell = titleI >= 0 ? cells[titleI] : null;
    const rest = head
      .map((h, i) => ({ h, c: cells[i], i }))
      .filter(
        (x) => x.i !== selI && x.i !== actI && x.i !== titleI && x.c != null,
      );
    return (
      <div
        key={row.key || idx}
        className={
          "card crm-dt-card mb-0 border shadow-sm h-100" +
          (onClk ? " crm-click" : "")
        }
        onClick={onClk}
      >
        <div className="crm-dt-card-body">
          <div className="crm-dt-card-head">
            <div
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: 8,
                minWidth: 0,
                flex: 1,
              }}
            >
              {selCell && (
                <div
                  style={{ paddingTop: 2, flexShrink: 0 }}
                  onClick={(e) => e.stopPropagation()}
                >
                  {selCell.props?.children}
                </div>
              )}
              <div
                className="fw-semibold"
                style={{ minWidth: 0, flex: 1, wordBreak: "break-word" }}
              >
                {titleCell?.props?.children}
              </div>
            </div>
          </div>
          {rest.length > 0 && (
            <div className="crm-dt-card-rows">
              {rest.map((x) => (
                <div key={x.h} className="crm-dt-card-row">
                  <span className="text-muted" style={{ flexShrink: 0 }}>
                    {x.h}
                  </span>
                  <span
                    className="text-end"
                    style={{ minWidth: 0, wordBreak: "break-word" }}
                  >
                    {x.c?.props?.children}
                  </span>
                </div>
              ))}
            </div>
          )}
          {actCell && (
            <div
              className="crm-dt-card-foot"
              onClick={(e) => e.stopPropagation()}
            >
              {actCell.props?.children}
            </div>
          )}
        </div>
      </div>
    );
  };
  return (
    <>
      <div className="card crm-dt-desktop">
        <div className="card-body p-0">
          <div className="table-responsive table-nowrap custom-table">
            <div className="ant-table-wrapper css-1odpy5d">
              <div className="ant-table css-1odpy5d">
                <div className="ant-table-container">
                  <div className="ant-table-content">
                    <table style={{ tableLayout: "auto" }}>
                      <thead className="ant-table-thead">
                        <tr>
                          {head.map((h, idx) => {
                            const sortable = h && !/^select$/i.test(String(h)) && !/^actions?$/i.test(String(h));
                            const act = sortCol?.idx === idx ? sortCol.dir : null;
                            return (
                              <th
                                key={h || idx}
                                className="ant-table-cell"
                                scope="col"
                                onClick={sortable ? () => toggleSort(idx) : undefined}
                                style={sortable ? { cursor: "pointer", userSelect: "none" } : undefined}
                                title={sortable ? (act === "asc" ? "Sorted ascending (click for descending)" : act === "desc" ? "Sorted descending (click to reset)" : `Sort by ${h}`) : undefined}
                              >
                                <span className="d-inline-flex align-items-center gap-1">
                                  <span>{h}</span>
                                  {sortable && (
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={act ? "#2563eb" : "#94a3b8"} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, opacity: act ? 1 : 0.7 }}>
                                      <path d="m7 15 5 5 5-5" opacity={act === "asc" ? 0.25 : 1} />
                                      <path d="m7 9 5-5 5 5" opacity={act === "desc" ? 0.25 : 1} />
                                    </svg>
                                  )}
                                </span>
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody className="ant-table-tbody">{rows}</tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="crm-dt-tablet">
        {rows.map((r, i) => renderCard(r, i))}
      </div>
      <div className="crm-dt-mobile">
        {rows.map((r, i) => renderCard(r, i))}
      </div>
    </>
  );
}
export function LeadContextMenu({ menu, onClose, crm, openLead, onEdit, onEstimate, onQuote, onNote, onStage, onDelete }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!menu) return;
    const close = () => onClose?.();
    const onK = (e) => { if (e.key === "Escape" || e.key === "Esc" || e.keyCode === 27) { e.stopPropagation(); close(); } };
    const onM = (e) => { if (ref.current && !ref.current.contains(e.target)) close(); };
    document.addEventListener("keydown", onK, true); document.addEventListener("mousedown", onM); window.addEventListener("scroll", close, true); window.addEventListener("resize", close);
    return () => { document.removeEventListener("keydown", onK, true); document.removeEventListener("mousedown", onM); window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); };
  }, [menu, onClose]);
  if (!menu || typeof document === "undefined") return null;
  const { lead: l, x, y } = menu;
  const w = 238, h = 430;
  const left = Math.max(12, Math.min(x, window.innerWidth - w - 12));
  const top = Math.max(12, Math.min(y, window.innerHeight - h - 12));
  const d10 = String(l.phone || "").replace(/\D/g, "").slice(-10);
  const item = (icon, label, fn, cls = "") => (
    <button type="button" className={"crm-cc-item " + cls} onClick={(e) => { e.stopPropagation(); onClose?.(); fn?.(); }}>
      <span className="d-inline-flex align-items-center gap-2"><i className={"ti ti-" + icon} style={{ width: 15, textAlign: "center" }} />{label}</span>
    </button>
  );
  return createPortal(
    <div ref={ref} className="card crm-cc-drop" style={{ position: "fixed", left, top, width: w, zIndex: 10060, margin: 0 }} onClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}>
      <div className="px-3 py-2 border-bottom bg-light d-flex align-items-center justify-content-between gap-2">
        <div className="min-w-0"><div className="fw-semibold fs-13 text-truncate">{l.name}</div><small className="text-muted">{fmtPhone(l.phone)}</small></div>
      </div>
      <div className="crm-cc-list" style={{ maxHeight: "calc(100vh - 90px)", display: "flex", flexDirection: "column", gap: 2 }}>
        <button type="button" className="crm-cc-item" onClick={(e) => { e.stopPropagation(); onClose?.(); openLead?.(l.id); }}>
          <span className="d-inline-flex align-items-center gap-2"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>Open Lead Detail</span>
        </button>
        {item("phone-call", "Call Lead", () => { crm.startCall?.(l); window.location.href = `tel:+91${d10}`; }, "text-success")}
        {item("message-circle-2", "WhatsApp Chat", () => window.dispatchEvent(new CustomEvent("crm-open-wa", { detail: { phone: d10, name: l.name } })))}
        {onNote && item("note", "Add Call / Note", () => onNote(l))}
        {onStage && item("route", "Change Stage", () => onStage(l))}
        {onEdit && item("edit", "Edit Lead", () => onEdit(l))}
        {onEstimate && item("file-report", "Create / Edit Estimate", () => onEstimate(l))}
        {onQuote && item("file-text", "Send Quotation", () => onQuote(l))}
        <div className="border-top my-1 pt-2 px-2 pb-1">
          <div className="fs-11 text-muted fw-semibold mb-2">Priority</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 6 }}>
            {["Cold", "Warm", "Hot", "Very Hot"].map((p) => {
              const pm = PRIO_META[p], act = l.followPriority === p;
              return <button key={p} type="button" className="btn btn-sm py-1 px-2 d-inline-flex align-items-center justify-content-center gap-1" style={{ fontSize: 11.5, background: act ? pm.color : pm.bg, color: act ? "#fff" : pm.color, border: `1px solid ${pm.color}55`, fontWeight: 600, borderRadius: 6 }} onClick={(e) => { e.stopPropagation(); crm.updateLead?.(l.id, { followPriority: act ? "" : p }); onClose?.(); }}><PriorityIcon p={p} color={act ? "#fff" : pm.color} size={12} />{p}</button>;
            })}
          </div>
        </div>
        {onDelete && <div className="border-top mt-1 pt-1">{item("trash", "Delete Lead", () => onDelete(l), "text-danger")}</div>}
      </div>
    </div>,
    document.body
  );
}
export const Tr = ({
  children,
  onClick,
  onContextMenu,
  style,
  draggable,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDragLeave,
  onDrop,
}) => (
  <tr
    className={
      "ant-table-row ant-table-row-level-0" + (onClick ? " crm-click" : "")
    }
    style={style}
    onClick={onClick}
    onContextMenu={onContextMenu}
    draggable={draggable}
    onDragStart={onDragStart}
    onDragEnd={onDragEnd}
    onDragOver={onDragOver}
    onDragLeave={onDragLeave}
    onDrop={onDrop}
  >
    {children}
  </tr>
);
export function RowContextMenu({ menu, onClose }) {
  useEffect(() => {
    if (!menu) return;
    const close = () => onClose?.();
    const onKey = (e) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu, onClose]);
  if (!menu || !menu.items?.length) return null;
  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const menuW = 205,
    menuH = menu.items.length * 38 + 14;
  const left =
    menu.x + menuW > vw - 8 ? Math.max(8, menu.x - menuW) : Math.max(8, menu.x);
  const top =
    menu.y + menuH > vh - 8 ? Math.max(8, menu.y - menuH) : Math.max(8, menu.y);
  const el = (
    <div
      className="bg-white border rounded-3 py-1"
      style={{
        position: "fixed",
        left,
        top,
        minWidth: 195,
        zIndex: 10050,
        boxShadow: "0 12px 30px rgba(15,23,42,0.18)",
        borderColor: "#cbd5e1",
      }}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {menu.items.map((it, idx) => (
        <button
          key={idx}
          type="button"
          onClick={() => {
            onClose?.();
            it.onClick?.();
          }}
          className={`border-0 bg-transparent px-3 py-2 w-100 ${it.danger ? "text-danger" : "text-dark"}`}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            width: "100%",
            textAlign: "left",
            fontSize: 13,
            cursor: "pointer",
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = it.danger
              ? "#fef2f2"
              : "#f1f5f9";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = "transparent";
          }}
        >
          {it.icon && (
            <i className={`ti ti-${it.icon}`} style={{ fontSize: 15 }} />
          )}
          <span className="fw-medium">{it.label}</span>
        </button>
      ))}
    </div>
  );
  return typeof document !== "undefined" ? createPortal(el, document.body) : el;
}
export const Td = ({ children, wrap, className = "" }) => (
  <td
    className={"ant-table-cell " + className}
    style={wrap ? { whiteSpace: "normal", minWidth: 220 } : undefined}
  >
    {children}
  </td>
);
export const Lnk = ({ onClick, children }) => (
  <a
    href="#"
    className="fw-medium"
    onClick={(e) => {
      e.preventDefault();
      e.stopPropagation();
      onClick();
    }}
  >
    {children}
  </a>
);
const CODES = [...new Set(COUNTRIES.map((c) => c[0]))].sort(
  (a, b) => b.length - a.length,
);
const splitPhone = (v) => {
  const s = String(v || "").trim(),
    m = CODES.find((c) => s.startsWith(c));
  let d = (m ? s.slice(m.length) : s).replace(/\D/g, "");
  if (!m && d.length > 10 && d.startsWith("91")) d = d.slice(2);
  else if (!m && d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return [m || "+91", d.slice(0, 10)];
};
export const fmtPhone = (v) => {
  const s = String(v || "").trim();
  if (!s) return "—";
  const [c, d] = splitPhone(s);
  if (!d) return s;
  const f = d.length > 5 ? d.slice(0, 5) + " " + d.slice(5) : d;
  return `${c} ${f}`;
};
export function PhoneInput({
  value = "",
  onChange,
  placeholder = "98260 00001",
}) {
  const [cc, dig] = splitPhone(value),
    [o, setO] = useState(false),
    [q, setQ] = useState(""),
    [hi, setHi] = useState(0),
    [pos, setPos] = useState(null),
    wrap = useRef(null),
    drop = useRef(null),
    inp = useRef(null);
  const cur = COUNTRIES.find((c) => c[0] === cc) || COUNTRIES[0];
  const fmt = (d) =>
    d.length > 5 ? d.slice(0, 5) + " " + d.slice(5, 10) : d.slice(0, 10);
  const emit = (c, d) => onChange?.(d ? `${c} ${fmt(d)}` : "");
  const onNum = (e) => {
    let d = e.target.value.replace(/\D/g, "");
    if (d.length > 10 && d.startsWith(cc.slice(1))) d = d.slice(cc.length - 1);
    else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
    emit(cc, d.slice(0, 10));
  };
  useEffect(() => {
    if (!o) return;
    const upd = () => {
      if (!wrap.current) return;
      const r = wrap.current.getBoundingClientRect();
      setPos(computeDropdownPos(r, 280, 260));
    };
    upd();
    const onK = (e) => {
      if (e.key === "Escape" || e.key === "Esc" || e.keyCode === 27) {
        e.stopPropagation();
        setO(false);
      }
    };
    const onM = (e) => {
      if (
        wrap.current &&
        !wrap.current.contains(e.target) &&
        (!drop.current || !drop.current.contains(e.target))
      )
        setO(false);
    };
    document.addEventListener("keydown", onK, true);
    document.addEventListener("mousedown", onM);
    window.addEventListener("resize", upd);
    window.addEventListener("scroll", upd, true);
    return () => {
      document.removeEventListener("keydown", onK, true);
      document.removeEventListener("mousedown", onM);
      window.removeEventListener("resize", upd);
      window.removeEventListener("scroll", upd, true);
    };
  }, [o]);
  const toggle = () => {
    if (o) {
      setO(false);
      return;
    }
    if (wrap.current)
      setPos(
        computeDropdownPos(wrap.current.getBoundingClientRect(), 280, 260),
      );
    setQ("");
    setHi(0);
    setO(true);
  };
  const ql = q.trim().toLowerCase(),
    list = ql
      ? COUNTRIES.filter(
          ([c, iso, name]) =>
            c.includes(ql) ||
            iso.toLowerCase().includes(ql) ||
            name.toLowerCase().includes(ql),
        )
      : COUNTRIES;
  const pick = (c) => {
    emit(c, dig);
    setO(false);
    setTimeout(() => inp.current?.focus(), 0);
  };
  const onSearchKey = (e) => {
    if (!list.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHi((i) => (i + 1) % list.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHi((i) => (i - 1 + list.length) % list.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick((list[hi] || list[0])[0]);
    }
  };
  return (
    <div ref={wrap} className="crm-phone-group">
      <button
        type="button"
        className="btn btn-outline-light crm-cc-btn"
        onClick={toggle}
        aria-label="Country code"
        aria-expanded={o}
      >
        <span className="fw-semibold">{cur[1]}</span>
        <span>{cc}</span>
        <i
          className={
            "ti ti-chevron-" + (o ? "up" : "down") + " fs-12 text-muted"
          }
        />
      </button>
      <input
        ref={inp}
        type="tel"
        inputMode="numeric"
        className="form-control crm-phone-inp"
        placeholder={placeholder}
        value={fmt(dig)}
        onChange={onNum}
      />
      {o &&
        pos &&
        (typeof document !== "undefined"
          ? createPortal(
              <div
                ref={drop}
                className="card crm-cc-drop"
                style={{
                  position: "fixed",
                  left: pos.left,
                  top: pos.top,
                  bottom: pos.bottom,
                  width: pos.width,
                  zIndex: 10050,
                }}
              >
                <div className="p-2 border-bottom">
                  <div className="input-icon input-icon-start position-relative">
                    <span className="input-icon-addon text-muted">
                      <i className="ti ti-search" />
                    </span>
                    <input
                      type="search"
                      className="form-control form-control-sm"
                      placeholder="Search country or +code…"
                      value={q}
                      onChange={(e) => {
                        setQ(e.target.value);
                        setHi(0);
                      }}
                      onKeyDown={onSearchKey}
                      autoFocus
                    />
                  </div>
                </div>
                <div
                  className="crm-cc-list"
                  style={{
                    maxHeight: Math.max(110, pos.maxHeight - 48),
                    overflowY: "auto",
                  }}
                >
                  {list.length ? (
                    list.map(([c, iso, name], idx) => (
                      <button
                        key={iso + c}
                        type="button"
                        className={
                          "crm-cc-item" +
                          (idx === hi || (c === cc && iso === cur[1])
                            ? " active"
                            : "")
                        }
                        onClick={() => pick(c)}
                      >
                        <span className="text-truncate">
                          <b className="me-2">{iso}</b>
                          {name}
                        </span>
                        <span className="text-muted fw-medium flex-shrink-0">
                          {c}
                        </span>
                      </button>
                    ))
                  ) : (
                    <div className="text-muted text-center p-3 fs-13">
                      No country found
                    </div>
                  )}
                </div>
              </div>,
              document.body,
            )
          : null)}
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="crm-skel-wrap" aria-busy="true" aria-label="Loading">
      <div className="d-flex justify-content-between align-items-center mb-3">
        <div className="crm-skel" style={{ width: 180, height: 26 }} />
        <div className="d-flex gap-2">
          <div className="crm-skel" style={{ width: 90, height: 34 }} />
          <div className="crm-skel" style={{ width: 110, height: 34 }} />
        </div>
      </div>
      <div className="stat-grid">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="card mb-0">
            <div className="card-body">
              <div
                className="crm-skel mb-2"
                style={{ width: "55%", height: 14 }}
              />
              <div className="crm-skel" style={{ width: "40%", height: 24 }} />
            </div>
          </div>
        ))}
      </div>
      <div className="card mt-3">
        <div className="card-body">
          {[1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="crm-skel mb-2"
              style={{ width: "100%", height: 34 }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export function PaginationBar({
  page,
  totalPages,
  total,
  pageSize,
  onPage,
  onPageSize,
}) {
  if (!total) return null;
  const start = (page - 1) * pageSize + 1,
    end = Math.min(total, page * pageSize);
  return (
    <div
      className="d-flex justify-content-between align-items-center flex-wrap gap-2 px-3 py-2 border-top"
      style={{ background: "#f8fafc" }}
    >
      <small className="text-muted">
        Showing <b>{start}</b>–<b>{end}</b> of <b>{total}</b>
      </small>
      <div className="d-flex align-items-center gap-2">
        {onPageSize && (
          <DynamicSelect
            sm
            ariaLabel="Rows per page"
            value={String(pageSize)}
            onChange={(v) => onPageSize(+v)}
            options={[...new Set([10, 20, 50, 100, pageSize].filter(Boolean))]
              .sort((a, b) => a - b)
              .map((n) => ({ value: String(n), label: `${n} / page` }))}
          />
        )}
        {totalPages > 1 && (
          <div className="btn-group btn-group-sm">
            <button
              type="button"
              className="btn btn-outline-light"
              disabled={page <= 1}
              onClick={() => onPage(page - 1)}
            >
              Prev
            </button>
            <span className="btn btn-outline-light disabled">
              {page} / {totalPages}
            </span>
            <button
              type="button"
              className="btn btn-outline-light"
              disabled={page >= totalPages}
              onClick={() => onPage(page + 1)}
            >
              Next
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function computeDropdownPos(rect, desiredW = 460, maxH = 300) {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const width = Math.min(
    Math.max(desiredW, rect.width),
    Math.max(220, vw - 16),
  );
  const left = Math.max(8, Math.min(rect.left, vw - width - 8));
  const spaceBelow = vh - rect.bottom - 10;
  const spaceAbove = rect.top - 10;
  const flipUp = spaceBelow < 220 && spaceAbove > spaceBelow;
  const maxHeight = Math.max(
    140,
    Math.min(maxH, flipUp ? spaceAbove : spaceBelow),
  );
  return flipUp
    ? { left, bottom: vh - rect.top + 6, width, maxHeight }
    : { left, top: rect.bottom + 6, width, maxHeight };
}

export function SearchableLeadSelect({ leads, value, onChange }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [pos, setPos] = useState(null);
  const wrapRef = useRef(null);
  const menuRef = useRef(null);
  const inputRef = useRef(null);
  const selected = (leads || []).find((l) => l.id === value);
  useEffect(() => {
    if (!open) return;
    const upd = () => {
      const r = wrapRef.current?.getBoundingClientRect();
      if (r) setPos(computeDropdownPos(r, 460, 295));
    };
    upd();
    setTimeout(() => inputRef.current?.focus(), 20);
    const onDoc = (e) => {
      if (
        wrapRef.current?.contains(e.target) ||
        menuRef.current?.contains(e.target)
      )
        return;
      setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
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
  }, [open]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = leads || [];
    if (!q) return list.slice(0, 80);
    return list
      .filter((l) =>
        `${l.name || ""} ${l.phone || ""} ${l.email || ""}`
          .toLowerCase()
          .includes(q),
      )
      .slice(0, 80);
  }, [leads, search]);
  const menu =
    open && pos ? (
      <div
        ref={menuRef}
        className="bg-white border rounded-3"
        style={{
          position: "fixed",
          left: pos.left,
          top: pos.top,
          bottom: pos.bottom,
          width: pos.width,
          zIndex: 10050,
          overflow: "hidden",
          boxShadow: "0 14px 32px rgba(15,23,42,0.22)",
          borderColor: "#94a3b8",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-2 border-bottom" style={{ background: "#f8fafc" }}>
          <div className="input-group input-group-sm">
            <span className="input-group-text bg-white border-end-0">
              <i className="ti ti-search text-muted" />
            </span>
            <input
              ref={inputRef}
              type="text"
              className="form-control border-start-0"
              placeholder="Search lead by name, phone, email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button
                type="button"
                className="btn btn-outline-secondary"
                onClick={() => setSearch("")}
              >
                <i className="ti ti-x" />
              </button>
            )}
          </div>
        </div>
        <div
          style={{
            maxHeight: Math.max(110, pos.maxHeight - 48),
            overflowY: "auto",
          }}
        >
          {!filtered.length ? (
            <div className="p-3 text-center text-muted small">
              No matching leads found
            </div>
          ) : (
            <table
              className="table table-sm table-hover mb-0"
              style={{
                tableLayout: "fixed",
                borderCollapse: "collapse",
                width: "100%",
                fontSize: 12,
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
                    className="py-1 px-2 fw-semibold text-muted"
                    style={{
                      textAlign: "left",
                      width: "40%",
                      borderBottom: "1px solid #cbd5e1",
                    }}
                  >
                    Lead Name
                  </th>
                  <th
                    className="py-1 px-2 fw-semibold text-muted"
                    style={{
                      textAlign: "left",
                      width: "26%",
                      borderLeft: "1px solid #cbd5e1",
                      borderBottom: "1px solid #cbd5e1",
                    }}
                  >
                    Phone
                  </th>
                  <th
                    className="py-1 px-2 fw-semibold text-muted"
                    style={{
                      textAlign: "left",
                      width: "34%",
                      borderLeft: "1px solid #cbd5e1",
                      borderBottom: "1px solid #cbd5e1",
                    }}
                  >
                    Email
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((l) => {
                  const active = l.id === value;
                  return (
                    <tr
                      key={l.id}
                      onClick={() => {
                        onChange(l.id);
                        setOpen(false);
                        setSearch("");
                      }}
                      className={active ? "table-primary" : ""}
                      style={{ cursor: "pointer" }}
                    >
                      <td
                        className="py-2 px-2 fw-semibold text-truncate"
                        style={{
                          textAlign: "left",
                          borderBottom: "1px solid #e2e8f0",
                        }}
                        title={l.name || "Unnamed Lead"}
                      >
                        {active && (
                          <i className="ti ti-check text-primary me-1" />
                        )}
                        {l.name || "Unnamed Lead"}
                      </td>
                      <td
                        className="py-2 px-2 text-muted text-truncate"
                        style={{
                          textAlign: "left",
                          borderLeft: "1px solid #cbd5e1",
                          borderBottom: "1px solid #e2e8f0",
                        }}
                        title={l.phone || ""}
                      >
                        {l.phone || "—"}
                      </td>
                      <td
                        className="py-2 px-2 text-muted text-truncate"
                        style={{
                          textAlign: "left",
                          borderLeft: "1px solid #cbd5e1",
                          borderBottom: "1px solid #e2e8f0",
                        }}
                        title={l.email || ""}
                      >
                        {l.email || "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    ) : null;
  return (
    <div ref={wrapRef} className="position-relative">
      <button
        type="button"
        className="form-control form-control-sm d-flex align-items-center justify-content-between text-start bg-white"
        style={{ minHeight: 34, cursor: "pointer" }}
        onClick={() => setOpen((o) => !o)}
      >
        <span
          className={`text-truncate ${selected ? "fw-semibold text-dark" : "text-muted"}`}
        >
          {selected
            ? `${selected.name}${selected.phone ? ` (${selected.phone})` : ""}`
            : "— Choose Lead —"}
        </span>
        <span className="d-inline-flex align-items-center gap-1 ms-2 flex-shrink-0">
          {selected && (
            <i
              className="ti ti-x text-muted"
              title="Clear selection"
              onClick={(e) => {
                e.stopPropagation();
                onChange("");
                setOpen(false);
              }}
            />
          )}
          <i className={`ti ti-chevron-${open ? "up" : "down"} text-muted`} />
        </span>
      </button>
      {menu &&
        (typeof document !== "undefined"
          ? createPortal(menu, document.body)
          : menu)}
    </div>
  );
}

export function DynamicSelect({
  value,
  onChange,
  options = [],
  placeholder = "Select…",
  searchable = false,
  sm = false,
  className = "",
  style,
  ariaLabel,
  disabled = false,
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [pos, setPos] = useState(null);
  const wrapRef = useRef(null);
  const menuRef = useRef(null);
  const inputRef = useRef(null);
  const norm = (options || []).map((o) =>
    typeof o === "string"
      ? { value: o, label: o }
      : { value: o.value, label: o.label ?? String(o.value) },
  );
  const selected = norm.find((o) => String(o.value) === String(value));
  useEffect(() => {
    if (!open) return;
    const upd = () => {
      const r = wrapRef.current?.getBoundingClientRect();
      if (r) {
        const maxLen = norm.reduce((m, o) => Math.max(m, String(o.label || "").length), 0);
        const estW = Math.min(360, Math.max(200, r.width, maxLen * 7.6 + 52));
        setPos(computeDropdownPos(r, estW, 280));
      }
    };
    upd();
    if (searchable) setTimeout(() => inputRef.current?.focus(), 20);
    const onDoc = (e) => {
      if (
        !wrapRef.current?.contains(e.target) &&
        !menuRef.current?.contains(e.target)
      )
        setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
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
  }, [open, searchable]);
  const q = search.trim().toLowerCase();
  const list = q
    ? norm.filter((o) => String(o.label).toLowerCase().includes(q))
    : norm;
  const menu =
    open && pos ? (
      <div
        ref={menuRef}
        onClick={(e) => e.stopPropagation()}
        style={{
          position: "fixed",
          left: pos.left,
          ...(pos.top != null ? { top: pos.top } : { bottom: pos.bottom }),
          minWidth: pos.width,
          maxWidth: "calc(100vw - 24px)",
          zIndex: 10060,
          background: "#fff",
          border: "1px solid #cbd5e1",
          borderRadius: 10,
          boxShadow: "0 14px 32px rgba(15,23,42,0.14), 0 2px 6px rgba(15,23,42,0.06)",
          overflow: "hidden",
        }}
      >
        {searchable && (
          <div className="p-2 border-bottom bg-light">
            <input
              ref={inputRef}
              type="search"
              className="form-control form-control-sm"
              placeholder="Search…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        )}
        <div
          style={{
            maxHeight: pos.maxHeight - (searchable ? 44 : 0),
            overflowY: "auto",
            padding: 6,
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
          {list.length ? (
            list.map((o) => {
              const act = String(o.value) === String(value);
              return (
                <button
                  key={String(o.value)}
                  type="button"
                  className="w-100 text-start d-flex align-items-center justify-content-between gap-2"
                  style={{
                    fontSize: 13,
                    lineHeight: 1.35,
                    textAlign: "left",
                    padding: "8px 12px",
                    borderRadius: 7,
                    border: act ? "1px solid #bfdbfe" : "1px solid transparent",
                    background: act ? "#eff6ff" : "transparent",
                    color: act ? "#1d4ed8" : "#0f172a",
                    fontWeight: act ? 600 : 400,
                    cursor: "pointer",
                    transition: "background .12s, border-color .12s",
                  }}
                  onMouseEnter={(e) => {
                    if (!act) e.currentTarget.style.background = "#f8fafc";
                  }}
                  onMouseLeave={(e) => {
                    if (!act) e.currentTarget.style.background = "transparent";
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onChange(o.value);
                    setOpen(false);
                    setSearch("");
                  }}
                >
                  <span className="text-truncate">{o.label}</span>
                  {act && (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="flex-shrink-0"><path d="M20 6 9 17l-5-5" /></svg>
                  )}
                </button>
              );
            })
          ) : (
            <div
              className="text-muted text-center py-2"
              style={{ fontSize: 12 }}
            >
              No options
            </div>
          )}
        </div>
      </div>
    ) : null;
  const h = sm ? 32 : 38;
  return (
    <div ref={wrapRef} className={`position-relative ${className}`} style={style} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel || placeholder}
        aria-expanded={open}
        className="form-control d-flex align-items-center justify-content-between text-start bg-white"
        style={{
          minHeight: h,
          height: h,
          padding: sm ? "4px 10px" : "6px 12px",
          borderRadius: 8,
          fontSize: sm ? 13 : 14,
          cursor: disabled ? "not-allowed" : "pointer",
          opacity: disabled ? 0.65 : 1,
          border: open ? "1px solid #3b82f6" : "1px solid #cbd5e1",
          boxShadow: open ? "0 0 0 3px rgba(59,130,246,0.12)" : "none",
          transition: "border-color .15s, box-shadow .15s",
        }}
        onClick={(e) => { e.stopPropagation(); if (!disabled) setOpen((o) => !o); }}
      >
        <span
          className={`text-truncate ${selected && selected.value !== "" ? "fw-medium text-dark" : "text-muted"}`}
        >
          {selected ? selected.label : placeholder}
        </span>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="ms-2 flex-shrink-0" style={{ transition: "transform .15s", transform: open ? "rotate(180deg)" : "none" }}><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {menu &&
        (typeof document !== "undefined"
          ? createPortal(menu, document.body)
          : menu)}
    </div>
  );
}
