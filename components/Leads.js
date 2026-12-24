"use client";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { crmCache } from "../lib/waCache";
import { OWNERS, LINES, STAGES, inr, day, last10, csv, isOpen, followDay, fmtFollow } from "../lib/store";
import { useDebounce, usePagination } from "../lib/hooks";
import { preloadLeadDetail } from "../lib/preload";
import { toast } from "../lib/toast";
import {
  Modal,
  Badge,
  Empty,
  Field,
  FollowInput,
  PageHead,
  Btn,
  Pri,
  Search,
  Avatar,
  DataTable,
  Tr,
  Td,
  PaginationBar,
  PhoneInput,
  fmtPhone,
} from "./ui";
import { AutoCallModal, EstimateModal, LeadImportModal } from "./Modals";
import { playSync } from "../lib/sound";

const mkDelCode = () => {
  const U = "ABCDEFGHJKLMNPQRSTUVWXYZ", L = "abcdefghjkmnpqrstuvwxyz", D = "23456789", S = "@#$%&*?!";
  const all = U + L + D + S;
  const pick = s => s[Math.floor(Math.random() * s.length)];
  const arr = [pick(U), pick(L), pick(D), pick(S), pick(all), pick(all), pick(all), pick(all)];
  for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr.join("");
};
export function LeadForm({ crm, lead, onClose }) {
  const [f, setF] = useState({
      name: lead?.name || "",
      phone: lead?.phone || "",
      email: lead?.email || "",
      line: lead?.line ?? 0,
      owner: lead?.owner || (crm.me?.role === "sales" ? crm.me.name : OWNERS[0]),
      value: lead?.value || "",
      follow: lead?.follow || "",
      source: lead?.source || "Manual",
    }),
    [e, setE] = useState("");
  const s = (k) => (x) => setF({ ...f, [k]: x.target.value });
  const go = () => {
    const p = last10(f.phone);
    if (!f.name.trim()) { toast.error("Enter a name"); return setE("Enter a name"); }
    if (p.length !== 10) { toast.error("Enter a 10-digit phone number"); return setE("Enter a 10-digit phone number"); }
    const d = crm.leads.find((l) => l.id !== lead?.id && last10(l.phone) === p);
    if (d) { const msg = `This number already exists: ${d.name} (${d.owner})`; toast.error(msg); return setE(msg); }
    if (lead) {
      if (
        !crm.updateLead(lead.id, {
          name: f.name.trim(),
          phone: p,
          email: f.email.trim(),
          owner: f.owner,
          value: +f.value || 0,
          ...(f.follow ? { follow: f.follow } : {}),
        })
      )
        return;
      onClose();
      return;
    }
    if (
      !crm.addLead({
        ...f,
        name: f.name.trim(),
        phone: p,
        email: f.email.trim(),
        line: +f.line,
        value: +f.value || 0,
      })
    )
      return;
    onClose();
  };
  return (
    <Modal title={lead ? `Edit Lead — ${lead.name}` : "Add Lead"} onClose={onClose}>
      <Field l="Name *">
        <input
          className="form-control"
          value={f.name}
          onChange={s("name")}
          autoFocus
        />
      </Field>
      <Field l="Phone *">
        <PhoneInput
          value={f.phone}
          onChange={(v) => setF({ ...f, phone: v })}
        />
      </Field>
      <Field l="Email (for PDF estimates & invoices)">
        <input
          className="form-control"
          type="email"
          placeholder="client@example.com"
          value={f.email}
          onChange={s("email")}
        />
      </Field>
      <Field l="WhatsApp number (received on)">
        <select className="form-select" value={f.line} onChange={s("line")}>
          {LINES.map((n, i) => (
            <option key={n} value={i}>
              {n}
            </option>
          ))}
        </select>
      </Field>
      <Field l="Owner">
        <select
          className="form-select"
          value={f.owner}
          onChange={s("owner")}
          disabled={crm.me?.role === "sales"}
        >
          {OWNERS.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      </Field>
      <Field l="Source">
        <select className="form-select" value={f.source} onChange={s("source")}>
          {[
            "Meta Ad",
            "WhatsApp",
            "Call",
            "Referral",
            "Website",
            "Walk-in",
            "Manual",
            "Other",
          ].map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      </Field>
      <Field l="Deal value (₹)">
        <input
          className="form-control"
          type="number"
          min="0"
          value={f.value}
          onChange={s("value")}
        />
      </Field>
      <Field l="Next follow-up">
        <FollowInput
          min={day()}
          value={f.follow}
          onChange={(v) => setF((p) => ({ ...p, follow: v }))}
        />
      </Field>
      {e && <p className="text-danger fw-medium">{e}</p>}
      <button className="btn btn-primary" onClick={go}>
        {lead ? "Save Changes" : "Create Lead"}
      </button>
    </Modal>
  );
}
export default function Leads({ crm, openLead, filter }) {
  const [q, setQ] = useState(""),
    [o, setO] = useState(filter?.owner || ""),
    [st, setSt] = useState(filter?.stage || ""),
    [adF, setAdF] = useState(""),
    [crF, setCrF] = useState(""),
    [sortBy, setSortBy] = useState("newest"),
    [nw, setNw] = useState(false),
    [ed, setEd] = useState(null),
    [delL, setDelL] = useState(null),
    [delCode, setDelCode] = useState(""),
    [delInp, setDelInp] = useState(""),
    [delBz, setDelBz] = useState(false),
    [imp, setImp] = useState(false),
    [est, setEst] = useState(null),
    [payDetail, setPayDetail] = useState(null),
    [selIds, setSelIds] = useState([]),
    [ac, setAc] = useState(false),
    t = day();
  useEffect(() => {
    setO(filter?.owner || "");
    setSt(filter?.stage || "");
  }, [filter?.owner, filter?.stage]);
  const dq = useDebounce(q, 160);
  const { data: reqData } = useQuery({
    queryKey: ["paymentRequests", "all"],
    queryFn: () => crm.api("/payments/requests"),
  }, crmCache);
  const reqByLead = useMemo(() => {
    const m = new Map();
    for (const r of reqData?.requests || []) {
      if (r.leadId && !m.has(r.leadId)) m.set(r.leadId, r);
    }
    return m;
  }, [reqData]);
  const payByLead = useMemo(() => {
    const m = new Map();
    for (const p of crm.payments || []) {
      const cur = m.get(p.leadId) || { total: 0, latest: p };
      cur.total += +p.amount || 0;
      m.set(p.leadId, cur);
    }
    return m;
  }, [crm.payments]);
  const getPayMeta = (leadId) => {
    const pi = payByLead.get(leadId);
    const req = reqByLead.get(leadId) || null;
    const paid = pi?.total || 0;
    const lp0 = pi?.latest || null;
    const status = req?.status || (paid > 0 ? "Approved" : "");
    const utr = req?.utr || (lp0?.note?.match(/UTR:\s*([A-Za-z0-9_-]+)/i)?.[1] || "");
    const amount = paid > 0 ? paid : (Number(req?.amount) || 0);
    return { paid, lp0, req, status, utr, amount };
  };
  const estLeads = useMemo(() => {
    const s = new Set();
    for (const d of crm.inv || []) if (d.type === "Estimate") s.add(d.leadId);
    return s;
  }, [crm.inv]);
  const adById = useMemo(() => {
    const m = new Map();
    for (const a of crm.ads || []) if (a.adId) m.set(a.adId, a);
    return m;
  }, [crm.ads]);
  const lastActByLead = useMemo(() => {
    const m = new Map();
    for (const a of crm.acts || []) if (a.leadId && a.type !== 'chat' && !m.has(a.leadId)) m.set(a.leadId, a);
    return m;
  }, [crm.acts]);
  const adSets = useMemo(() => {
    const s = new Set();
    for (const a of crm.ads || []) if (a.adset || a.ad) s.add(a.adset || a.ad);
    return [...s];
  }, [crm.ads]);
  const rows = useMemo(() => {
    const ql = dq.trim().toLowerCase();
    const nowMs = Date.now();
    const todayStr = day();
    const yestStr = new Date(nowMs - 86400000).toISOString().slice(0, 10);
    const monthPrefix = todayStr.slice(0, 7);
    const list = crm.leads.filter((l) => {
      if (o && l.owner !== o) return false;
      if (st && l.stage !== st) return false;
      if (adF && (adById.get(l.adId)?.adset || adById.get(l.adId)?.ad || "") !== adF) return false;
      if (ql && !(l.name + " " + l.phone + " " + (l.email || "")).toLowerCase().includes(ql)) return false;
      if (crF) {
        const cMs = l.createdAt ? Date.parse(l.createdAt) : 0;
        const cDay = cMs ? new Date(cMs + 19800000).toISOString().slice(0, 10) : "";
        if (crF === "today" && cDay !== todayStr) return false;
        if (crF === "yesterday" && cDay !== yestStr) return false;
        if (crF === "7d" && (!cMs || nowMs - cMs > 7 * 86400000)) return false;
        if (crF === "30d" && (!cMs || nowMs - cMs > 30 * 86400000)) return false;
        if (crF === "month" && !cDay.startsWith(monthPrefix)) return false;
      }
      return true;
    });
    const ts = (l) => (l.createdAt ? Date.parse(l.createdAt) : 0) || 0;
    return [...list].sort((a, b) => {
      if (sortBy === "oldest") return ts(a) - ts(b);
      if (sortBy === "follow") return (a.follow || "9999-99-99").localeCompare(b.follow || "9999-99-99");
      if (sortBy === "value_desc") return (+b.value || 0) - (+a.value || 0);
      if (sortBy === "name") return (a.name || "").localeCompare(b.name || "");
      return ts(b) - ts(a);
    });
  }, [crm.leads, o, st, adF, crF, sortBy, adById, dq]);
  const pg = usePagination(rows, 20);
  const selSet = useMemo(() => new Set(selIds), [selIds]);
  const selectedLeads = useMemo(() => crm.leads.filter((l) => selSet.has(l.id)), [crm.leads, selSet]);
  const toggleSel = (id) => setSelIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const allPagedSelected = pg.pagedItems.length > 0 && pg.pagedItems.every((l) => selSet.has(l.id));
  const toggleAllPaged = () => {
    const ids = pg.pagedItems.map((l) => l.id);
    if (allPagedSelected) setSelIds((prev) => prev.filter((x) => !ids.includes(x)));
    else setSelIds((prev) => [...new Set([...prev, ...ids])]);
  };
  return (
    <>
      <PageHead title="Leads" count={crm.leads.length}>
        <Btn
          i="phone-call"
          onClick={() => {
            if (!selectedLeads.length) return toast.error("Select at least 1 lead checkbox to start Auto Call");
            setAc(true);
          }}
        >
          {selectedLeads.length ? `Auto Call (${selectedLeads.length})` : "Auto Call"}
        </Btn>
        <Btn
          i="package-export"
          onClick={() =>
            csv("leads.csv", [
              ["Name", "Phone", "Owner", "Stage", "Value", "Follow-up", "Created"],
              ...rows.map((l) => [
                l.name,
                l.phone,
                l.owner,
                l.stage,
                l.value,
                l.follow,
                l.createdAt ? new Date(l.createdAt).toLocaleString("en-IN") : "",
              ]),
            ])
          }
        >
          Export
        </Btn>
        <Btn i="file-import" onClick={() => setImp(true)}>
          Import
        </Btn>
        <Pri onClick={() => setNw(true)}>Add Lead</Pri>
      </PageHead>
      <div className="card mb-3 border shadow-sm">
        <div className="card-body p-2 p-md-3 crm-leads-filters">
        <Search
          value={q}
          onChange={(e) => setQ(e.target.value)}
          ph="Search by name or phone"
        />
        <select
          className="form-select"
          aria-label="Owner"
          value={o}
          onChange={(e) => setO(e.target.value)}
        >
          <option value="">All owners</option>
          {OWNERS.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <select
          className="form-select"
          aria-label="Stage"
          value={st}
          onChange={(e) => setSt(e.target.value)}
        >
          <option value="">All stages</option>
          {STAGES.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <select
          className="form-select"
          aria-label="Ad Set"
          value={adF}
          onChange={(e) => setAdF(e.target.value)}
        >
          <option value="">All Ad Sets</option>
          {adSets.map((x) => (
            <option key={x} value={x}>{x}</option>
          ))}
        </select>
        <select
          className="form-select"
          aria-label="Created filter"
          value={crF}
          onChange={(e) => setCrF(e.target.value)}
        >
          <option value="">Created: All time</option>
          <option value="today">Created: Today</option>
          <option value="yesterday">Created: Yesterday</option>
          <option value="7d">Created: Last 7 days</option>
          <option value="30d">Created: Last 30 days</option>
          <option value="month">Created: This month</option>
        </select>
        <select
          className="form-select"
          aria-label="Sort leads"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
        >
          <option value="newest">Sort: Newest first</option>
          <option value="oldest">Sort: Oldest first</option>
          <option value="follow">Sort: Follow-up date</option>
          <option value="value_desc">Sort: Value (High → Low)</option>
          <option value="name">Sort: Name (A → Z)</option>
        </select>
        {pg.pagedItems.length > 0 && (
          <button
            type="button"
            className={"btn btn-sm " + (selIds.length > 0 ? "btn-outline-danger" : "btn-outline-light")}
            onClick={() => (selIds.length > 0 ? setSelIds([]) : toggleAllPaged())}
          >
            {selIds.length > 0 ? `Clear (${selIds.length})` : "Select Page"}
          </button>
        )}
        </div>
      </div>
      {rows.length ? (
        <>
          <DataTable
            head={["Select", "Lead", "Phone", "Owner", "Stage", "Value", "Payment Status", "UTR No.", "Follow-up", "Created", "Action"]}
            renderCard={(row) => {
              const l = pg.pagedItems.find((x) => x.id === row.key);
              if (!l) return null;
              const pm = getPayMeta(l.id);
              const paid = pm.paid;
              const hasEst = crm.inv.some((d) => d.leadId === l.id && d.type === "Estimate" && d.status !== "Converted");
              const checked = selIds.includes(l.id);
              const la = lastActByLead.get(l.id);
              const od = isOpen(l) && l.follow && followDay(l.follow) < t;
              const stCls = pm.status === "Approved" ? "success" : pm.status === "Rejected" ? "danger" : "warning";
              return (
                <div key={l.id} className="card crm-dt-card mb-0 border shadow-sm h-100 crm-click" onClick={() => openLead(l.id)}>
                  <div className="crm-dt-card-body">
                    <div className="crm-dt-card-head">
                      <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flex: 1 }}>
                        <div onClick={(e) => { e.stopPropagation(); toggleSel(l.id); }} style={{ flexShrink: 0 }}>
                          <input type="checkbox" checked={checked} aria-label={`Select ${l.name}`} onChange={() => {}} style={{ width: 17, height: 17, cursor: "pointer", accentColor: "#e41f07", margin: 0 }} />
                        </div>
                        <Avatar n={l.name} />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="fw-semibold text-truncate">{l.name}</div>
                          <small className="text-muted d-block text-truncate">{adById.get(l.adId)?.adset || adById.get(l.adId)?.ad || l.source || "Manual"} · {l.owner}</small>
                        </div>
                      </div>
                      <div className="text-end flex-shrink-0">
                        <Badge s={l.stage} />
                        <div className="fw-bold fs-13 mt-1">{inr(l.value)}</div>
                      </div>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "8px 10px", padding: "10px 14px", fontSize: 12.5 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                        <i className="ti ti-phone text-success flex-shrink-0" />
                        <a href={`tel:+91${last10(l.phone)}`} onClick={(e) => { e.stopPropagation(); crm.startCall?.(l); }} className="text-dark text-truncate" style={{ textDecoration: "none" }}>{fmtPhone(l.phone)}</a>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 5, minWidth: 0 }} className={od ? "text-danger fw-medium" : "text-muted"}>
                        <i className="ti ti-calendar-due flex-shrink-0" />
                        <span className="text-truncate">{fmtFollow(l.follow) || "No follow-up"}</span>
                      </div>
                      {pm.status && (
                        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", gridColumn: "1 / -1" }}>
                          <span className={`badge badge-soft-${stCls}`}>{pm.status}</span>
                          {pm.amount > 0 && <b className="text-success small">{inr(pm.amount)}</b>}
                          {pm.utr && (
                            <button
                              type="button"
                              className="btn btn-link btn-sm p-0 text-primary fw-semibold"
                              style={{ fontSize: 12 }}
                              onClick={(e) => {
                                e.stopPropagation();
                                setPayDetail({ lead: l, ...pm });
                              }}
                            >
                              UTR: {pm.utr}
                            </button>
                          )}
                        </div>
                      )}
                      {l.createdAt && (
                        <div style={{ display: "flex", alignItems: "center", justifyContent: paid > 0 ? "flex-end" : "flex-start", gap: 5, gridColumn: paid > 0 ? "auto" : "1 / -1" }} className="text-muted">
                          <i className="ti ti-clock flex-shrink-0" />
                          <span>{new Date(l.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })} · {new Date(l.createdAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</span>
                        </div>
                      )}
                    </div>
                    {la?.text && (
                      <div style={{ padding: "0 14px 10px" }}>
                        <div className="px-2 py-1 rounded bg-light text-muted" style={{ fontSize: 11.5, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                          {la.text}
                        </div>
                      </div>
                    )}
                    <div className="crm-dt-card-foot" onClick={(e) => e.stopPropagation()}>
                      <a href={`tel:+91${last10(l.phone)}`} onClick={() => crm.startCall?.(l)} className="btn btn-sm btn-outline-light shadow" title="Call"><i className="ti ti-phone-call text-success" /></a>
                      <button type="button" className="btn btn-sm btn-outline-light shadow" onClick={() => setEd(l)} title="Edit Lead"><i className="ti ti-edit" /></button>
                      <button type="button" className="btn btn-sm btn-outline-light shadow" onClick={() => setEst(l)}><i className="ti ti-file-report me-1" />{hasEst ? "Edit Estimate" : "Estimate"}</button>
                      <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => { setDelCode(mkDelCode()); setDelInp(""); setDelL(l); }} title="Delete lead"><i className="ti ti-trash" /></button>
                    </div>
                  </div>
                </div>
              );
            }}
          >
            {pg.pagedItems.map((l) => {
              const pm = getPayMeta(l.id);
              const stCls = pm.status === "Approved" ? "success" : pm.status === "Rejected" ? "danger" : "warning";
              const hasEst = estLeads.has(l.id);
              const checked = selSet.has(l.id);
              return (
              <Tr key={l.id} onClick={() => openLead(l.id)}>
                <Td>
                  <div
                    className="d-flex align-items-center justify-content-center"
                    style={{ minWidth: 32, minHeight: 28, cursor: "pointer" }}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSel(l.id);
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      aria-label={`Select ${l.name}`}
                      onChange={() => {}}
                      style={{
                        width: 18,
                        height: 18,
                        cursor: "pointer",
                        accentColor: "#e41f07",
                        appearance: "auto",
                        WebkitAppearance: "checkbox",
                        opacity: 1,
                        position: "static",
                        margin: 0,
                      }}
                    />
                  </div>
                </Td>
                <Td>
                  <span className="d-flex align-items-start" onMouseEnter={preloadLeadDetail} onTouchStart={preloadLeadDetail}>
                    <Avatar n={l.name} />
                    <div>
                      <div className="fw-medium">{l.name}</div>
                      {(l.adId || l.source) && (
                        <small className="text-muted d-block">
                          {adById.get(l.adId)?.adset || adById.get(l.adId)?.ad || l.source}
                        </small>
                      )}
                      {lastActByLead.get(l.id) && (
                        <small className="text-muted d-block text-truncate" style={{ maxWidth: 220, overflow: 'hidden' }}>
                          {lastActByLead.get(l.id).by}: {lastActByLead.get(l.id).text}
                        </small>
                      )}
                    </div>
                  </span>
                </Td>
              <Td>
                <span className="d-inline-flex align-items-center gap-2">
                  {fmtPhone(l.phone)}
                  <a
                    href={`tel:+91${last10(l.phone)}`}
                    className="btn btn-sm btn-outline-light shadow px-2 py-1"
                    onClick={(e) => {
                      e.stopPropagation();
                      crm.startCall?.(l);
                    }}
                    aria-label={`Call ${l.name}`}
                    title="Call"
                  >
                    <i className="ti ti-phone-call text-success" />
                  </a>
                </span>
              </Td>
              <Td>{l.owner}</Td>
              <Td>
                <Badge s={l.stage} />
              </Td>
              <Td>{inr(l.value)}</Td>
              <Td>
                {pm.status ? (
                  <div>
                    <span className={`badge badge-soft-${stCls}`}>{pm.status}</span>
                    {pm.amount > 0 && <div className="fw-semibold text-success small mt-1">{inr(pm.amount)}</div>}
                  </div>
                ) : (
                  <span className="text-muted">-</span>
                )}
              </Td>
              <Td>
                {pm.utr ? (
                  <button
                    type="button"
                    className="btn btn-link btn-sm p-0 fw-semibold text-primary text-decoration-underline"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPayDetail({ lead: l, ...pm });
                    }}
                    title="Click to view full payment details & screenshot"
                  >
                    {pm.utr}
                  </button>
                ) : (
                  <span className="text-muted">-</span>
                )}
              </Td>
              <Td
                className={
                  isOpen(l) && l.follow && followDay(l.follow) < t
                    ? "text-danger fw-medium"
                    : ""
                }
              >
                {fmtFollow(l.follow) || "-"}
              </Td>
              <Td>
                {l.createdAt ? (
                  <div className="small">
                    <div>{new Date(l.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "2-digit" })}</div>
                    <div className="text-muted">{new Date(l.createdAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</div>
                  </div>
                ) : (
                  <span className="text-muted">-</span>
                )}
              </Td>
              <Td>
                <div className="d-flex align-items-center gap-2">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-light shadow"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEd(l);
                    }}
                    title="Edit Lead"
                    aria-label={`Edit ${l.name}`}
                  >
                    <i className="ti ti-edit" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-light shadow"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEst(l);
                    }}
                    title={hasEst ? "Edit Estimate" : "Create Estimate"}
                  >
                    <i className="ti ti-file-report me-1" />
                    {hasEst ? "Edit Estimate" : "Estimate"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-danger"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDelCode(mkDelCode());
                      setDelInp("");
                      setDelL(l);
                    }}
                    title="Delete lead"
                    aria-label={`Delete ${l.name}`}
                  >
                    <i className="ti ti-trash" />
                  </button>
                </div>
              </Td>
            </Tr>
            );
          })}
          </DataTable>
          <PaginationBar page={pg.page} totalPages={pg.totalPages} total={pg.total} pageSize={pg.pageSize} onPage={pg.setPage} onPageSize={pg.setPageSize} />
        </>
      ) : (
        <div className="card">
          <Empty t="No leads found." />
        </div>
      )}
      {nw && <LeadForm crm={crm} onClose={() => setNw(false)} />}
      {ed && <LeadForm crm={crm} lead={ed} onClose={() => setEd(null)} />}
      {imp && <LeadImportModal crm={crm} onClose={() => setImp(false)} />}
      {est && <EstimateModal lead={est} crm={crm} onClose={() => setEst(null)} />}
      {ac && <AutoCallModal leads={selectedLeads} crm={crm} onClose={() => setAc(false)} />}
      {payDetail && (
        <Modal
          title={`Payment Details — ${payDetail.lead?.name || "Client"}`}
          wide
          onClose={() => setPayDetail(null)}
        >
          {(() => {
            const { lead, req, lp0, status, utr, amount } = payDetail;
            const s = req?.scan || {};
            const stCls = status === "Approved" ? "success" : status === "Rejected" ? "danger" : "warning";
            const paidWhen = req?.createdAt || lp0?.at;
            const paidBy = s.payerName || req?.payerName || req?.payerEmail || lp0?.note || "-";
            const driveId = req?.driveUrl?.match(/\/d\/([a-zA-Z0-9_-]+)/)?.[1] || "";
            const fallbackShot = driveId ? `https://drive.google.com/thumbnail?id=${driveId}&sz=w1000` : "";
            const row = (label, val) => (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, paddingBottom: 4, borderBottom: "1px solid #e2e8f0", flexWrap: "wrap" }}>
                <span className="text-muted" style={{ flexShrink: 0 }}>{label}</span>
                <span className="text-end" style={{ wordBreak: "break-word", maxWidth: "100%" }}>{val}</span>
              </div>
            );
            return (
              <div className="row g-2 align-items-stretch">
                <div className="col-12 col-md-7">
                  <div className="p-2 p-sm-3 rounded bg-light border h-100">
                    <div className="d-flex align-items-center justify-content-between mb-2 pb-2 border-bottom">
                      <div>
                        <div className="fw-bold">{lead?.name || "-"}</div>
                        {lead?.phone && <small className="text-muted">{fmtPhone(lead.phone)}</small>}
                      </div>
                      <div className="text-end">
                        <div className="fw-bold text-success fs-15">{inr(amount)}</div>
                        <span className={`badge badge-soft-${stCls}`}>{status || "Pending"}</span>
                      </div>
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 12 }}>
                      {row("UTR No.", <b>{utr || "-"}</b>)}
                      {row("Paid By", <b>{paidBy}{s.payerUpi ? ` (${s.payerUpi})` : ""}</b>)}
                      {req?.payerEmail && row("Email", <b>{req.payerEmail}</b>)}
                      {row("Method", <b>{s.app || lp0?.method || "UPI"}</b>)}
                      {s.payeeUpi && row("Paid To UPI", <b>{s.payeeUpi}</b>)}
                      {s.paidToUs === true && row("AI Check", <span className="badge badge-soft-success">Our UPI Verified</span>)}
                      {s.paidToUs === false && row("AI Check", <span className="badge badge-soft-danger">UPI Mismatch</span>)}
                      {row("When", <b>{paidWhen ? new Date(paidWhen).toLocaleString("en-IN") : "-"}</b>)}
                      {req?.reviewedBy && row("Reviewed", <b>{req.reviewedBy}{req?.reviewedAt ? ` · ${new Date(req.reviewedAt).toLocaleString("en-IN")}` : ""}</b>)}
                      {(req?.rejectReason || req?.reason) && row("Rejection Reason", <b className="text-danger">{req.rejectReason || req.reason}</b>)}
                      {s.summary && <div className="text-muted pt-1" style={{ fontSize: 11.5 }}><i>{s.summary}</i></div>}
                    </div>
                  </div>
                </div>
                <div className="col-12 col-md-5 text-center" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
                  {(req?.screenshotUrl || fallbackShot) ? (
                    <div className="p-2 rounded border bg-white h-100 d-flex flex-column align-items-center justify-content-center">
                      <img
                        src={req?.screenshotUrl || fallbackShot}
                        alt="Payment Screenshot"
                        className="img-fluid rounded"
                        style={{ maxHeight: 280, width: "100%", objectFit: "contain" }}
                        onError={(e) => {
                          if (fallbackShot && e.currentTarget.dataset.fb !== "1") {
                            e.currentTarget.dataset.fb = "1";
                            e.currentTarget.src = fallbackShot;
                          } else {
                            e.currentTarget.style.display = "none";
                          }
                        }}
                      />
                    </div>
                  ) : (
                    <div className="p-3 border rounded text-muted h-100 d-flex align-items-center justify-content-center small">
                      No screenshot attached.
                    </div>
                  )}
                  {req?.driveUrl && (
                    <div className="mt-2">
                      <a href={req.driveUrl} target="_blank" rel="noopener noreferrer" className="btn btn-sm btn-outline-primary w-100">
                        <i className="ti ti-external-link me-1" />Open in Google Drive
                      </a>
                    </div>
                  )}
                </div>
                <div className="col-12 d-flex justify-content-end gap-2 pt-2 border-top">
                  <Btn onClick={() => { const id = lead?.id; setPayDetail(null); if (id) openLead(id); }}>Open Lead Detail</Btn>
                  <Btn onClick={() => setPayDetail(null)}>Close</Btn>
                </div>
              </div>
            );
          })()}
        </Modal>
      )}
      {delL && (
        <Modal title={`Delete Lead: ${delL.name}`} onClose={() => setDelL(null)}>
          <p className="text-muted mb-2">Type the 8-character security code below to permanently delete this lead (copy/paste is disabled):</p>
          <div className="p-2 mb-3 rounded text-center fw-bold fs-18 border bg-light" style={{ letterSpacing: "4px", userSelect: "none", fontFamily: "monospace" }} onCopy={(e) => e.preventDefault()} onContextMenu={(e) => e.preventDefault()}>
            {delCode}
          </div>
          <Field l="Enter security code">
            <input
              className="form-control"
              placeholder="Type 8-character code"
              value={delInp}
              autoComplete="off"
              onChange={(e) => setDelInp(e.target.value)}
              onPaste={(e) => e.preventDefault()}
              onCopy={(e) => e.preventDefault()}
              onCut={(e) => e.preventDefault()}
              onDrop={(e) => e.preventDefault()}
              autoFocus
            />
          </Field>
          <div className="d-flex justify-content-end gap-2">
            <Btn disabled={delBz} onClick={() => setDelL(null)}>Cancel</Btn>
            <button
              type="button"
              className="btn btn-danger"
              disabled={delBz || delInp !== delCode}
              onClick={async () => {
                setDelBz(true);
                try {
                  if (await crm.deleteLead?.(delL.id)) {
                    playSync();
                    toast.success(`Lead "${delL.name}" moved to Trash`);
                    setDelL(null);
                  }
                } finally {
                  setDelBz(false);
                }
              }}
            >
              <i className="ti ti-trash me-1" />{delBz ? "Deleting…" : "Delete Permanently"}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
