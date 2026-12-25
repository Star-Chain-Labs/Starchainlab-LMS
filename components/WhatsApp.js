"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LINES, last10 } from "../lib/store";
import { PageHead, Empty, Avatar, Lnk, Btn } from "./ui";
import { AutoCallModal } from "./Modals";
import { toast } from "../lib/toast";

const tm = (a) =>
  new Date(a).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  });

const dayLabel = (a) => {
  const d = new Date(a),
    now = new Date(),
    today = new Date(now.getFullYear(), now.getMonth(), now.getDate()),
    target = new Date(d.getFullYear(), d.getMonth(), d.getDate()),
    diff = Math.round((today - target) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

export default function WhatsApp({ crm, openLead }) {
  const [line, setLine] = useState(""),
    [chats, setChats] = useState([]),
    [nums, setNums] = useState([]),
    [conn, setConn] = useState(true),
    [sel, setSel] = useState(null),
    [msgs, setMsgs] = useState([]),
    [win, setWin] = useState(false),
    [txt, setTxt] = useState(""),
    [tpl, setTpl] = useState({ name: "", language: "en" }),
    [q, setQ] = useState(""),
    [tab, setTab] = useState("all"),
    [chatSearch, setChatSearch] = useState(false),
    [cq, setCq] = useState(""),
    [acOpen, setAcOpen] = useState(false),
    [er, setEr] = useState(""),
    [bz, setBz] = useState(false),
    end = useRef(null);

  const loadChats = useCallback(async () => {
    try {
      const r = await crm.api(
        "/wa/chats" + (line !== "" ? "?number=" + line : ""),
      );
      setChats(r.chats || []);
      if (Array.isArray(r.numbers)) setNums(r.numbers);
      setConn(r.connected);
    } catch (e) {
      if (!e.net) setEr(e.msg || "");
    }
  }, [line]);

  const loadMsgs = useCallback(async () => {
    if (!sel) return;
    try {
      const r = await crm.api("/wa/chats/" + sel);
      setMsgs(r.messages || []);
      setWin(!!r.windowOpen);
    } catch (e) {
      if (!e.net) setEr(e.msg || "");
    }
  }, [sel]);

  useEffect(() => {
    loadChats();
    const t = setInterval(loadChats, 10000);
    return () => clearInterval(t);
  }, [loadChats]);

  useEffect(() => {
    setMsgs([]);
    setChatSearch(false);
    setCq("");
    loadMsgs();
    const t = setInterval(loadMsgs, 8000);
    return () => clearInterval(t);
  }, [loadMsgs]);

  useEffect(() => {
    end.current?.scrollIntoView?.();
  }, [msgs.length]);

  const send = async () => {
    setEr("");
    const body = win
      ? { leadId: sel, text: txt }
      : { leadId: sel, template: tpl };
    if (win && !txt.trim()) return setEr("Enter a message");
    if (!win && !tpl.name.trim()) return setEr("Enter a template name");
    setBz(true);
    try {
      await crm.api("/wa/send", { method: "POST", body });
      setTxt("");
      await loadMsgs();
      loadChats();
    } catch (e) {
      setEr(e.msg || "Failed to send message");
    }
    setBz(false);
  };

  const numOpts = nums.length
    ? nums.map((n) => ({
        idx: n.idx,
        label: `${n.label || n.display || "WhatsApp #" + (n.idx + 1)}${
          n.display && n.label && n.label !== n.display
            ? " (" + n.display + ")"
            : ""
        }`,
      }))
    : [];

  const filteredChats = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return chats.filter((c) => {
      if (tab === "active" && !c.last) return false;
      if (tab === "open" && !c.windowOpen) return false;
      if (!ql) return true;
      return (c.name + " " + c.phone + " " + (c.last?.body || ""))
        .toLowerCase()
        .includes(ql);
    });
  }, [chats, tab, q]);

  const visibleMsgs = useMemo(() => {
    const ql = cq.trim().toLowerCase();
    if (!ql) return msgs;
    return msgs.filter((m) =>
      String(m.body || "")
        .toLowerCase()
        .includes(ql),
    );
  }, [msgs, cq]);

  const cur = chats.find((c) => c.leadId === sel);
  const open24hLeads = useMemo(() => {
    const ids = new Set(chats.filter((c) => c.windowOpen).map((c) => c.leadId));
    return (crm.leads || []).filter((l) => ids.has(l.id));
  }, [chats, crm.leads]);

  return (
    <>
      <PageHead title="WhatsApp Inbox" count={chats.length}>
        <Btn
          i="phone-call"
          onClick={() => {
            if (!open24hLeads.length)
              return toast.error("No active 24h WhatsApp leads right now");
            setAcOpen(true);
          }}
        >
          Auto Call 24h ({open24hLeads.length})
        </Btn>
        {numOpts.length > 0 && (
          <select
            className="form-select"
            style={{ width: "auto" }}
            value={line}
            onChange={(e) => {
              setLine(e.target.value);
              setSel(null);
            }}
          >
            <option value="">All numbers ({numOpts.length})</option>
            {numOpts.map((n) => (
              <option key={n.idx} value={n.idx}>
                {n.label}
              </option>
            ))}
          </select>
        )}
      </PageHead>

      {!conn && (
        <div className="alert alert-warning">
          <i className="ti ti-plug-off me-1" />
          Not connected: WhatsApp keys are missing in .env. New messages will
          not arrive until configured.
        </div>
      )}

      {er && (
        <div className="alert alert-warning d-flex justify-content-between">
          {er}
          <button
            className="btn btn-sm border-0"
            onClick={() => setEr("")}
            aria-label="Close"
          >
            <i className="ti ti-x" />
          </button>
        </div>
      )}

      <div className="wa-wrap card mb-0">
        {/* Left: WhatsApp Web style Chats Sidebar */}
        <div className="wa-list">
          <div className="wa-side-top">
            <div className="d-flex align-items-center justify-content-between mb-2">
              <h6 className="mb-0 fw-semibold">Chats</h6>
              <small className="text-muted">{filteredChats.length}</small>
            </div>
            <div className="wa-search-box mb-2">
              <i className="ti ti-search text-muted" />
              <input
                type="text"
                placeholder="Search or start a new chat"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
              {q && (
                <button
                  type="button"
                  className="btn btn-sm p-0 border-0 text-muted"
                  onClick={() => setQ("")}
                  aria-label="Clear search"
                >
                  <i className="ti ti-x" />
                </button>
              )}
            </div>
            <div className="wa-pills">
              {[
                ["all", "All"],
                ["active", "Chats"],
                ["open", "24h Active"],
              ].map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  className={"wa-pill" + (tab === k ? " active" : "")}
                  onClick={() => setTab(k)}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="wa-scroll">
            {!filteredChats.length && <Empty t="No chats found." />}
            {filteredChats.map((c) => (
              <div
                key={c.leadId}
                className={"wa-item" + (c.leadId === sel ? " active" : "")}
                onClick={() => setSel(c.leadId)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === "Enter" && setSel(c.leadId)}
              >
                <Avatar n={c.name} />
                <div className="wa-t">
                  <div className="d-flex justify-content-between align-items-center">
                    <strong className="text-truncate">{c.name}</strong>
                    <small className="wa-time ms-2">
                      {c.last?.at ? tm(c.last.at) : ""}
                    </small>
                  </div>
                  <div className="d-flex align-items-center justify-content-between gap-1">
                    <small className="text-muted text-truncate d-block">
                      {c.last ? (
                        <>
                          {c.last.direction === "out" && (
                            <i className="ti ti-checks me-1 text-primary" />
                          )}
                          {c.last.body}
                        </>
                      ) : (
                        `+91 ${last10(c.phone)}`
                      )}
                    </small>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right: WhatsApp Web style Chat Area */}
        <div className="wa-chat">
          {!sel ? (
            <div className="wa-empty">
              <i className="ti ti-brand-whatsapp fs-1 text-muted mb-2 d-block" />
              <h6 className="mb-1">WhatsApp Inbox</h6>
              <small className="text-muted">
                Select a lead from the left to view messages or send a message.
              </small>
            </div>
          ) : (
            <>
              <div className="wa-head d-flex justify-content-between align-items-center">
                <div className="d-flex align-items-center gap-2 min-w-0">
                  <Avatar n={cur?.name || "?"} />
                  <div className="min-w-0">
                    <div className="fw-semibold text-truncate">{cur?.name}</div>
                    <small className="text-muted">
                      +91 {last10(cur?.phone || "")}
                    </small>
                  </div>
                </div>
                <div className="d-flex align-items-center gap-2">
                  {cur?.phone && (
                    <a
                      href={`tel:+91${last10(cur.phone)}`}
                      onClick={() =>
                        crm.startCall?.({
                          id: sel,
                          name: cur.name,
                          phone: cur.phone,
                        })
                      }
                      className="btn btn-sm btn-outline-light"
                      title="Call"
                      aria-label="Call"
                    >
                      <i className="ti ti-phone" />
                    </a>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-light"
                    onClick={() => setChatSearch((s) => !s)}
                    title="Search messages"
                    aria-label="Search messages"
                  >
                    <i className="ti ti-search" />
                  </button>
                  <Lnk onClick={() => openLead(sel)}>Open lead</Lnk>
                </div>
              </div>

              {chatSearch && (
                <div className="px-3 py-2 border-bottom bg-white">
                  <input
                    className="form-control form-control-sm"
                    placeholder="Search in this conversation…"
                    value={cq}
                    onChange={(e) => setCq(e.target.value)}
                    autoFocus
                  />
                </div>
              )}

              <div className="wa-msgs">
                {!visibleMsgs.length ? (
                  <div className="wa-day-pill my-auto">
                    {cq
                      ? "No matching messages"
                      : "No messages yet — send a template below to start"}
                  </div>
                ) : (
                  visibleMsgs.map((m, i) => {
                    const prevDay =
                      i > 0 ? dayLabel(visibleMsgs[i - 1].at) : null;
                    const curDay = dayLabel(m.at);
                    return (
                      <div key={m.id} className="d-flex flex-column">
                        {curDay !== prevDay && (
                          <div className="wa-day-pill">{curDay}</div>
                        )}
                        <div
                          className={
                            "wa-msg " + (m.direction === "out" ? "out" : "in")
                          }
                        >
                          <div className="wa-msg-body">{m.body}</div>
                          <div className="wa-msg-meta">
                            <span>{tm(m.at)}</span>
                            {m.direction === "out" && (
                              <i
                                className={
                                  "ti " +
                                  (m.status === "read"
                                    ? "ti-checks text-primary"
                                    : m.status === "delivered"
                                      ? "ti-checks"
                                      : "ti-check")
                                }
                              />
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={end} />
              </div>

              <div className="wa-send">
                {win ? (
                  <div className="d-flex align-items-center gap-2">
                    <input
                      className="form-control wa-input"
                      placeholder="Type a message"
                      value={txt}
                      maxLength={4000}
                      onChange={(e) => setTxt(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && !bz && send()}
                    />
                    <button
                      type="button"
                      className="btn btn-primary wa-send-btn"
                      disabled={bz}
                      onClick={send}
                      aria-label="Send"
                    >
                      <i className="ti ti-send" />
                    </button>
                  </div>
                ) : (
                  <div>
                    <small className="text-muted d-block mb-2">
                      <i className="ti ti-clock-off me-1 text-danger" />
                      24-hour reply window closed — send an approved Meta
                      template to start or reopen chat:
                    </small>
                    <div className="d-flex gap-2 flex-wrap">
                      <input
                        className="form-control wa-input"
                        style={{ flex: 1, minWidth: 160 }}
                        placeholder="Approved template name"
                        value={tpl.name}
                        onChange={(e) =>
                          setTpl({ ...tpl, name: e.target.value })
                        }
                      />
                      <input
                        className="form-control wa-input"
                        style={{ maxWidth: 86 }}
                        placeholder="en"
                        value={tpl.language}
                        onChange={(e) =>
                          setTpl({ ...tpl, language: e.target.value })
                        }
                      />
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={bz}
                        onClick={send}
                      >
                        <i className="ti ti-send me-1" />
                        {bz ? "Sending…" : "Send Template"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      {acOpen && (
        <AutoCallModal
          leads={open24hLeads}
          crm={crm}
          onClose={() => setAcOpen(false)}
        />
      )}
    </>
  );
}
