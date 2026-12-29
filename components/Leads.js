"use client";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { crmCache } from "../lib/waCache";
import {
  OWNERS,
  LINES,
  STAGES,
  PRIORITIES,
  inr,
  day,
  last10,
  csv,
  isOpen,
  followDay,
  fmtFollow,
} from "../lib/store";
import { useDebounce, usePagination } from "../lib/hooks";
import { preloadLeadDetail } from "../lib/preload";
import { startCrmDrag, readCrmDrag, clearCrmDrag } from "../lib/drag";
import { downloadQuotationPdf } from "../lib/quotation-pdf";
import { toast } from "../lib/toast";
import PaymentDetailModal from "./PaymentDetailModal";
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
  PriorityDropdown,
  DynamicSelect,
  PRIO_META,
  RowContextMenu,
  fmtPhone,
} from "./ui";
import {
  AutoCallModal,
  EstimateModal,
  LeadImportModal,
  MeetModal,
  MergeLeadsModal,
} from "./Modals";
import { playSync } from "../lib/sound";

const mkDelCode = () => {
  const U = "ABCDEFGHJKLMNPQRSTUVWXYZ",
    L = "abcdefghjkmnpqrstuvwxyz",
    D = "23456789",
    S = "@#$%&*?!";
  const all = U + L + D + S;
  const pick = (s) => s[Math.floor(Math.random() * s.length)];
  const arr = [
    pick(U),
    pick(L),
    pick(D),
    pick(S),
    pick(all),
    pick(all),
    pick(all),
    pick(all),
  ];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.join("");
};
export function LeadForm({ crm, lead, onClose }) {
  const [f, setF] = useState({
      name: lead?.name || "",
      phone: lead?.phone || "",
      email: lead?.email || "",
      line: lead?.line ?? 0,
      owner:
        lead?.owner || (crm.me?.role === "sales" ? crm.me.name : OWNERS[0]),
      value: lead?.value || "",
      follow: lead?.follow || "",
      followPriority: lead?.followPriority || "",
      source: lead?.source || "Manual",
    }),
    [e, setE] = useState("");
  const s = (k) => (x) => setF({ ...f, [k]: x.target.value });
  const go = () => {
    const p = last10(f.phone);
    if (!f.name.trim()) {
      toast.error("Enter a name");
      return setE("Enter a name");
    }
    if (p.length !== 10) {
      toast.error("Enter a 10-digit phone number");
      return setE("Enter a 10-digit phone number");
    }
    const d = crm.leads.find((l) => l.id !== lead?.id && last10(l.phone) === p);
    if (d) {
      const msg = `This number already exists: ${d.name} (${d.owner})`;
      toast.error(msg);
      return setE(msg);
    }
    if (lead) {
      if (
        !crm.updateLead(lead.id, {
          name: f.name.trim(),
          phone: p,
          email: f.email.trim(),
          owner: f.owner,
          value: +f.value || 0,
          ...(f.follow ? { follow: f.follow } : {}),
          followPriority: f.followPriority || "",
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
    <Modal
      title={lead ? `Edit Lead — ${lead.name}` : "Add Lead"}
      onClose={onClose}
    >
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
        <DynamicSelect
          ariaLabel="WhatsApp number"
          value={String(f.line)}
          onChange={(v) => setF((p) => ({ ...p, line: +v }))}
          options={LINES.map((n, i) => ({ value: String(i), label: n }))}
        />
      </Field>
      <Field l="Owner">
        <DynamicSelect
          ariaLabel="Owner"
          disabled={crm.me?.role === "sales"}
          value={f.owner}
          onChange={(v) => setF((p) => ({ ...p, owner: v }))}
          options={OWNERS}
        />
      </Field>
      <Field l="Source">
        <DynamicSelect
          ariaLabel="Source"
          value={f.source}
          onChange={(v) => setF((p) => ({ ...p, source: v }))}
          options={[
            "Meta Ad",
            "WhatsApp",
            "Call",
            "Referral",
            "Website",
            "Walk-in",
            "Manual",
            "Other",
          ]}
        />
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
      <Field l="Follow-up priority">
        <PriorityDropdown
          value={f.followPriority}
          onChange={(v) => setF((p) => ({ ...p, followPriority: v }))}
        />
      </Field>
      {e && <p className="text-danger fw-medium">{e}</p>}
      <button className="btn btn-primary" onClick={go}>
        {lead ? "Save Changes" : "Create Lead"}
      </button>
    </Modal>
  );
}
export function DeleteLeadModal({ lead, crm, onClose, onDeleted }) {
  const [code] = useState(() => {
    const ch = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
    return Array.from(
      { length: 8 },
      () => ch[Math.floor(Math.random() * ch.length)],
    ).join("");
  });
  const [inp, setInp] = useState("");
  const [bz, setBz] = useState(false);
  if (!lead) return null;
  return (
    <Modal
      title={`Delete Lead: ${lead.name}`}
      onClose={() => !bz && onClose?.()}
    >
      <p className="text-muted mb-2">
        Type the 8-character security code below to permanently delete this lead
        (copy/paste is disabled):
      </p>
      <div
        className="p-2 mb-3 rounded text-center fw-bold fs-18 border bg-light"
        style={{
          letterSpacing: "4px",
          userSelect: "none",
          fontFamily: "monospace",
        }}
        onCopy={(e) => e.preventDefault()}
        onContextMenu={(e) => e.preventDefault()}
      >
        {code}
      </div>
      <Field l="Enter security code">
        <input
          className="form-control"
          placeholder="Type 8-character code"
          value={inp}
          autoComplete="off"
          onChange={(e) => setInp(e.target.value)}
          onPaste={(e) => e.preventDefault()}
          onCopy={(e) => e.preventDefault()}
          onCut={(e) => e.preventDefault()}
          onDrop={(e) => e.preventDefault()}
          autoFocus
        />
      </Field>
      <div className="d-flex justify-content-end gap-2">
        <Btn disabled={bz} onClick={onClose}>
          Cancel
        </Btn>
        <button
          type="button"
          className="btn btn-danger"
          disabled={bz || inp !== code}
          onClick={async () => {
            setBz(true);
            try {
              if (await crm.deleteLead?.(lead.id)) {
                playSync();
                toast.success(`Lead "${lead.name}" moved to Trash`);
                onClose?.();
                onDeleted?.();
              }
            } finally {
              setBz(false);
            }
          }}
        >
          <i className="ti ti-trash me-1" />
          {bz ? "Deleting…" : "Delete Permanently"}
        </button>
      </div>
    </Modal>
  );
}

export default function Leads({ crm, openLead, go, filter }) {
  const [q, setQ] = useState(""),
    [o, setO] = useState(filter?.owner || ""),
    [st, setSt] = useState(filter?.stage || ""),
    [prF, setPrF] = useState(""),
    [adF, setAdF] = useState(""),
    [crF, setCrF] = useState(filter?.createdToday ? "today" : ""),
    [extraF, setExtraF] = useState(filter || null),
    [sortBy, setSortBy] = useState("newest"),
    [nw, setNw] = useState(false),
    [ed, setEd] = useState(null),
    [delL, setDelL] = useState(null),
    [delCode, setDelCode] = useState(""),
    [delInp, setDelInp] = useState(""),
    [delBz, setDelBz] = useState(false),
    [imp, setImp] = useState(false),
    [est, setEst] = useState(null),
    [meetL, setMeetL] = useState(null),
    [mergePair, setMergePair] = useState(null),
    [payDetail, setPayDetail] = useState(null),
    [payHistory, setPayHistory] = useState(null),
    [quotHistory, setQuotHistory] = useState(null),
    [ctxMenu, setCtxMenu] = useState(null),
    [selIds, setSelIds] = useState([]),
    [ac, setAc] = useState(false),
    t = day();
  useEffect(() => {
    setO(filter?.owner || "");
    setSt(filter?.stage || "");
    setCrF(filter?.createdToday ? "today" : "");
    setExtraF(
      filter &&
        (filter.openOnly ||
          filter.hasPaid ||
          filter.followToday ||
          filter.followOverdue ||
          filter.source)
        ? filter
        : null,
    );
  }, [filter]);
  const dq = useDebounce(q, 160);
  const { data: reqData } = useQuery(
    {
      queryKey: ["paymentRequests", "all"],
      queryFn: () => crm.api("/payments/requests"),
    },
    crmCache,
  );
  const { data: quotData } = useQuery(
    {
      queryKey: ["quotations"],
      queryFn: () => crm.api("/quotations"),
    },
    crmCache,
  );
  const reqsByLead = useMemo(() => {
    const m = new Map();
    for (const r of reqData?.requests || []) {
      if (!r.leadId) continue;
      const arr = m.get(r.leadId) || [];
      arr.push(r);
      m.set(r.leadId, arr);
    }
    for (const arr of m.values())
      arr.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return m;
  }, [reqData]);
  const quotsByLead = useMemo(() => {
    const m = new Map();
    for (const q of quotData?.quotations || []) {
      if (!q.leadId) continue;
      const arr = m.get(q.leadId) || [];
      arr.push(q);
      m.set(q.leadId, arr);
    }
    for (const arr of m.values())
      arr.sort(
        (a, b) =>
          (b.sentAt || b.updatedAt || b.createdAt || 0) -
          (a.sentAt || a.updatedAt || a.createdAt || 0),
      );
    return m;
  }, [quotData]);
  const payByLead = useMemo(() => {
    const m = new Map();
    for (const p of crm.payments || []) {
      const cur = m.get(p.leadId) || { total: 0, list: [] };
      cur.total += +p.amount || 0;
      cur.list.push(p);
      m.set(p.leadId, cur);
    }
    for (const cur of m.values()) {
      cur.list.sort(
        (a, b) => new Date(b.at || 0).getTime() - new Date(a.at || 0).getTime(),
      );
      cur.latest = cur.list[0] || null;
    }
    return m;
  }, [crm.payments]);
  const getPayMeta = (leadObj) => {
    const leadId = leadObj.id;
    const pi = payByLead.get(leadId);
    const reqs = reqsByLead.get(leadId) || [];
    const quots = quotsByLead.get(leadId) || [];
    const req = reqs[0] || null;
    const paid = pi?.total || 0;
    const lp0 = pi?.latest || null;
    const latestQuot =
      quots.find((x) => x.status === "Sent" && x.amount > 0) ||
      quots.find((x) => x.amount > 0) ||
      null;
    const latestValue = latestQuot
      ? Number(latestQuot.amount)
      : Number(leadObj.value) || 0;
    const due = Math.max(0, latestValue - paid);
    const reqTs = req?.createdAt || 0;
    const payTs = lp0?.at ? new Date(lp0.at).getTime() : 0;
    const latestIsPay = payTs > reqTs && lp0;
    const status = latestIsPay
      ? "Approved"
      : req?.status || (paid > 0 ? "Approved" : "");
    const utr =
      (latestIsPay
        ? lp0?.note?.match(/UTR:\s*([A-Za-z0-9_-]+)/i)?.[1] || ""
        : req?.utr) ||
      req?.utr ||
      lp0?.note?.match(/UTR:\s*([A-Za-z0-9_-]+)/i)?.[1] ||
      "";
    const amount = latestIsPay
      ? +lp0.amount || 0
      : req
        ? Number(req.amount) || 0
        : paid;
    const history = [
      ...reqs.map((r) => ({
        key: `req-${r.id}`,
        at: r.createdAt || 0,
        amount: Number(r.amount) || 0,
        status: r.status || "Pending",
        utr: r.utr || "",
        method: r.scan?.app || r.method || "UPI",
        paidBy: r.scan?.payerName || r.payerName || r.payerEmail || "-",
        req: r,
        lp0: null,
      })),
      ...(pi?.list || [])
        .filter((p) => {
          const pUtr = p.note?.match(/UTR:\s*([A-Za-z0-9_-]+)/i)?.[1] || "";
          return !pUtr || !reqs.some((r) => r.utr === pUtr);
        })
        .map((p) => ({
          key: `pay-${p.id}`,
          at: new Date(p.at || 0).getTime(),
          amount: Number(p.amount) || 0,
          status: "Approved",
          utr: p.note?.match(/UTR:\s*([A-Za-z0-9_-]+)/i)?.[1] || "",
          method: p.method || "UPI",
          paidBy: p.note || "-",
          req: null,
          lp0: p,
        })),
    ].sort((a, b) => (b.at || 0) - (a.at || 0));
    return {
      paid,
      latestValue,
      due,
      lp0,
      req,
      status,
      utr,
      amount,
      quots,
      history,
    };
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
    for (const a of crm.acts || [])
      if (a.leadId && a.type !== "chat" && !m.has(a.leadId)) m.set(a.leadId, a);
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
      if (prF === "__none__" && l.followPriority) return false;
      if (prF && prF !== "__none__" && l.followPriority !== prF) return false;
      if (
        adF &&
        (adById.get(l.adId)?.adset || adById.get(l.adId)?.ad || "") !== adF
      )
        return false;
      if (
        ql &&
        !(l.name + " " + l.phone + " " + (l.email || ""))
          .toLowerCase()
          .includes(ql)
      )
        return false;
      if (extraF?.openOnly && !isOpen(l)) return false;
      if (extraF?.hasPaid && !(payByLead.get(l.id)?.total > 0)) return false;
      if (
        extraF?.followToday &&
        (!isOpen(l) || followDay(l.follow) !== todayStr)
      )
        return false;
      if (
        extraF?.followOverdue &&
        (!isOpen(l) || !l.follow || followDay(l.follow) >= todayStr)
      )
        return false;
      if (
        extraF?.source &&
        String(l.source || "").toLowerCase() !==
          String(extraF.source).toLowerCase()
      )
        return false;
      if (crF) {
        const cMs = l.createdAt ? Date.parse(l.createdAt) : 0;
        const cDay = cMs
          ? new Date(cMs + 19800000).toISOString().slice(0, 10)
          : "";
        if (crF === "today" && cDay !== todayStr) return false;
        if (crF === "yesterday" && cDay !== yestStr) return false;
        if (crF === "7d" && (!cMs || nowMs - cMs > 7 * 86400000)) return false;
        if (crF === "30d" && (!cMs || nowMs - cMs > 30 * 86400000))
          return false;
        if (crF === "month" && !cDay.startsWith(monthPrefix)) return false;
      }
      return true;
    });
    const ts = (l) => (l.createdAt ? Date.parse(l.createdAt) : 0) || 0;
    return [...list].sort((a, b) => {
      if (sortBy === "oldest") return ts(a) - ts(b);
      if (sortBy === "follow")
        return (a.follow || "9999-99-99").localeCompare(
          b.follow || "9999-99-99",
        );
      if (sortBy === "value_desc") return (+b.value || 0) - (+a.value || 0);
      if (sortBy === "name") return (a.name || "").localeCompare(b.name || "");
      return ts(b) - ts(a);
    });
  }, [crm.leads, o, st, prF, adF, crF, extraF, sortBy, adById, dq, payByLead]);
  const pg = usePagination(rows, 20);
  const selSet = useMemo(() => new Set(selIds), [selIds]);
  const selectedLeads = useMemo(
    () => crm.leads.filter((l) => selSet.has(l.id)),
    [crm.leads, selSet],
  );
  const toggleSel = (id) =>
    setSelIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  const allPagedSelected =
    pg.pagedItems.length > 0 && pg.pagedItems.every((l) => selSet.has(l.id));
  const toggleAllPaged = () => {
    const ids = pg.pagedItems.map((l) => l.id);
    if (allPagedSelected)
      setSelIds((prev) => prev.filter((x) => !ids.includes(x)));
    else setSelIds((prev) => [...new Set([...prev, ...ids])]);
  };
  return (
    <>
      <PageHead title="Leads" count={crm.leads.length}>
        {selectedLeads.length > 0 && (
          <span
            className="btn btn-sm btn-outline-primary d-inline-flex align-items-center gap-1"
            draggable
            style={{ cursor: "grab", borderStyle: "dashed", fontWeight: 600 }}
            onDragStart={(e) =>
              startCrmDrag(e, {
                type: "lead",
                leadId: selectedLeads[0].id,
                name: `${selectedLeads.length} Selected Leads`,
                phone: selectedLeads[0].phone,
                email: selectedLeads[0].email,
                items: selectedLeads.map((x) => ({
                  type: "lead",
                  leadId: x.id,
                  name: x.name,
                  phone: x.phone,
                  email: x.email,
                  stage: x.stage,
                  source: x.source,
                })),
              })
            }
            onDragEnd={clearCrmDrag}
            title="Drag selected leads to WhatsApp Web (Broadcast), Gmail, Follow-ups, Trash, or Drop Dock"
          >
            <i className="ti ti-grip-vertical" />
            Drag {selectedLeads.length} Selected
          </span>
        )}
        <Btn
          i="phone-call"
          onClick={() => {
            if (!selectedLeads.length)
              return toast.error(
                "Select at least 1 lead checkbox to start Auto Call",
              );
            setAc(true);
          }}
        >
          {selectedLeads.length
            ? `Auto Call (${selectedLeads.length})`
            : "Auto Call"}
        </Btn>
        <Btn
          i="package-export"
          onClick={() =>
            csv("leads.csv", [
              [
                "Name",
                "Phone",
                "Owner",
                "Stage",
                "Value",
                "Follow-up",
                "Created",
              ],
              ...rows.map((l) => [
                l.name,
                l.phone,
                l.owner,
                l.stage,
                l.value,
                l.follow,
                l.createdAt
                  ? new Date(l.createdAt).toLocaleString("en-IN")
                  : "",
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
          <DynamicSelect
            sm
            ariaLabel="Owner"
            value={o}
            onChange={setO}
            options={[{ value: "", label: "All owners" }, ...OWNERS.map((x) => ({ value: x, label: x }))]}
          />
          <DynamicSelect
            sm
            ariaLabel="Stage"
            value={st}
            onChange={setSt}
            options={[{ value: "", label: "All stages" }, ...STAGES.map((x) => ({ value: x, label: x === "Contacted" ? "Connected" : x }))]}
          />
          <DynamicSelect
            sm
            ariaLabel="Priority"
            value={prF}
            onChange={setPrF}
            options={[
              { value: "", label: "All priorities" },
              ...PRIORITIES.map((x) => ({ value: x, label: x })),
              { value: "__none__", label: "No priority" },
            ]}
          />
          <DynamicSelect
            sm
            ariaLabel="Ad Set"
            value={adF}
            onChange={setAdF}
            options={[{ value: "", label: "All Ad Sets" }, ...adSets.map((x) => ({ value: x, label: x }))]}
          />
          <DynamicSelect
            sm
            ariaLabel="Created filter"
            value={crF}
            onChange={setCrF}
            options={[
              { value: "", label: "Created: All time" },
              { value: "today", label: "Created: Today" },
              { value: "yesterday", label: "Created: Yesterday" },
              { value: "7d", label: "Created: Last 7 days" },
              { value: "30d", label: "Created: Last 30 days" },
              { value: "month", label: "Created: This month" },
            ]}
          />
          <DynamicSelect
            sm
            ariaLabel="Sort leads"
            value={sortBy}
            onChange={setSortBy}
            options={[
              { value: "newest", label: "Sort: Newest first" },
              { value: "oldest", label: "Sort: Oldest first" },
              { value: "follow", label: "Sort: Follow-up date" },
              { value: "value_desc", label: "Sort: Value (High → Low)" },
              { value: "name", label: "Sort: Name (A → Z)" },
            ]}
          />
          {pg.pagedItems.length > 0 && (
            <button
              type="button"
              className={
                "btn btn-sm " +
                (selIds.length > 0 ? "btn-outline-danger" : "btn-outline-light")
              }
              onClick={() =>
                selIds.length > 0 ? setSelIds([]) : toggleAllPaged()
              }
            >
              {selIds.length > 0 ? `Clear (${selIds.length})` : "Select Page"}
            </button>
          )}
        </div>
      </div>
      {rows.length ? (
        <>
          <DataTable
            head={[
              "Select",
              "Lead",
              "Phone",
              "Owner",
              "Stage",
              "Priority",
              "Value",
              "Payment Status",
              "UTR No.",
              "Total Paid",
              "Due",
              "Follow-up",
              "Created",
              "Action",
            ]}
            renderCard={(row) => {
              const l = pg.pagedItems.find((x) => x.id === row.key);
              if (!l) return null;
              const pm = getPayMeta(l);
              const paid = pm.paid;
              const hasEst = crm.inv.some(
                (d) =>
                  d.leadId === l.id &&
                  d.type === "Estimate" &&
                  d.status !== "Converted",
              );
              const checked = selIds.includes(l.id);
              const la = lastActByLead.get(l.id);
              const od = isOpen(l) && l.follow && followDay(l.follow) < t;
              const stCls =
                pm.status === "Approved"
                  ? "success"
                  : pm.status === "Rejected"
                    ? "danger"
                    : "warning";
              const rowBg = PRIO_META[l.followPriority]?.rowBg;
              return (
                <div
                  key={l.id}
                  className="card crm-dt-card mb-0 border shadow-sm h-100 crm-click"
                  style={rowBg ? { backgroundColor: rowBg } : undefined}
                  onClick={() => openLead(l.id)}
                >
                  <div className="crm-dt-card-body">
                    <div className="crm-dt-card-head">
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          minWidth: 0,
                          flex: 1,
                        }}
                      >
                        <div
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSel(l.id);
                          }}
                          style={{ flexShrink: 0 }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            aria-label={`Select ${l.name}`}
                            onChange={() => {}}
                            style={{
                              width: 17,
                              height: 17,
                              cursor: "pointer",
                              accentColor: "#e41f07",
                              margin: 0,
                            }}
                          />
                        </div>
                        <Avatar n={l.name} />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="fw-semibold text-truncate">
                            {l.name}
                          </div>
                          <small className="text-muted d-block text-truncate">
                            {adById.get(l.adId)?.adset ||
                              adById.get(l.adId)?.ad ||
                              l.source ||
                              "Manual"}{" "}
                            · {l.owner}
                          </small>
                        </div>
                      </div>
                      <div className="text-end flex-shrink-0">
                        <Badge s={l.stage} />
                        <div className="fw-bold fs-13 mt-1">{inr(l.value)}</div>
                      </div>
                    </div>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                        gap: "8px 10px",
                        padding: "10px 14px",
                        fontSize: 12.5,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 6,
                          minWidth: 0,
                        }}
                      >
                        <i className="ti ti-phone text-success flex-shrink-0" />
                        <a
                          href={`tel:+91${last10(l.phone)}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            crm.startCall?.(l);
                          }}
                          className="text-dark text-truncate"
                          style={{ textDecoration: "none" }}
                        >
                          {fmtPhone(l.phone)}
                        </a>
                      </div>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "flex-end",
                          gap: 5,
                          minWidth: 0,
                        }}
                        className={od ? "text-danger fw-medium" : "text-muted"}
                      >
                        <i className="ti ti-calendar-due flex-shrink-0" />
                        <span className="text-truncate">
                          {fmtFollow(l.follow) || "No follow-up"}
                        </span>
                      </div>
                      {pm.status && (
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 6,
                            flexWrap: "wrap",
                            gridColumn: "1 / -1",
                          }}
                        >
                          <span className={`badge badge-soft-${stCls}`}>
                            {pm.status}
                          </span>
                          {pm.amount > 0 && (
                            <b className="text-success small">
                              {inr(pm.amount)}
                            </b>
                          )}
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
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent:
                              paid > 0 ? "flex-end" : "flex-start",
                            gap: 5,
                            gridColumn: paid > 0 ? "auto" : "1 / -1",
                          }}
                          className="text-muted"
                        >
                          <i className="ti ti-clock flex-shrink-0" />
                          <span>
                            {new Date(l.createdAt).toLocaleDateString("en-IN", {
                              day: "2-digit",
                              month: "short",
                            })}{" "}
                            ·{" "}
                            {new Date(l.createdAt).toLocaleTimeString("en-IN", {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                      )}
                    </div>
                    {la?.text && (
                      <div style={{ padding: "0 14px 10px" }}>
                        <div
                          className="px-2 py-1 rounded bg-light text-muted"
                          style={{
                            fontSize: 11.5,
                            display: "-webkit-box",
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden",
                          }}
                        >
                          {la.text}
                        </div>
                      </div>
                    )}
                    <div
                      className="crm-dt-card-foot"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <PriorityDropdown
                        small
                        value={l.followPriority || ""}
                        onChange={(v) => crm.updateLead(l.id, { followPriority: v })}
                      />
                      <a
                        href={`tel:+91${last10(l.phone)}`}
                        onClick={() => crm.startCall?.(l)}
                        className="btn btn-sm btn-outline-light shadow"
                        title="Call"
                      >
                        <i className="ti ti-phone-call text-success" />
                      </a>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-light shadow"
                        onClick={() => setEd(l)}
                        title="Edit Lead"
                      >
                        <i className="ti ti-edit" />
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-light shadow"
                        onClick={() => setEst(l)}
                        title="Send Estimate"
                      >
                        <i className="ti ti-file-report me-1" />
                        Estimate
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-danger"
                        onClick={() => {
                          setDelCode(mkDelCode());
                          setDelInp("");
                          setDelL(l);
                        }}
                        title="Delete lead"
                      >
                        <i className="ti ti-trash" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            }}
          >
            {pg.pagedItems.map((l) => {
              const pm = getPayMeta(l);
              const stCls =
                pm.status === "Approved"
                  ? "success"
                  : pm.status === "Rejected"
                    ? "danger"
                    : "warning";
              const hasEst = estLeads.has(l.id);
              const checked = selSet.has(l.id);
              const rowBg = PRIO_META[l.followPriority]?.rowBg;
              return (
                <Tr
                  key={l.id}
                  style={rowBg ? { backgroundColor: rowBg } : undefined}
                  draggable
                  onDragStart={(e) => {
                    const batch =
                      selIds.includes(l.id) && selIds.length > 1
                        ? selectedLeads.map((x) => ({
                            type: "lead",
                            leadId: x.id,
                            name: x.name,
                            phone: x.phone,
                            email: x.email,
                            stage: x.stage,
                            source: x.source,
                          }))
                        : null;
                    startCrmDrag(e, {
                      type: "lead",
                      leadId: l.id,
                      name: l.name,
                      phone: l.phone,
                      email: l.email,
                      stage: l.stage,
                      source: l.source,
                      items: batch,
                    });
                  }}
                  onDragEnd={clearCrmDrag}
                  onDragOver={(e) => {
                    e.preventDefault();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const files = e.dataTransfer?.files;
                    if (files && files.length > 0) {
                      const fn = files[0].name;
                      if (
                        window.confirm(
                          `Attach file "${fn}" note to "${l.name}"?`,
                        )
                      ) {
                        crm.logAct(
                          l.id,
                          "note",
                          `Attached file: ${fn}`,
                          "",
                          l.follow || day(1),
                        );
                        toast.success(`Attached "${fn}" to ${l.name}`);
                      }
                      return;
                    }
                    const item = readCrmDrag(e);
                    clearCrmDrag();
                    if (!item) return;
                    if (item.type === "member" && crm.isAdmin && item.name) {
                      if (
                        window.confirm(`Assign "${l.name}" to ${item.name}?`)
                      ) {
                        crm.updateLead(l.id, { owner: item.name });
                        toast.success(`Assigned "${l.name}" to ${item.name}`);
                      }
                      return;
                    }
                    if (
                      item.type === "lead" &&
                      item.leadId &&
                      item.leadId !== l.id
                    ) {
                      const src = crm.leads.find((x) => x.id === item.leadId);
                      if (src) setMergePair({ primary: l, secondary: src });
                    }
                  }}
                  onClick={() => openLead(l.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setCtxMenu({
                      x: e.clientX,
                      y: e.clientY,
                      items: [
                        {
                          icon: "eye",
                          label: "Open Lead Detail",
                          onClick: () => openLead(l.id),
                        },
                        {
                          icon: "edit",
                          label: "Edit Lead",
                          onClick: () => setEd(l),
                        },
                        {
                          icon: "file-report",
                          label: "Send Estimate",
                          onClick: () => setEst(l),
                        },
                        {
                          icon: "file-text",
                          label: "Send Quotation",
                          onClick: () =>
                            go?.("quotations", { quotLeadId: l.id }),
                        },
                        {
                          icon: "phone-call",
                          label: "Call Lead",
                          onClick: () => crm.startCall?.(l),
                        },
                        {
                          icon: "video",
                          label: "Schedule Google Meet",
                          onClick: () => setMeetL(l),
                        },
                        {
                          icon: "bolt",
                          label: "Send to… (Ctrl+K)",
                          onClick: () =>
                            window.dispatchEvent(
                              new CustomEvent("crm-send-to", {
                                detail: {
                                  type: "lead",
                                  leadId: l.id,
                                  name: l.name,
                                  phone: l.phone,
                                  email: l.email,
                                  stage: l.stage,
                                  source: l.source,
                                },
                              }),
                            ),
                        },
                        ...(l.stage !== "Lost"
                          ? [
                              {
                                icon: "ban",
                                label: "Not Interested",
                                danger: true,
                                onClick: () => {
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
                                },
                              },
                            ]
                          : []),
                        {
                          icon: "trash",
                          label: "Delete Lead",
                          danger: true,
                          onClick: () => {
                            setDelCode(mkDelCode());
                            setDelInp("");
                            setDelL(l);
                          },
                        },
                      ],
                    });
                  }}
                >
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
                    <span
                      className="d-flex align-items-start"
                      onMouseEnter={preloadLeadDetail}
                      onTouchStart={preloadLeadDetail}
                    >
                      <Avatar n={l.name} />
                      <div>
                        <div className="fw-medium">{l.name}</div>
                        {(l.adId || l.source) && (
                          <small className="text-muted d-block">
                            {adById.get(l.adId)?.adset ||
                              adById.get(l.adId)?.ad ||
                              l.source}
                          </small>
                        )}
                        {lastActByLead.get(l.id) && (
                          <small
                            className="text-muted d-block text-truncate"
                            style={{ maxWidth: 220, overflow: "hidden" }}
                          >
                            {lastActByLead.get(l.id).by}:{" "}
                            {lastActByLead.get(l.id).text}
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
                  <Td>
                    <div onClick={(e) => e.stopPropagation()}>
                      <PriorityDropdown
                        small
                        value={l.followPriority || ""}
                        onChange={(v) => crm.updateLead(l.id, { followPriority: v })}
                      />
                    </div>
                  </Td>
                  <Td>
                    {pm.quots.length > 0 ? (
                      <button
                        type="button"
                        className="btn btn-link btn-sm p-0 fw-semibold text-dark text-decoration-underline"
                        onClick={(e) => {
                          e.stopPropagation();
                          setQuotHistory({ lead: l, quots: pm.quots });
                        }}
                        title="Click to view quotation history & PDFs"
                      >
                        {inr(pm.latestValue)}
                      </button>
                    ) : (
                      inr(pm.latestValue)
                    )}
                  </Td>
                  <Td>
                    {pm.status ? (
                      <div
                        role="button"
                        tabIndex={0}
                        style={{ cursor: "pointer" }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setPayHistory({ lead: l, history: pm.history });
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.stopPropagation();
                            setPayHistory({ lead: l, history: pm.history });
                          }
                        }}
                        title="Click to view all payments history"
                      >
                        <span className={`badge badge-soft-${stCls}`}>
                          {pm.status}
                        </span>
                        {pm.amount > 0 && (
                          <div className="fw-semibold text-success small mt-1">
                            {inr(pm.amount)}
                          </div>
                        )}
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
                  <Td>
                    {pm.paid > 0 ? (
                      <b className="text-success">{inr(pm.paid)}</b>
                    ) : (
                      <span className="text-muted">-</span>
                    )}
                  </Td>
                  <Td>
                    {pm.latestValue > 0 ? (
                      <b
                        className={pm.due > 0 ? "text-danger" : "text-success"}
                      >
                        {inr(pm.due)}
                      </b>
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
                        <div>
                          {new Date(l.createdAt).toLocaleDateString("en-IN", {
                            day: "2-digit",
                            month: "short",
                            year: "2-digit",
                          })}
                        </div>
                        <div className="text-muted">
                          {new Date(l.createdAt).toLocaleTimeString("en-IN", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </div>
                      </div>
                    ) : (
                      <span className="text-muted">-</span>
                    )}
                  </Td>
                  <Td>
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 6,
                        width: 92,
                      }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        className="btn btn-sm px-2 text-nowrap d-inline-flex align-items-center justify-content-center gap-1"
                        style={{
                          width: "100%",
                          height: 28,
                          border: "1px solid #cbd5e1",
                          background: "#f8fafc",
                          color: "#0f172a",
                          borderRadius: 6,
                          fontSize: 12,
                          fontWeight: 500,
                        }}
                        onClick={() => setEst(l)}
                        title="Send Estimate"
                      >
                        <i className="ti ti-file-report text-warning" />
                        Estimate
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm px-2 text-nowrap d-inline-flex align-items-center justify-content-center gap-1"
                        style={{
                          width: "100%",
                          height: 28,
                          border: "1px solid #bfdbfe",
                          background: "#eff6ff",
                          color: "#1d4ed8",
                          borderRadius: 6,
                          fontSize: 12,
                          fontWeight: 500,
                        }}
                        onClick={() => go?.("quotations", { quotLeadId: l.id })}
                        title="Send Quotation"
                      >
                        <i className="ti ti-file-text" />
                        Quote
                      </button>
                    </div>
                  </Td>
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
      ) : (
        <div className="card">
          <Empty t="No leads found." />
        </div>
      )}
      <RowContextMenu menu={ctxMenu} onClose={() => setCtxMenu(null)} />
      {nw && <LeadForm crm={crm} onClose={() => setNw(false)} />}
      {ed && <LeadForm crm={crm} lead={ed} onClose={() => setEd(null)} />}
      {imp && <LeadImportModal crm={crm} onClose={() => setImp(false)} />}
      {est && (
        <EstimateModal
          lead={est}
          crm={crm}
          forceNew
          onClose={() => setEst(null)}
        />
      )}
      {meetL && (
        <MeetModal lead={meetL} crm={crm} onClose={() => setMeetL(null)} />
      )}
      {mergePair && (
        <MergeLeadsModal
          primary={mergePair.primary}
          secondary={mergePair.secondary}
          crm={crm}
          onClose={() => setMergePair(null)}
        />
      )}
      {ac && (
        <AutoCallModal
          leads={selectedLeads}
          crm={crm}
          onClose={() => setAc(false)}
        />
      )}
      <PaymentDetailModal
        detail={payDetail}
        onClose={() => setPayDetail(null)}
        onOpenLead={openLead}
      />
      {payHistory && (
        <Modal
          title={`Payments History — ${payHistory.lead?.name || "Client"}`}
          wide
          onClose={() => setPayHistory(null)}
        >
          {payHistory.history.length ? (
            <div className="border rounded overflow-hidden">
              <div className="px-3 py-2 bg-light border-bottom d-flex justify-content-between align-items-center flex-wrap gap-2">
                <small className="text-muted fw-semibold">
                  Total Transactions: <b>{payHistory.history.length}</b>
                </small>
                <small className="text-success fw-bold">
                  Approved Total:{" "}
                  {inr(
                    payHistory.history
                      .filter((x) => x.status === "Approved")
                      .reduce((s, x) => s + (x.amount || 0), 0),
                  )}
                </small>
              </div>
              <DataTable
                head={[
                  "Date & Time",
                  "Amount",
                  "Status",
                  "UTR No.",
                  "Method",
                  "Paid By",
                ]}
              >
                {payHistory.history.map((h) => {
                  const cls =
                    h.status === "Approved"
                      ? "success"
                      : h.status === "Rejected"
                        ? "danger"
                        : "warning";
                  return (
                    <Tr
                      key={h.key}
                      onClick={() => {
                        setPayHistory(null);
                        setPayDetail({
                          lead: payHistory.lead,
                          req: h.req,
                          lp0: h.lp0,
                          status: h.status,
                          utr: h.utr,
                          amount: h.amount,
                        });
                      }}
                    >
                      <Td className="text-nowrap">
                        {h.at ? new Date(h.at).toLocaleString("en-IN") : "-"}
                      </Td>
                      <Td>
                        <b className="text-success">{inr(h.amount)}</b>
                      </Td>
                      <Td>
                        <span className={`badge badge-soft-${cls}`}>
                          {h.status}
                        </span>
                      </Td>
                      <Td>
                        {h.utr ? (
                          <button
                            type="button"
                            className="btn btn-link btn-sm p-0 fw-semibold text-primary text-decoration-underline"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPayHistory(null);
                              setPayDetail({
                                lead: payHistory.lead,
                                req: h.req,
                                lp0: h.lp0,
                                status: h.status,
                                utr: h.utr,
                                amount: h.amount,
                              });
                            }}
                          >
                            {h.utr}
                          </button>
                        ) : (
                          "-"
                        )}
                      </Td>
                      <Td>
                        <span className="badge badge-soft-info">
                          {h.method}
                        </span>
                      </Td>
                      <Td className="text-muted">{h.paidBy}</Td>
                    </Tr>
                  );
                })}
              </DataTable>
            </div>
          ) : (
            <Empty t="No payments recorded yet." />
          )}
        </Modal>
      )}
      {quotHistory && (
        <Modal
          title={`Quotation History — ${quotHistory.lead?.name || "Client"}`}
          wide
          onClose={() => setQuotHistory(null)}
        >
          {quotHistory.quots.length ? (
            <div className="border rounded overflow-hidden">
              <div className="px-3 py-2 bg-light border-bottom d-flex justify-content-between align-items-center flex-wrap gap-2">
                <small className="text-muted fw-semibold">
                  Total Quotations: <b>{quotHistory.quots.length}</b>
                </small>
                <small className="text-primary fw-bold">
                  Latest Value: {inr(quotHistory.quots[0]?.amount || 0)}
                </small>
              </div>
              <DataTable
                head={[
                  "Date & Time",
                  "Title",
                  "Amount",
                  "Status",
                  "Sent Via",
                  "PDF",
                ]}
              >
                {quotHistory.quots.map((qt) => (
                  <Tr key={qt.id}>
                    <Td className="text-nowrap">
                      {new Date(
                        qt.sentAt || qt.updatedAt || qt.createdAt,
                      ).toLocaleString("en-IN")}
                    </Td>
                    <Td className="fw-semibold">{qt.title}</Td>
                    <Td>
                      <b className="text-primary">{inr(qt.amount)}</b>
                    </Td>
                    <Td>
                      <Badge s={qt.status} />
                    </Td>
                    <Td>
                      {Array.isArray(qt.sentVia) && qt.sentVia.length
                        ? qt.sentVia.join(", ")
                        : "-"}
                    </Td>
                    <Td>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-primary py-0 px-2"
                        onClick={(e) => {
                          e.stopPropagation();
                          downloadQuotationPdf({
                            title: qt.title,
                            amount: qt.amount,
                            leadName: quotHistory.lead?.name || "",
                            html: qt.html,
                            plainText: qt.plainText,
                          });
                        }}
                      >
                        <i className="ti ti-download me-1" />
                        PDF
                      </button>
                    </Td>
                  </Tr>
                ))}
              </DataTable>
            </div>
          ) : (
            <Empty t="No quotations sent yet." />
          )}
        </Modal>
      )}
      <DeleteLeadModal lead={delL} crm={crm} onClose={() => setDelL(null)} />
    </>
  );
}
