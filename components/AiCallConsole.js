"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "../lib/toast";
import { Btn, DynamicSelect, Field, Pri } from "./ui";

function normalizeClientE164(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  return "";
}

export default function AiCallConsole() {
  const [provider, setProvider] = useState("whatsapp");
  const [query, setQuery] = useState("");
  const [leads, setLeads] = useState([]);
  const [selectedLead, setSelectedLead] = useState(null);
  const [typedPhone, setTypedPhone] = useState("");

  const [callState, setCallState] = useState("idle"); // idle | queued | ringing | connected | ended | failed
  const [failReason, setFailReason] = useState("");
  const [activeCall, setActiveCall] = useState(null);
  const [transcript, setTranscript] = useState([]);
  const [history, setHistory] = useState([]);
  const [loadingHist, setLoadingHist] = useState(true);
  const [histFilter, setHistFilter] = useState("");
  const wsRef = useRef(null);

  const loadHistory = async () => {
    setLoadingHist(true);
    try {
      const r = await fetch("/api/calls?limit=30");
      if (r.ok) {
        const d = await r.json();
        setHistory(Array.isArray(d?.calls) ? d.calls : Array.isArray(d) ? d : []);
      }
    } catch {}
    setLoadingHist(false);
  };

  useEffect(() => {
    loadHistory();
    return () => {
      try { wsRef.current?.close(); } catch {}
    };
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setLeads([]);
      return;
    }
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/leads?search=${encodeURIComponent(q)}&limit=8`);
        if (r.ok) {
          const d = await r.json();
          setLeads(Array.isArray(d?.leads) ? d.leads : Array.isArray(d) ? d : []);
        }
      } catch {}
    }, 250);
    return () => clearTimeout(t);
  }, [query]);

  const effectivePhone = useMemo(
    () => normalizeClientE164(selectedLead?.phone || typedPhone),
    [selectedLead, typedPhone],
  );
  const isBlockedDnc = Boolean(selectedLead?.doNotCall || selectedLead?.optedOut);

  const attachCallWs = (wsPath) => {
    if (!wsPath) return;
    try { wsRef.current?.close(); } catch {}
    const proto = window.location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${proto}://${window.location.host}${wsPath}`);
    wsRef.current = ws;
    ws.onmessage = (ev) => {
      if (typeof ev.data !== "string") return;
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === "call_state") {
          setCallState(msg.state || "ringing");
          if (msg.state === "ended") loadHistory();
        } else if (msg.type === "transcript" && msg.text) {
          setTranscript((prev) => [...prev, { role: msg.role || "ai", text: msg.text, at: new Date().toLocaleTimeString() }]);
        }
      } catch {}
    };
  };

  const startCall = async () => {
    if (!effectivePhone) return toast.error("Enter a valid 10-digit or +91 phone number");
    if (isBlockedDnc) return toast.error("Blocked: Do-Not-Call / Opted Out");
    setCallState("queued");
    setFailReason("");
    setTranscript([]);
    try {
      const r = await fetch("/api/calls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leadId: selectedLead?.id || "",
          phone: effectivePhone,
          provider,
        }),
      });
      const d = await r.json();
      if (!r.ok || !d?.ok) {
        setCallState("failed");
        setFailReason(d?.reason || d?.error || "Failed to place call");
        toast.error(d?.reason || d?.error || "Call failed");
        return;
      }
      setActiveCall(d);
      setCallState(d.status || "ringing");
      if (d.wsPath) attachCallWs(d.wsPath);
      toast.success(`Calling ${d.phone} via ${provider.toUpperCase()}`);
      loadHistory();
    } catch (e) {
      setCallState("failed");
      setFailReason(e.message || "Network error");
    }
  };

  const endCall = async () => {
    if (!activeCall) return;
    try {
      await fetch("/api/calls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "hangup",
          provider: activeCall.provider || provider,
          callId: activeCall.callId,
          phone: activeCall.phone || effectivePhone,
          leadId: selectedLead?.id || "",
        }),
      });
      setCallState("ended");
      loadHistory();
    } catch {}
  };

  const filteredHistory = useMemo(() => {
    const q = histFilter.trim().toLowerCase();
    if (!q) return history;
    return history.filter(
      (c) =>
        String(c.lead || "").toLowerCase().includes(q) ||
        String(c.clientNumber || "").toLowerCase().includes(q) ||
        String(c.status || "").toLowerCase().includes(q),
    );
  }, [history, histFilter]);

  return (
    <div style={{ minHeight: "100vh", background: "var(--bg)", color: "var(--txt)", padding: "24px 18px" }}>
      <div style={{ maxWidth: 1080, margin: "0 auto", display: "flex", flexDirection: "column", gap: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontWeight: 700, fontSize: 22 }}>AI Call Console</h2>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--mut)" }}>
              Place AI voice calls via WhatsApp or Exotel to any CRM lead or +91 number
            </p>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <Link href="/calling" className="btn btn-sm btn-outline-secondary">WhatsApp QR</Link>
            <Link href="/calls" className="btn btn-sm btn-outline-secondary">← All Calls</Link>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16 }}>
          {/* Dialer Card */}
          <div className="p-3 rounded border" style={{ background: "var(--card)", borderColor: "var(--brd)" }}>
            <h5 className="mb-3 fw-semibold">1. Select Target &amp; Provider</h5>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <Field l="Provider">
                <DynamicSelect
                  value={provider}
                  onChange={setProvider}
                  options={[
                    { value: "whatsapp", label: "WhatsApp AI Calling" },
                    { value: "exotel", label: "Exotel AgentStream AI" },
                  ]}
                />
              </Field>

              <Field l="Search CRM Lead (Name or Phone)">
                <input
                  className="form-control form-control-sm"
                  placeholder="Type lead name or 10-digit phone..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </Field>
              {leads.length > 0 && (
                <div className="border rounded p-1" style={{ maxHeight: 160, overflowY: "auto" }}>
                  {leads.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      className="btn btn-sm btn-link text-start w-100 text-decoration-none"
                      onClick={() => {
                        setSelectedLead(l);
                        setTypedPhone(l.phone || "");
                        setLeads([]);
                        setQuery("");
                      }}
                    >
                      <strong>{l.name || "Unnamed"}</strong> · +91{String(l.phone || "").slice(-10)} · {l.stage || "New"}
                    </button>
                  ))}
                </div>
              )}

              <Field l="Or Type Number (Normalized to +91)">
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <input
                    className="form-control form-control-sm"
                    placeholder="e.g. 9876543210 or +919876543210"
                    value={typedPhone}
                    onChange={(e) => {
                      setTypedPhone(e.target.value);
                      if (selectedLead && e.target.value !== selectedLead.phone) setSelectedLead(null);
                    }}
                  />
                  {selectedLead && (
                    <Btn onClick={() => { setSelectedLead(null); setTypedPhone(""); }}>Clear</Btn>
                  )}
                </div>
              </Field>

              {/* Pre-dial Context & Consent */}
              <div className="p-2 rounded border small" style={{ borderColor: "var(--brd)" }}>
                <div><b>Target Number:</b> {effectivePhone || "Invalid / Not entered"}</div>
                <div><b>Lead:</b> {selectedLead ? `${selectedLead.name} (${selectedLead.stage || "New"})` : "Direct Typed Number"}</div>
                <div>
                  <b>Consent / DNC:</b>{" "}
                  {isBlockedDnc ? (
                    <span className="text-danger fw-semibold">BLOCKED (Do-Not-Call / Opted Out)</span>
                  ) : (
                    <span className="text-success fw-semibold">Allowed</span>
                  )}
                </div>
              </div>

              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <Pri disabled={!effectivePhone || isBlockedDnc || callState === "queued" || callState === "ringing" || callState === "connected"} onClick={startCall}>
                  {callState === "queued" ? "Queuing…" : `Call via ${provider === "exotel" ? "Exotel" : "WhatsApp"}`}
                </Pri>
                {(callState === "ringing" || callState === "connected") && (
                  <button type="button" className="btn btn-sm btn-danger" onClick={endCall}>End Call</button>
                )}
              </div>
            </div>
          </div>

          {/* Live Status & Transcript */}
          <div className="p-3 rounded border" style={{ background: "var(--card)", borderColor: "var(--brd)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <h5 className="m-0 fw-semibold">2. Live Status &amp; Transcript</h5>
              <span className={`badge ${callState === "connected" ? "bg-success" : callState === "failed" ? "bg-danger" : "bg-secondary"}`}>
                {callState.toUpperCase()}
              </span>
            </div>
            {failReason && <div className="alert alert-danger py-1 px-2 small">{failReason}</div>}
            <div className="border rounded p-2 small" style={{ height: 240, overflowY: "auto", borderColor: "var(--brd)" }}>
              {transcript.length === 0 ? (
                <div style={{ color: "var(--mut)" }}>Live transcript will appear here once the call connects…</div>
              ) : (
                transcript.map((t, i) => (
                  <div key={i} className="mb-1">
                    <b>{t.role === "client" ? "Client" : "AI"}:</b> {t.text} <span style={{ color: "var(--mut)", fontSize: 11 }}>({t.at})</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* History */}
        <div className="p-3 rounded border" style={{ background: "var(--card)", borderColor: "var(--brd)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 10, flexWrap: "wrap" }}>
            <h5 className="m-0 fw-semibold">3. Recent Call History &amp; Recordings</h5>
            <input
              className="form-control form-control-sm"
              style={{ maxWidth: 260 }}
              placeholder="Search history..."
              value={histFilter}
              onChange={(e) => setHistFilter(e.target.value)}
            />
          </div>
          {loadingHist ? (
            <div className="small" style={{ color: "var(--mut)" }}>Loading call history…</div>
          ) : (
            <div className="table-responsive">
              <table className="table table-sm align-middle small mb-0">
                <thead>
                  <tr>
                    <th>Lead / Number</th>
                    <th>Direction</th>
                    <th>Duration</th>
                    <th>Status</th>
                    <th>Recording</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredHistory.slice(0, 20).map((c) => (
                    <tr key={c.id}>
                      <td><strong>{c.lead || "Prospect"}</strong><div style={{ color: "var(--mut)" }}>{c.clientNumber}</div></td>
                      <td>{c.direction}</td>
                      <td>{c.duration || 0}s</td>
                      <td>{c.outcome || c.status || "-"}</td>
                      <td>{c.rec ? <audio controls preload="none" src={c.rec} style={{ height: 28 }} /> : <span style={{ color: "var(--mut)" }}>-</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
