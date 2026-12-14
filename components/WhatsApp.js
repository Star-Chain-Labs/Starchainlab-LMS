"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { LINES } from "../lib/store";
import { PageHead, Empty, Avatar, Lnk } from "./ui";
const tm = (a) =>
  new Date(a).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
export default function WhatsApp({ crm, openLead }) {
  const [line, setLine] = useState(""),
    [chats, setChats] = useState([]),
    [conn, setConn] = useState(true),
    [sel, setSel] = useState(null),
    [msgs, setMsgs] = useState([]),
    [win, setWin] = useState(false),
    [txt, setTxt] = useState(""),
    [tpl, setTpl] = useState({ name: "", language: "en" }),
    [er, setEr] = useState(""),
    [bz, setBz] = useState(false),
    end = useRef(null);
  const loadChats = useCallback(async () => {
    try {
      const r = await crm.api(
        "/wa/chats" + (line !== "" ? "?number=" + line : ""),
      );
      setChats(r.chats);
      setConn(r.connected);
    } catch (e) {
      if (!e.net) setEr(e.msg || "");
    }
  }, [line]);
  const loadMsgs = useCallback(async () => {
    if (!sel) return;
    try {
      const r = await crm.api("/wa/chats/" + sel);
      setMsgs(r.messages);
      setWin(r.windowOpen);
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
  const cur = chats.find((c) => c.leadId === sel);
  return (
    <>
      <PageHead title="WhatsApp Inbox" count={chats.length}>
        <select
          className="form-select"
          style={{ width: "auto" }}
          value={line}
          onChange={(e) => {
            setLine(e.target.value);
            setSel(null);
          }}
        >
          <option value="">All numbers</option>
          {LINES.map((n, i) => (
            <option key={n} value={i}>
              {n}
            </option>
          ))}
        </select>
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
        <div className="wa-list">
          {!chats.length && <Empty t="No chats yet." />}
          {chats.map((c) => (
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
                <div className="d-flex justify-content-between">
                  <strong className="text-truncate">{c.name}</strong>
                  <small className="text-muted ms-2">{tm(c.last.at)}</small>
                </div>
                <small className="text-muted text-truncate d-block">
                  {c.last.direction === "out" ? "You: " : ""}
                  {c.last.body}
                </small>
                <small className="text-muted">
                  {LINES[c.line] || "#" + c.line} · {c.owner}
                </small>
              </div>
            </div>
          ))}
        </div>
        <div className="wa-chat">
          {!sel ? (
            <Empty t="Select a chat." />
          ) : (
            <>
              <div className="wa-head d-flex justify-content-between align-items-center">
                <div>
                  <strong>{cur?.name}</strong>{" "}
                  <small className="text-muted">{cur?.phone}</small>
                </div>
                <Lnk onClick={() => openLead(sel)}>Open lead</Lnk>
              </div>
              <div className="wa-msgs">
                {msgs.map((m) => (
                  <div
                    key={m.id}
                    className={
                      "wa-msg " + (m.direction === "out" ? "out" : "in")
                    }
                  >
                    <div>{m.body}</div>
                    <small className="text-muted">
                      {tm(m.at)}
                      {m.direction === "out" && m.status
                        ? " · " + m.status
                        : ""}
                    </small>
                  </div>
                ))}
                <div ref={end} />
              </div>
              <div className="wa-send">
                {win ? (
                  <div className="d-flex gap-2 flex-wrap">
                    <input
                      className="form-control"
                      placeholder="Type a message"
                      value={txt}
                      maxLength={4000}
                      onChange={(e) => setTxt(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && !bz && send()}
                    />
                    <button
                      className="btn btn-primary"
                      disabled={bz}
                      onClick={send}
                    >
                      <i className="ti ti-send" />
                    </button>
                  </div>
                ) : (
                  <>
                    <small className="text-danger d-block mb-2">
                      <i className="ti ti-clock-off me-1" />
                      24-hour window closed. Only approved templates can be
                      sent.
                    </small>
                    <div className="d-flex gap-2 flex-wrap">
                      <input
                        className="form-control"
                        placeholder="Template name"
                        value={tpl.name}
                        onChange={(e) =>
                          setTpl({ ...tpl, name: e.target.value })
                        }
                      />
                      <input
                        className="form-control"
                        style={{ maxWidth: 90 }}
                        value={tpl.language}
                        onChange={(e) =>
                          setTpl({ ...tpl, language: e.target.value })
                        }
                      />
                      <button
                        className="btn btn-primary"
                        disabled={bz}
                        onClick={send}
                      >
                        Send
                      </button>
                    </div>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
