"use client";
import { useEffect, useRef, useState } from "react";
import { inr, USE_API } from "../lib/store";
import { preloadPage, preloadLeadDetail } from "../lib/preload";
import { Badge } from "./ui";

const PAGES = [
  ["dashboard", "Dashboard"],
  ["leads", "Leads"],
  // ['inbox', 'WhatsApp Inbox'],
  ["waweb", "WhatsApp Web"],
  ["gmail", "Gmail"],
  ["pipeline", "Pipeline"],
  ["follow", "Follow-ups"],
  ["calls", "Calls"],
  ["tree", "Number Tree"],
  ["billing", "Billing"],
  ["upiPayments", "Payments"],
  ["quotations", "Quotations"],
  ["adreport", "Ad Report"],
  ["users", "Team & Numbers"],
  ["integrations", "Integrations"],
  ["notifications", "Notifications"],
  ["trash", "Trash"],
];

function editDist(a, b) {
  const m = a.length,
    n = b.length;
  if (!m) return n;
  if (!n) return m;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[m][n];
}

function isSubseq(q, s) {
  let i = 0;
  for (let j = 0; j < s.length && i < q.length; j++) if (s[j] === q[i]) i++;
  return i === q.length;
}

function fuzzyScore(text, query) {
  const hay = String(text || "").toLowerCase();
  const q = String(query || "")
    .trim()
    .toLowerCase();
  if (!q || !hay) return 0;
  if (hay.includes(q)) return hay.startsWith(q) ? 100 : 90;
  const qTokens = q.split(/\s+/).filter(Boolean);
  const words = hay.split(/[^a-z0-9]+/).filter(Boolean);
  let total = 0;
  for (const qt of qTokens) {
    if (hay.includes(qt)) {
      total += 80;
      continue;
    }
    let best = 0;
    const maxErr = qt.length <= 3 ? 1 : qt.length <= 6 ? 2 : 3;
    for (const w of words) {
      if (w.startsWith(qt)) {
        best = Math.max(best, 75);
        break;
      }
      const d = editDist(qt, w.slice(0, Math.max(qt.length + 1, w.length)));
      if (d <= maxErr) best = Math.max(best, 70 - d * 12);
      else if (qt.length >= 3 && isSubseq(qt, w)) best = Math.max(best, 45);
    }
    if (!best) return 0;
    total += best;
  }
  return total / qTokens.length;
}

function topMatches(list, toText, query, limit) {
  if (!query) return [];
  return list
    .map((item) => ({ item, score: fuzzyScore(toText(item), query) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.item);
}

export default function HeaderSearch({ crm, openLead, go }) {
  const [q, setQ] = useState("");
  const [dq, setDq] = useState("");
  const [open, setOpen] = useState(false);
  const [ai, setAi] = useState(null);
  const [busy, setBusy] = useState(false);
  const wrap = useRef(null);

  useEffect(() => {
    const t = setTimeout(() => setDq(q.trim()), 180);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    if (!open) return;
    const onK = (e) => {
      if (e.key === "Escape" || e.key === "Esc" || e.keyCode === 27)
        setOpen(false);
    };
    const onM = (e) => {
      if (wrap.current && !wrap.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("keydown", onK, true);
    document.addEventListener("mousedown", onM);
    return () => {
      document.removeEventListener("keydown", onK, true);
      document.removeEventListener("mousedown", onM);
    };
  }, [open]);

  const ql = dq.toLowerCase();
  const leadHits = topMatches(
    crm.leads || [],
    (l) => `${l.name} ${l.phone} ${l.email || ""} ${l.owner} ${l.stage}`,
    ql,
    5,
  );
  const actHits = topMatches(crm.acts || [], (a) => a.text, ql, 4);
  const pageHits = topMatches(
    PAGES.filter(
      ([k]) =>
        crm.isAdmin || !["users", "adreport", "integrations"].includes(k),
    ),
    ([, l]) => l,
    ql,
    3,
  );

  const askAi = async () => {
    const query = q.trim();
    if (!query || !USE_API) return;
    setOpen(true);
    setBusy(true);
    setAi(null);
    try {
      const r = await crm.api("/search", {
        method: "POST",
        body: { q: query },
      });
      setAi(r);
    } catch (e) {
      setAi({ answer: "", matches: [], fallback: e.msg || "AI search failed" });
    }
    setBusy(false);
  };

  const pickLead = (id) => {
    setOpen(false);
    openLead(id);
  };
  const pickPage = (k) => {
    setOpen(false);
    go(k);
  };
  const leadName = (id) =>
    (crm.leads || []).find((l) => l.id === id)?.name || "Lead";

  return (
    <div ref={wrap} className="crm-search-wrap">
      <div className="input-icon input-icon-start position-relative">
        <span className="input-icon-addon text-dark">
          <i className="ti ti-search" />
        </span>
        <input
          type="search"
          className="form-control form-control-sm"
          placeholder="Search leads, notes, or press Enter for AI…"
          value={q}
          onFocus={() => q.trim() && setOpen(true)}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(!!e.target.value.trim());
            setAi(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              askAi();
            }
          }}
          aria-label="Universal search"
        />
      </div>
      {open && q.trim() && (
        <div className="card crm-search-drop">
          <div className="card-body p-2">
            {busy && (
              <div className="p-2 text-muted">
                <small>
                  <i className="ti ti-sparkles me-1" />
                  Searching with AI…
                </small>
              </div>
            )}
            {ai && (
              <div className="p-2 mb-2 rounded bg-light border">
                <small className="fw-semibold d-block mb-1">
                  <i className="ti ti-sparkles me-1 text-primary" />
                  AI Context Search
                </small>
                {ai.answer ? (
                  <p className="mb-2 fs-13" style={{ whiteSpace: "pre-wrap" }}>
                    {ai.answer}
                  </p>
                ) : (
                  <small className="text-muted">
                    {ai.fallback || "No AI answer."}
                  </small>
                )}
                {ai.matches?.map((m) => (
                  <div
                    key={m.leadId}
                    className="p-2 border-top crm-click"
                    onClick={() => pickLead(m.leadId)}
                  >
                    <div className="d-flex justify-content-between align-items-center">
                      <b className="fs-13">{m.name}</b>
                      <Badge s={m.stage} />
                    </div>
                    <small className="text-muted d-block">
                      {m.phone} · {m.owner}
                    </small>
                    {m.reason && (
                      <small className="text-dark">{m.reason}</small>
                    )}
                  </div>
                ))}
              </div>
            )}
            {!!leadHits.length && (
              <div className="mb-2">
                <small className="text-muted px-2 fw-semibold">Leads</small>
                {leadHits.map((l) => (
                  <div
                    key={l.id}
                    className="p-2 border-bottom d-flex justify-content-between align-items-center crm-click"
                    onMouseEnter={preloadLeadDetail}
                    onTouchStart={preloadLeadDetail}
                    onClick={() => pickLead(l.id)}
                  >
                    <div>
                      <b className="fs-13">{l.name}</b>
                      <small className="text-muted d-block">
                        {l.phone} · {l.owner} · {inr(l.value)}
                      </small>
                    </div>
                    <Badge s={l.stage} />
                  </div>
                ))}
              </div>
            )}
            {!!actHits.length && (
              <div className="mb-2">
                <small className="text-muted px-2 fw-semibold">
                  Notes &amp; Calls
                </small>
                {actHits.map((a) => (
                  <div
                    key={a.id}
                    className="p-2 border-bottom crm-click"
                    onClick={() => pickLead(a.leadId)}
                  >
                    <small className="fw-medium d-block text-truncate">
                      {a.text}
                    </small>
                    <small className="text-muted">
                      {leadName(a.leadId)} · {a.type}
                    </small>
                  </div>
                ))}
              </div>
            )}
            {!!pageHits.length && (
              <div>
                <small className="text-muted px-2 fw-semibold">Pages</small>
                {pageHits.map(([k, l]) => (
                  <div
                    key={k}
                    className="p-2 border-bottom crm-click"
                    onClick={() => pickPage(k)}
                  >
                    <small className="fw-medium">{l}</small>
                  </div>
                ))}
              </div>
            )}
            {!busy &&
              !ai &&
              !leadHits.length &&
              !actHits.length &&
              !pageHits.length && (
                <p className="text-muted text-center mb-0 p-2">
                  <small>
                    No instant match. Press <b>Enter</b> or click <b>AI</b> for
                    AI context search.
                  </small>
                </p>
              )}
          </div>
        </div>
      )}
    </div>
  );
}
