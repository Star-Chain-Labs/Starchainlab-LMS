"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "../lib/toast";
import { startCrmDrag, clearCrmDrag } from "../lib/drag";
import { Modal, Field, Btn } from "./ui";

const FOLDERS = [
  [
    "INBOX",
    "Inbox",
    "M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7zm0 5h5l2 3h4l2-3h5",
  ],
  [
    "STARRED",
    "Starred",
    "M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z",
  ],
  ["SENT", "Sent", "M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"],
  [
    "DRAFT",
    "Drafts",
    "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6",
  ],
  [
    "SPAM",
    "Spam",
    "M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z",
  ],
  [
    "TRASH",
    "Bin",
    "M3 6h18M8 6V4h8v2m1 0v14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V6h10z",
  ],
  [
    "ALL",
    "All Mail",
    "M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2zm16 2l-8 5-8-5",
  ],
];
const GIcon = ({ d }) => (
  <svg
    width="17"
    height="17"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{ flexShrink: 0 }}
  >
    <path d={d} />
  </svg>
);
const StarIcon = ({ filled }) => (
  <svg
    width="17"
    height="17"
    viewBox="0 0 24 24"
    fill={filled ? "#f59e0b" : "none"}
    stroke={filled ? "#f59e0b" : "#94a3b8"}
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{ flexShrink: 0 }}
  >
    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
  </svg>
);
const when = (a) =>
  a
    ? new Date(a).toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
const senderName = (f) => {
  const s = String(f || "")
    .replace(/<[^>]+>/g, "")
    .replace(/"/g, "")
    .trim();
  return s || f || "Unknown";
};
const decodeHtml = (s) =>
  String(s || "")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
const MAIL_MEM = new Map();
const escHtml = (s) =>
  String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n/g, "<br/>");
const fmtSize = (n) =>
  n < 1024
    ? `${n} B`
    : n < 1048576
      ? `${(n / 1024).toFixed(1)} KB`
      : `${(n / 1048576).toFixed(1)} MB`;
function cleanTableHtml(raw) {
  const doc = new DOMParser().parseFromString(raw, "text/html");
  doc
    .querySelectorAll("script,style,meta,link,colgroup,col")
    .forEach((el) => el.remove());
  doc.querySelectorAll("*").forEach((el) => {
    for (const a of [...el.attributes]) {
      if (!["colspan", "rowspan", "href", "src"].includes(a.name))
        el.removeAttribute(a.name);
    }
    const t = el.tagName;
    if (t === "TABLE")
      el.setAttribute(
        "style",
        "border-collapse:collapse;border:1px solid #cbd5e1;margin:8px 0;font-size:13px;max-width:100%",
      );
    else if (t === "TH" || t === "TD")
      el.setAttribute(
        "style",
        "border:1px solid #cbd5e1;padding:6px 10px;text-align:left;vertical-align:top",
      );
  });
  return doc.body.innerHTML;
}
function tsvToTable(txt) {
  const rows = txt
    .trim()
    .split(/\r?\n/)
    .map((r) => r.split("\t"));
  const trs = rows
    .map(
      (r, i) =>
        `<tr>${r.map((c) => `<${i === 0 ? "th" : "td"} style="border:1px solid #cbd5e1;padding:6px 10px;text-align:left">${escHtml(c)}</${i === 0 ? "th" : "td"}>`).join("")}</tr>`,
    )
    .join("");
  return `<table style="border-collapse:collapse;border:1px solid #cbd5e1;margin:8px 0;font-size:13px"><tbody>${trs}</tbody></table>`;
}

export default function Gmail({ crm, openNav, filter }) {
  const [st, setSt] = useState(null),
    [folder, setFolder] = useState("INBOX"),
    [q, setQ] = useState(""),
    [search, setSearch] = useState(""),
    [msgs, setMsgs] = useState([]),
    [nextTok, setNextTok] = useState(""),
    [tokStack, setTokStack] = useState([]),
    [curTok, setCurTok] = useState(""),
    [sel, setSel] = useState(null),
    [selMail, setSelMail] = useState(null),
    [picked, setPicked] = useState([]),
    [comp, setComp] = useState(null),
    [counts, setCounts] = useState({}),
    [labels, setLabels] = useState([]),
    [lblModal, setLblModal] = useState(null),
    [addLblModal, setAddLblModal] = useState(null),
    [profOpen, setProfOpen] = useState(false),
    [discModal, setDiscModal] = useState(false),
    [bz, setBz] = useState(false),
    [ld, setLd] = useState(false);
  const edRef = useRef(null),
    fileRef = useRef(null),
    compOpen = !!comp;

  const loadStatus = useCallback(async () => {
    try {
      setSt(await crm.api("/gmail/messages?action=status"));
    } catch {
      setSt({ configured: false, connected: false });
    }
  }, []);
  const loadLabels = useCallback(async () => {
    try {
      const r = await crm.api("/gmail/messages?action=labels");
      setCounts(r.counts || {});
      setLabels(r.labels || []);
    } catch {}
  }, []);
  const loadList = useCallback(
    async (f = folder, sq = search, pt = curTok) => {
      setLd(true);
      try {
        const r = await crm.api(
          `/gmail/messages?folder=${encodeURIComponent(f)}&q=${encodeURIComponent(sq)}&pageToken=${encodeURIComponent(pt)}`,
        );
        setMsgs(r.messages || []);
        setNextTok(r.nextPageToken || "");
        setPicked([]);
      } catch (e) {
        toast.error(e.msg || "Failed to load emails");
      }
      setLd(false);
    },
    [folder, search, curTok],
  );

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);
  useEffect(() => {
    if (filter?.composeOpen || filter?.composeTo) {
      const nm = filter.composeName || "";
      setComp({
        to: filter.composeTo || "",
        cc: "",
        bcc: filter.composeBcc || "",
        subject: nm ? `Regarding StarChain Labs — ${nm}` : "",
        body: `Namaste ${nm || "Sir/Ma'am"},\n\n`,
      });
    }
  }, [
    filter?.composeKey,
    filter?.composeOpen,
    filter?.composeTo,
    filter?.composeName,
  ]);
  useEffect(() => {
    if (compOpen && edRef.current)
      edRef.current.innerHTML =
        comp?.html || (comp?.body ? escHtml(comp.body) : "");
  }, [compOpen]);
  useEffect(() => {
    if (st?.connected) {
      loadList();
      loadLabels();
    }
  }, [st?.connected, loadList, loadLabels]);
  useEffect(() => {
    const k = (e) => {
      if ((e.key === "Escape" || e.keyCode === 27) && !comp && !discModal) {
        if (profOpen) {
          setProfOpen(false);
          return;
        }
        if (sel) {
          setSel(null);
          setSelMail(null);
        }
      }
    };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [comp, discModal, profOpen, sel]);

  const prefetchMail = (id) => {
    if (!id || MAIL_MEM.has(id)) return;
    crm
      .api("/gmail/messages?id=" + encodeURIComponent(id))
      .then((d) => {
        if (d?.id) MAIL_MEM.set(id, d);
      })
      .catch(() => {});
  };
  const openMail = async (m) => {
    setSel(m);
    if (MAIL_MEM.has(m.id)) {
      setSelMail(MAIL_MEM.get(m.id));
    } else {
      setSelMail(null);
    }
    try {
      const d =
        MAIL_MEM.get(m.id) ||
        (await crm.api("/gmail/messages?id=" + encodeURIComponent(m.id)));
      MAIL_MEM.set(m.id, d);
      setSelMail(d);
      if (m.unread) {
        await crm
          .api("/gmail/messages", {
            method: "POST",
            body: { action: "modify", ids: [m.id], op: "read" },
          })
          .catch(() => {});
        setMsgs((prev) =>
          prev.map((x) => (x.id === m.id ? { ...x, unread: false } : x)),
        );
      }
    } catch (e) {
      toast.error(e.msg || "Failed to open email");
    }
  };

  const modify = async (ids, op, extra = {}) => {
    if (!ids.length) return;
    ids.forEach((id) => MAIL_MEM.delete(id));
    const isInstant =
      op === "star" || op === "unstar" || op === "read" || op === "unread";
    if (op === "star" || op === "unstar") {
      const stVal = op === "star";
      const delta =
        ids.filter((id) => {
          const m = msgs.find((x) => x.id === id);
          return m ? !m.starred === stVal : true;
        }).length * (stVal ? 1 : -1);
      if (delta)
        setCounts((c) => ({
          ...c,
          STARRED: Math.max(0, (Number(c.STARRED) || 0) + delta),
        }));
      setMsgs((prev) =>
        folder === "STARRED" && !stVal
          ? prev.filter((x) => !ids.includes(x.id))
          : prev.map((x) =>
              ids.includes(x.id) ? { ...x, starred: stVal } : x,
            ),
      );
      if (selMail && ids.includes(selMail.id))
        setSelMail((x) => (x ? { ...x, starred: stVal } : x));
    }
    if (op === "read" || op === "unread") {
      const unVal = op === "unread";
      setMsgs((prev) =>
        prev.map((x) => (ids.includes(x.id) ? { ...x, unread: unVal } : x)),
      );
      if (selMail && ids.includes(selMail.id))
        setSelMail((x) => (x ? { ...x, unread: unVal } : x));
    }
    if (!isInstant) setBz(true);
    try {
      await crm.api("/gmail/messages", {
        method: "POST",
        body: { action: "modify", ids, op, ...extra },
      });
      if (!isInstant) toast.success("Updated");
      if (
        sel &&
        ids.includes(sel.id) &&
        ["trash", "untrash", "delete", "archive"].includes(op)
      ) {
        setSel(null);
        setSelMail(null);
      }
      if (!isInstant) {
        loadList();
        loadLabels();
      } else if (op === "read" || op === "unread") {
        loadLabels();
      }
    } catch (e) {
      toast.error(e.msg || "Action failed");
      loadList();
    }
    if (!isInstant) setBz(false);
  };
  const openAddToLabel = async (label, sq = "") => {
    setAddLblModal({ label, items: [], q: sq, selIds: [], ld: true });
    try {
      const r = await crm.api(
        `/gmail/messages?folder=ALL&q=${encodeURIComponent(sq)}`,
      );
      setAddLblModal((m) =>
        m ? { ...m, items: r.messages || [], ld: false } : null,
      );
    } catch (e) {
      toast.error(e.msg || "Failed to load emails");
      setAddLblModal((m) => (m ? { ...m, ld: false } : null));
    }
  };
  const saveLabel = async () => {
    const n = String(lblModal?.name || "").trim();
    if (!n) return toast.error("Enter label name");
    setBz(true);
    try {
      await crm.api("/gmail/messages", {
        method: "POST",
        body: { action: "create_label", name: n },
      });
      toast.success(`Label "${n}" created!`);
      setLblModal(null);
      loadLabels();
    } catch (e) {
      toast.error(e.msg || "Failed to create label");
    }
    setBz(false);
  };

  const addFiles = async (fileList) => {
    const arr = [...(fileList || [])];
    if (!arr.length) return;
    const cur = comp?.attachments || [];
    let total = cur.reduce((s, a) => s + (a.size || 0), 0);
    const next = [];
    for (const f of arr) {
      if (total + f.size > 10 * 1024 * 1024) {
        toast.error("Total attachments cannot exceed 10 MB");
        break;
      }
      total += f.size;
      const data = await new Promise((res, rej) => {
        const fr = new FileReader();
        fr.onload = () => res(String(fr.result || "").split(",")[1] || "");
        fr.onerror = rej;
        fr.readAsDataURL(f);
      });
      if (data)
        next.push({
          name: f.name || "attachment",
          type: f.type || "application/octet-stream",
          size: f.size,
          data,
        });
    }
    if (next.length)
      setComp((c) =>
        c ? { ...c, attachments: [...(c.attachments || []), ...next] } : c,
      );
  };

  const onEditorPaste = (e) => {
    const dt = e.clipboardData;
    if (!dt) return;
    if (dt.files?.length) {
      e.preventDefault();
      addFiles(dt.files);
      return;
    }
    const html = dt.getData("text/html");
    if (html && /<table[\s>]/i.test(html)) {
      e.preventDefault();
      document.execCommand("insertHTML", false, cleanTableHtml(html));
      return;
    }
    const txt = dt.getData("text/plain");
    if (txt && txt.includes("\t") && txt.includes("\n")) {
      e.preventDefault();
      document.execCommand("insertHTML", false, tsvToTable(txt));
    }
  };

  const sendCompose = async (draft = false) => {
    if (!comp) return;
    const html = edRef.current ? edRef.current.innerHTML : comp.html || "";
    const body = edRef.current ? edRef.current.innerText : comp.body || "";
    setBz(draft ? "draft" : "send");
    try {
      await crm.api("/gmail/messages", {
        method: "POST",
        body: {
          action: draft ? "draft" : "send",
          ...comp,
          body,
          html,
          attachments: comp.attachments || [],
        },
      });
      toast.success(draft ? "Saved to Drafts" : "Email sent!");
      setComp(null);
      setBz(false);
      loadList();
    } catch (e) {
      toast.error(e.msg || "Failed to send");
      setBz(false);
    }
  };

  const doDisconnect = async () => {
    setBz(true);
    try {
      await crm.api("/gmail/messages", {
        method: "POST",
        body: { action: "disconnect" },
      });
      setDiscModal(false);
      setProfOpen(false);
      setSel(null);
      setSelMail(null);
      toast.success("Gmail disconnected");
      await loadStatus();
    } catch (e) {
      toast.error(e.msg || "Failed to disconnect");
    }
    setBz(false);
  };

  if (!st)
    return (
      <div
        style={{
          display: "grid",
          placeItems: "center",
          minHeight: "calc(100dvh - 70px)",
          width: "100%",
          background: "#fff",
          padding: 24,
          textAlign: "center",
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 10,
          }}
        >
          <div className="spin" />
          <span className="text-muted">Checking Gmail connection…</span>
        </div>
      </div>
    );
  if (!st.configured)
    return (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          alignItems: "center",
          textAlign: "center",
          gap: 12,
          minHeight: "100dvh",
          width: "100%",
          padding: 24,
          background: "#fff",
        }}
      >
        <i className="ti ti-mail-off fs-1 text-muted" />
        <h5 className="mb-0">Gmail OAuth Not Configured</h5>
        <p className="text-muted mb-0" style={{ maxWidth: 460 }}>
          Add <code>GOOGLE_OAUTH_CLIENT_ID</code> and{" "}
          <code>GOOGLE_OAUTH_CLIENT_SECRET</code> to your environment variables
          (with redirect URI{" "}
          <code>
            {typeof window !== "undefined" ? window.location.origin : ""}
            /api/gmail/callback
          </code>
          ) to connect Gmail.
        </p>
      </div>
    );
  if (!st.connected)
    return (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          alignItems: "center",
          textAlign: "center",
          gap: 12,
          minHeight: "100dvh",
          width: "100%",
          padding: 24,
          background: "#fff",
        }}
      >
        <svg width="52" height="52" viewBox="0 0 24 24">
          <path
            fill="#EA4335"
            d="M24 5.457v13.909c0 .904-.732 1.636-1.636 1.636h-3.819V11.73L12 16.64l-6.545-4.91v9.273H1.636A1.636 1.636 0 0 1 0 19.366V5.457c0-2.023 2.309-3.178 3.927-1.964L5.455 4.64 12 9.548l6.545-4.91 1.528-1.145C21.69 2.28 24 3.434 24 5.457z"
          />
        </svg>
        <h5 className="mb-0">Connect Your Gmail</h5>
        <p className="text-muted mb-1" style={{ maxWidth: 380 }}>
          Read Inbox, Starred, Sent, Drafts, Spam, Bin, and compose or reply
          directly inside CRM.
        </p>
        <a href="/api/gmail/auth?mode=connect" className="btn btn-primary">
          <i className="ti ti-mail me-1" />
          Connect Gmail Account
        </a>
      </div>
    );

  const initials = (st.name || st.email || "G").slice(0, 2).toUpperCase();
  const activeUserLabel = labels.find((l) => l.id === folder) || null;
  const allPicked = msgs.length > 0 && msgs.every((m) => picked.includes(m.id));
  const toggleAll = () => setPicked(allPicked ? [] : msgs.map((m) => m.id));

  return (
    <div className="gmail-shell" onClick={() => profOpen && setProfOpen(false)}>
      <header className="gmail-top">
        <div className="gmail-brand">
          {openNav && (
            <button
              type="button"
              className="btn btn-sm border-0 p-1 d-lg-none"
              onClick={openNav}
              aria-label="Menu"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
              >
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            </button>
          )}
          <svg width="26" height="26" viewBox="0 0 24 24">
            <path
              fill="#EA4335"
              d="M24 5.457v13.909c0 .904-.732 1.636-1.636 1.636h-3.819V11.73L12 16.64l-6.545-4.91v9.273H1.636A1.636 1.636 0 0 1 0 19.366V5.457c0-2.023 2.309-3.178 3.927-1.964L5.455 4.64 12 9.548l6.545-4.91 1.528-1.145C21.69 2.28 24 3.434 24 5.457z"
            />
          </svg>
          <span
            className="fw-semibold fs-18 d-none d-sm-inline"
            style={{ color: "#3c4043" }}
          >
            Gmail
          </span>
        </div>
        <form
          className="gmail-search"
          onSubmit={(e) => {
            e.preventDefault();
            setCurTok("");
            setTokStack([]);
            setSearch(q);
          }}
        >
          <i className="ti ti-search text-muted" />
          <input
            placeholder="Search mail (from:, subject, keywords)..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {q && (
            <button
              type="button"
              className="btn btn-sm border-0 p-0"
              onClick={() => {
                setQ("");
                setSearch("");
              }}
              aria-label="Clear"
            >
              <i className="ti ti-x" />
            </button>
          )}
        </form>
        <div className="d-flex align-items-center gap-2 flex-shrink-0">
          <button
            type="button"
            className="btn btn-sm border-0 p-2 rounded-circle"
            onClick={() => loadList()}
            title="Refresh"
            aria-label="Refresh"
          >
            <i className="ti ti-refresh fs-18" />
          </button>
          <button
            type="button"
            className="gmail-avatar-btn"
            onClick={(e) => {
              e.stopPropagation();
              setProfOpen((o) => !o);
            }}
            title={st.email}
            aria-label="Google Account"
          >
            {st.pic ? <img src={st.pic} alt={st.name || st.email} /> : initials}
          </button>
        </div>
      </header>

      {profOpen && (
        <div className="gmail-prof-pop" onClick={(e) => e.stopPropagation()}>
          <div className="d-flex align-items-center gap-3 mb-3">
            <div
              className="gmail-avatar-btn"
              style={{ width: 48, height: 48, fontSize: 16 }}
            >
              {st.pic ? (
                <img src={st.pic} alt={st.name || st.email} />
              ) : (
                initials
              )}
            </div>
            <div className="min-width-0">
              {st.name && (
                <div className="fw-semibold text-truncate">{st.name}</div>
              )}
              <small className="text-muted d-block text-truncate">
                {st.email}
              </small>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-outline-danger w-100"
            style={{ border: "1px solid #dc2626", color: "#dc2626" }}
            onClick={() => {
              setProfOpen(false);
              setDiscModal(true);
            }}
          >
            <i className="ti ti-logout me-1" />
            Disconnect Gmail
          </button>
        </div>
      )}

      <div className="gmail-wrap">
        <aside className="gmail-side">
          <div>
            <button
              type="button"
              className="gmail-compose"
              onClick={() => setComp({ to: "", cc: "", subject: "", body: "" })}
            >
              <GIcon d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
              <span>Compose</span>
            </button>
            <div className="gmail-folders">
              {FOLDERS.map(([k, l, d]) => {
                const cnt = counts[k];
                return (
                  <button
                    key={k}
                    type="button"
                    className={"gmail-folder" + (folder === k ? " active" : "")}
                    onClick={() => {
                      setFolder(k);
                      setCurTok("");
                      setTokStack([]);
                      setSel(null);
                      setSelMail(null);
                      setPicked([]);
                    }}
                  >
                    <GIcon d={d} />
                    <span className="gmail-folder-name">{l}</span>
                    {cnt > 0 && (
                      <small className="gmail-folder-cnt">{cnt}</small>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="d-none d-lg-flex align-items-center justify-content-between mt-3 mb-1 px-2">
              <span
                className="fw-semibold"
                style={{ fontSize: 13, color: "#475569" }}
              >
                Labels
              </span>
              <button
                type="button"
                className="btn btn-sm border-0 p-1"
                onClick={() => setLblModal({ name: "" })}
                title="Create new label"
                aria-label="New label"
              >
                <GIcon d="M12 5v14M5 12h14" />
              </button>
            </div>
            <div className="gmail-folders">
              {labels.map((lb) => {
                const cnt = lb.unread || lb.total;
                return (
                  <button
                    key={lb.id}
                    type="button"
                    className={
                      "gmail-folder" + (folder === lb.id ? " active" : "")
                    }
                    onClick={() => {
                      setFolder(lb.id);
                      setCurTok("");
                      setTokStack([]);
                      setSel(null);
                      setSelMail(null);
                      setPicked([]);
                    }}
                  >
                    <GIcon d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z M7 7h.01" />
                    <span className="gmail-folder-name">{lb.name}</span>
                    {cnt > 0 && (
                      <small className="gmail-folder-cnt">{cnt}</small>
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                className="gmail-folder d-lg-none"
                onClick={() => setLblModal({ name: "" })}
              >
                <GIcon d="M12 5v14M5 12h14" />
                <span>New label</span>
              </button>
            </div>
          </div>
          <div className="gmail-side-foot">
            <small className="text-muted d-block text-truncate mb-2">
              {st.email}
            </small>
            <button
              type="button"
              className="btn btn-sm btn-outline-danger w-100"
              style={{
                border: "1px solid #dc2626",
                color: "#dc2626",
                whiteSpace: "nowrap",
              }}
              onClick={() => setDiscModal(true)}
            >
              <i className="ti ti-logout me-1" />
              Disconnect
            </button>
          </div>
        </aside>

        <section className="gmail-main">
          <div className="gmail-bar">
            <div className="d-flex align-items-center gap-2 flex-wrap">
              {!sel && msgs.length > 0 && (
                <label
                  className="d-inline-flex align-items-center gap-2 mb-0"
                  style={{ cursor: "pointer" }}
                >
                  <input
                    type="checkbox"
                    className="form-check-input mt-0"
                    checked={allPicked}
                    ref={(el) => {
                      if (el)
                        el.indeterminate = picked.length > 0 && !allPicked;
                    }}
                    onChange={toggleAll}
                    aria-label="Select all"
                  />
                  {picked.length > 0 && (
                    <span className="small fw-semibold text-primary">
                      {allPicked ? "Deselect All" : "Select All"}
                    </span>
                  )}
                </label>
              )}
              <span className="fw-semibold text-dark">
                {FOLDERS.find((f) => f[0] === folder)?.[1] ||
                  labels.find((l) => l.id === folder)?.name ||
                  "Inbox"}
              </span>
              {!sel && picked.length > 0 && (
                <span className="badge badge-soft-primary">
                  {picked.length} selected
                </span>
              )}
            </div>
            <div className="d-flex align-items-center gap-1 flex-wrap">
              {!sel && activeUserLabel && (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => openAddToLabel(activeUserLabel)}
                >
                  <i className="ti ti-plus me-1" />
                  Add Emails
                </button>
              )}
              {!sel && picked.length > 0 && (
                <>
                  {folder !== "TRASH" && labels.length > 0 && (
                    <select
                      className="form-select form-select-sm"
                      style={{ width: "auto" }}
                      value=""
                      onChange={(e) => {
                        if (e.target.value)
                          modify(picked, "label", { labelId: e.target.value });
                      }}
                    >
                      <option value="">+ Label</option>
                      {labels.map((lb) => (
                        <option key={lb.id} value={lb.id}>
                          {lb.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-light text-dark"
                    disabled={bz}
                    onClick={() => modify(picked, "read")}
                  >
                    Mark Read
                  </button>
                  {folder === "TRASH" ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-success"
                      disabled={bz}
                      onClick={() => modify(picked, "untrash")}
                    >
                      Restore Selected
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-light text-dark"
                      disabled={bz}
                      onClick={() => modify(picked, "archive")}
                    >
                      Archive
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-danger"
                    style={{ border: "1px solid #dc2626", color: "#dc2626" }}
                    disabled={bz}
                    onClick={() =>
                      modify(picked, folder === "TRASH" ? "delete" : "trash")
                    }
                  >
                    {folder === "TRASH" ? "Delete Forever" : "Bin"}
                  </button>
                </>
              )}
              <button
                type="button"
                className="btn btn-sm btn-outline-danger d-lg-none"
                style={{ border: "1px solid #dc2626", color: "#dc2626" }}
                onClick={() => setDiscModal(true)}
              >
                Disconnect
              </button>
            </div>
          </div>
          <div className="gmail-body">
            <div className={"gmail-list" + (sel ? " has-sel" : "")}>
              {ld && (
                <div
                  style={{
                    display: "grid",
                    placeItems: "center",
                    height: "100%",
                    minHeight: 220,
                    color: "#64748b",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <div className="spin" />
                    <span>Loading emails…</span>
                  </div>
                </div>
              )}
              {!ld && !msgs.length && (
                <div
                  style={{
                    display: "grid",
                    placeItems: "center",
                    height: "100%",
                    minHeight: 220,
                    color: "#64748b",
                    padding: 24,
                    textAlign: "center",
                  }}
                >
                  <div>
                    <div className="mb-2">
                      {activeUserLabel
                        ? `No emails in "${activeUserLabel.name}" yet.`
                        : "No emails in this folder."}
                    </div>
                    {activeUserLabel && (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => openAddToLabel(activeUserLabel)}
                      >
                        <i className="ti ti-plus me-1" />
                        Add Emails to "{activeUserLabel.name}"
                      </button>
                    )}
                  </div>
                </div>
              )}
              {msgs.map((m) => {
                const chk = picked.includes(m.id);
                const mLabels = labels.filter((l) =>
                  (m.labels || []).includes(l.id),
                );
                const emailAddr = (
                  String(m.from || "").match(/<([^>]+)>/)?.[1] ||
                  m.from ||
                  ""
                ).trim();
                return (
                  <div
                    key={m.id}
                    className={
                      "gmail-row" +
                      (m.unread ? " unread" : "") +
                      (sel?.id === m.id ? " active" : "")
                    }
                    draggable
                    onDragStart={(e) =>
                      startCrmDrag(e, {
                        type: "email",
                        name: senderName(m.from),
                        email: emailAddr,
                        source: "Gmail",
                        meta: { messageId: m.id, subject: m.subject },
                      })
                    }
                    onDragEnd={clearCrmDrag}
                    onMouseEnter={() => prefetchMail(m.id)}
                    onTouchStart={() => prefetchMail(m.id)}
                    onClick={() => openMail(m)}
                  >
                    <input
                      type="checkbox"
                      className="form-check-input flex-shrink-0"
                      checked={chk}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() =>
                        setPicked((p) =>
                          chk ? p.filter((x) => x !== m.id) : [...p, m.id],
                        )
                      }
                    />
                    <button
                      type="button"
                      className="btn btn-sm border-0 p-1 flex-shrink-0"
                      onClick={(e) => {
                        e.stopPropagation();
                        modify([m.id], m.starred ? "unstar" : "star");
                      }}
                      title={m.starred ? "Remove star" : "Star"}
                      aria-label="Star"
                    >
                      <StarIcon filled={!!m.starred} />
                    </button>
                    {m.unread && (
                      <span className="gmail-unread-dot" title="Unread" />
                    )}
                    <div className="gmail-row-main">
                      <span className="gmail-sender">{senderName(m.from)}</span>
                      <span className="gmail-row-subj">
                        {mLabels.map((l) => (
                          <span
                            key={l.id}
                            className="badge me-1"
                            style={{
                              fontSize: 11,
                              fontWeight: 600,
                              background: "#dbeafe",
                              color: "#1e40af",
                              borderRadius: 4,
                              padding: "2px 6px",
                            }}
                          >
                            {l.name}
                          </span>
                        ))}
                        <span className="gmail-subj">
                          {decodeHtml(m.subject)}
                        </span>
                        <span className="text-muted fw-normal">
                          {" "}
                          — {decodeHtml(m.snippet)}
                        </span>
                      </span>
                      <small className="gmail-date text-muted">
                        {when(m.at)}
                      </small>
                    </div>
                  </div>
                );
              })}
              {(tokStack.length > 0 || nextTok) && (
                <div className="p-2 d-flex justify-content-between border-top">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-light text-dark"
                    disabled={!tokStack.length}
                    onClick={() => {
                      const prev = tokStack[tokStack.length - 1] || "";
                      setTokStack((s) => s.slice(0, -1));
                      setCurTok(prev);
                    }}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-light text-dark"
                    disabled={!nextTok}
                    onClick={() => {
                      setTokStack((s) => [...s, curTok]);
                      setCurTok(nextTok);
                    }}
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
            <div className={"gmail-read" + (sel ? " open" : "")}>
              {!sel ? null : !selMail ? (
                <div
                  style={{
                    display: "grid",
                    placeItems: "center",
                    height: "100%",
                    minHeight: 220,
                    color: "#64748b",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <div className="spin" />
                    <span>Loading email…</span>
                  </div>
                </div>
              ) : (
                <div className="gmail-read-inner">
                  <div className="gmail-read-head">
                    <div className="d-flex align-items-center justify-content-between gap-2 w-100 pb-2 border-bottom">
                      <div className="d-flex align-items-center gap-2">
                        <button
                          type="button"
                          className="btn btn-sm border-0 p-1 px-2"
                          style={{ color: "#1f2937" }}
                          onClick={() => {
                            setSel(null);
                            setSelMail(null);
                          }}
                          title="Back"
                          aria-label="Back"
                        >
                          <GIcon d="M19 12H5M12 19l-7-7 7-7" />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm border-0 p-1"
                          onClick={() =>
                            modify(
                              [selMail.id],
                              selMail.starred ? "unstar" : "star",
                            )
                          }
                          title={selMail.starred ? "Remove star" : "Star"}
                          aria-label="Star"
                        >
                          <StarIcon filled={!!selMail.starred} />
                        </button>
                        {folder === "TRASH" ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-success"
                              onClick={() => modify([selMail.id], "untrash")}
                            >
                              Restore
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              onClick={() => modify([selMail.id], "delete")}
                            >
                              Delete Forever
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-sm border-0 p-1 px-2 text-danger"
                            onClick={() => modify([selMail.id], "trash")}
                            title="Move to Bin"
                            aria-label="Bin"
                          >
                            <GIcon d="M3 6h18M8 6V4h8v2m1 0v14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V6h10z" />
                          </button>
                        )}
                        {labels.length > 0 && (
                          <select
                            className="form-select form-select-sm"
                            style={{ width: "auto" }}
                            value=""
                            onChange={(e) => {
                              if (e.target.value)
                                modify([selMail.id], "label", {
                                  labelId: e.target.value,
                                });
                            }}
                          >
                            <option value="">+ Label</option>
                            {labels.map((lb) => (
                              <option key={lb.id} value={lb.id}>
                                {lb.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                      <div className="gmail-read-actions">
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-secondary rounded-pill px-3"
                          style={{ color: "#1f2937", borderColor: "#cbd5e1" }}
                          onClick={() =>
                            setComp({
                              to: selMail.from,
                              cc: "",
                              subject: selMail.subject.startsWith("Re:")
                                ? selMail.subject
                                : "Re: " + selMail.subject,
                              body: `\n\n--- On ${selMail.date}, ${selMail.from} wrote:\n${selMail.text || ""}`,
                              threadId: selMail.threadId,
                              inReplyTo: selMail.messageId,
                            })
                          }
                        >
                          <i className="ti ti-corner-up-left me-1" />
                          Reply
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-secondary rounded-pill px-3"
                          style={{ color: "#1f2937", borderColor: "#cbd5e1" }}
                          onClick={() =>
                            setComp({
                              to: "",
                              cc: "",
                              subject: "Fwd: " + selMail.subject,
                              body: `\n\n--- Forwarded message ---\nFrom: ${selMail.from}\nDate: ${selMail.date}\n\n${selMail.text || ""}`,
                            })
                          }
                        >
                          <i className="ti ti-corner-up-right me-1" />
                          Forward
                        </button>
                      </div>
                    </div>
                    <div className="d-flex align-items-center gap-2 flex-wrap mt-1">
                      <h4
                        className="mb-0"
                        style={{
                          fontSize: 20,
                          fontWeight: 500,
                          color: "#1f2937",
                        }}
                      >
                        {decodeHtml(selMail.subject)}
                      </h4>
                      {labels
                        .filter((l) => (selMail.labels || []).includes(l.id))
                        .map((l) => (
                          <span
                            key={l.id}
                            className="badge d-inline-flex align-items-center gap-1"
                            style={{
                              fontSize: 11.5,
                              fontWeight: 600,
                              background: "#dbeafe",
                              color: "#1e40af",
                              borderRadius: 4,
                              padding: "3px 7px",
                            }}
                          >
                            {l.name}
                            <button
                              type="button"
                              className="btn-close"
                              style={{ fontSize: 8 }}
                              aria-label={`Remove ${l.name}`}
                              onClick={() =>
                                modify([selMail.id], "unlabel", {
                                  labelId: l.id,
                                })
                              }
                            />
                          </span>
                        ))}
                    </div>
                    <div className="d-flex align-items-center justify-content-between gap-2 flex-wrap w-100">
                      <div className="d-flex align-items-center gap-2 min-width-0">
                        <span
                          className="gmail-avatar-btn"
                          style={{
                            width: 38,
                            height: 38,
                            fontSize: 14,
                            cursor: "default",
                          }}
                        >
                          {senderName(selMail.from).slice(0, 2).toUpperCase()}
                        </span>
                        <div className="min-width-0">
                          <div
                            className="fw-semibold text-truncate"
                            style={{ color: "#1f2937" }}
                          >
                            {senderName(selMail.from)}{" "}
                            <small className="text-muted fw-normal">
                              {selMail.from.match(/<([^>]+)>/)?.[0] || ""}
                            </small>
                          </div>
                          <small className="text-muted d-block text-truncate">
                            to {selMail.to || "me"}
                          </small>
                        </div>
                      </div>
                      <small className="text-muted flex-shrink-0">
                        {selMail.date}
                      </small>
                    </div>
                  </div>
                  {selMail.files?.length > 0 && (
                    <div className="d-flex gap-2 flex-wrap mb-3">
                      {selMail.files.map((f) => (
                        <a
                          key={f.id}
                          href={`/api/gmail/messages?action=attachment&messageId=${encodeURIComponent(selMail.id)}&attachmentId=${encodeURIComponent(f.id)}&name=${encodeURIComponent(f.name || "file")}&mime=${encodeURIComponent(f.mime || "application/octet-stream")}`}
                          target="_blank"
                          rel="noreferrer"
                          className="badge badge-soft-info text-decoration-none"
                          style={{ cursor: "pointer" }}
                          title="Click to open / download"
                        >
                          <i className="ti ti-paperclip me-1" />
                          {f.name}
                          <i className="ti ti-external-link ms-1" />
                        </a>
                      ))}
                    </div>
                  )}
                  {selMail.html ? (
                    <iframe
                      title="Email content"
                      sandbox="allow-same-origin"
                      className="gmail-iframe"
                      srcDoc={`<style>html,body{margin:0;padding:4px 0;background:#fff!important}body>table,body>div{max-width:100%!important}</style>${selMail.html}`}
                    />
                  ) : (
                    <pre
                      className="mb-3"
                      style={{
                        whiteSpace: "pre-wrap",
                        fontFamily: "inherit",
                        fontSize: 14,
                      }}
                    >
                      {selMail.text || "(Empty message)"}
                    </pre>
                  )}
                  <div className="d-flex align-items-center gap-2 pt-3 mt-2 border-top flex-wrap">
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-secondary rounded-pill px-3"
                      style={{ color: "#1f2937", borderColor: "#cbd5e1" }}
                      onClick={() =>
                        setComp({
                          to: selMail.from,
                          cc: "",
                          subject: selMail.subject.startsWith("Re:")
                            ? selMail.subject
                            : "Re: " + selMail.subject,
                          body: `\n\n--- On ${selMail.date}, ${selMail.from} wrote:\n${selMail.text || ""}`,
                          threadId: selMail.threadId,
                          inReplyTo: selMail.messageId,
                        })
                      }
                    >
                      <i className="ti ti-corner-up-left me-1" />
                      Reply
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-secondary rounded-pill px-3"
                      style={{ color: "#1f2937", borderColor: "#cbd5e1" }}
                      onClick={() =>
                        setComp({
                          to: "",
                          cc: "",
                          subject: "Fwd: " + selMail.subject,
                          body: `\n\n--- Forwarded message ---\nFrom: ${selMail.from}\nDate: ${selMail.date}\n\n${selMail.text || ""}`,
                        })
                      }
                    >
                      <i className="ti ti-corner-up-right me-1" />
                      Forward
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      {addLblModal && (
        <Modal
          title={`Add Emails to "${addLblModal.label.name}"`}
          wide
          onClose={() => setAddLblModal(null)}
        >
          <form
            className="d-flex gap-2 mb-3"
            onSubmit={(e) => {
              e.preventDefault();
              openAddToLabel(addLblModal.label, addLblModal.q);
            }}
          >
            <input
              className="form-control form-control-sm"
              placeholder="Search emails to add..."
              value={addLblModal.q}
              onChange={(e) =>
                setAddLblModal((m) => ({ ...m, q: e.target.value }))
              }
            />
            <button type="submit" className="btn btn-sm btn-outline-secondary">
              Search
            </button>
          </form>
          <div
            style={{
              maxHeight: 340,
              overflowY: "auto",
              border: "1px solid #e2e8f0",
              borderRadius: 8,
            }}
          >
            {addLblModal.ld && (
              <div className="p-4 text-center text-muted">Loading emails…</div>
            )}
            {!addLblModal.ld && !addLblModal.items.length && (
              <div className="p-4 text-center text-muted">No emails found.</div>
            )}
            {!addLblModal.ld &&
              addLblModal.items.map((m) => {
                const chk = addLblModal.selIds.includes(m.id);
                const has = (m.labels || []).includes(addLblModal.label.id);
                return (
                  <label
                    key={m.id}
                    className="d-flex align-items-center gap-2 px-3 py-2 border-bottom mb-0"
                    style={{ cursor: "pointer" }}
                  >
                    <input
                      type="checkbox"
                      className="form-check-input mt-0"
                      checked={chk}
                      onChange={() =>
                        setAddLblModal((x) => ({
                          ...x,
                          selIds: chk
                            ? x.selIds.filter((i) => i !== m.id)
                            : [...x.selIds, m.id],
                        }))
                      }
                    />
                    <div className="min-width-0 flex-grow-1">
                      <div className="d-flex justify-content-between gap-2">
                        <span
                          className="fw-semibold text-truncate"
                          style={{ fontSize: 13 }}
                        >
                          {senderName(m.from)}
                        </span>
                        <small className="text-muted flex-shrink-0">
                          {when(m.at)}
                        </small>
                      </div>
                      <div
                        className="text-truncate text-muted"
                        style={{ fontSize: 12.5 }}
                      >
                        {decodeHtml(m.subject)} — {decodeHtml(m.snippet)}
                      </div>
                    </div>
                    {has && (
                      <span className="badge badge-soft-success">Added</span>
                    )}
                  </label>
                );
              })}
          </div>
          <div className="d-flex justify-content-between align-items-center mt-3">
            <small className="text-muted">
              {addLblModal.selIds.length} selected
            </small>
            <div className="d-flex gap-2">
              <Btn onClick={() => setAddLblModal(null)}>Cancel</Btn>
              <button
                type="button"
                className="btn btn-primary"
                disabled={bz || !addLblModal.selIds.length}
                onClick={async () => {
                  await modify(addLblModal.selIds, "label", {
                    labelId: addLblModal.label.id,
                  });
                  setAddLblModal(null);
                }}
              >
                {bz ? "Adding…" : `Add to "${addLblModal.label.name}"`}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {lblModal && (
        <Modal title="New label" onClose={() => setLblModal(null)}>
          <Field l="Label name">
            <input
              className="form-control"
              placeholder="e.g. Hot Leads, Clients, Invoices"
              value={lblModal.name}
              onChange={(e) => setLblModal({ name: e.target.value })}
              autoFocus
            />
          </Field>
          <div className="d-flex justify-content-end gap-2">
            <Btn onClick={() => setLblModal(null)}>Cancel</Btn>
            <button
              type="button"
              className="btn btn-primary"
              disabled={bz}
              onClick={saveLabel}
            >
              {bz ? "Creating…" : "Create"}
            </button>
          </div>
        </Modal>
      )}

      {discModal && (
        <Modal title="Disconnect Gmail?" onClose={() => setDiscModal(false)}>
          <p className="text-muted mb-3">
            Disconnect <b>{st.email}</b> from CRM? You can reconnect anytime.
          </p>
          <div className="d-flex justify-content-end gap-2">
            <Btn onClick={() => setDiscModal(false)}>Cancel</Btn>
            <button
              type="button"
              className="btn btn-danger"
              disabled={bz}
              onClick={doDisconnect}
            >
              {bz ? "Disconnecting…" : "Disconnect"}
            </button>
          </div>
        </Modal>
      )}

      {comp && (
        <Modal title="Compose Email" wide onClose={() => setComp(null)}>
          <Field l="To">
            <input
              className="form-control"
              placeholder="recipient@example.com"
              value={comp.to}
              onChange={(e) => setComp((c) => ({ ...c, to: e.target.value }))}
              autoFocus
            />
          </Field>
          <Field l="Cc (optional)">
            <input
              className="form-control"
              placeholder="cc@example.com"
              value={comp.cc}
              onChange={(e) => setComp((c) => ({ ...c, cc: e.target.value }))}
            />
          </Field>
          <Field l="Subject">
            <input
              className="form-control"
              placeholder="Subject"
              value={comp.subject}
              onChange={(e) =>
                setComp((c) => ({ ...c, subject: e.target.value }))
              }
            />
          </Field>
          <Field l="Message">
            <div
              className="gmail-ed-wrap"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                if (e.dataTransfer?.files?.length) {
                  e.preventDefault();
                  addFiles(e.dataTransfer.files);
                }
              }}
            >
              <div className="gmail-ed-bar">
                <button
                  type="button"
                  className="btn btn-sm border-0 px-2"
                  title="Bold"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    document.execCommand("bold");
                  }}
                >
                  <b>B</b>
                </button>
                <button
                  type="button"
                  className="btn btn-sm border-0 px-2"
                  title="Italic"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    document.execCommand("italic");
                  }}
                >
                  <i>I</i>
                </button>
                <button
                  type="button"
                  className="btn btn-sm border-0 px-2"
                  title="Underline"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    document.execCommand("underline");
                  }}
                >
                  <u>U</u>
                </button>
                <button
                  type="button"
                  className="btn btn-sm border-0 px-2"
                  title="Bulleted list"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    document.execCommand("insertUnorderedList");
                  }}
                >
                  <i className="ti ti-list" />
                </button>
                <button
                  type="button"
                  className="btn btn-sm border-0 px-2"
                  title="Insert link"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    const u = prompt("Enter URL:");
                    if (u) document.execCommand("createLink", false, u);
                  }}
                >
                  <i className="ti ti-link" />
                </button>
                <span className="vr mx-1" />
                <button
                  type="button"
                  className="btn btn-sm border-0 px-2 d-inline-flex align-items-center gap-1"
                  onClick={() => fileRef.current?.click()}
                >
                  <i className="ti ti-paperclip" />
                  <span>Attach files</span>
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  multiple
                  className="d-none"
                  onChange={(e) => {
                    addFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
              </div>
              <div
                ref={edRef}
                contentEditable
                suppressContentEditableWarning
                className="gmail-editor"
                data-placeholder="Write your message or paste a Google Sheet / Excel table..."
                onPaste={onEditorPaste}
              />
            </div>
            {comp.attachments?.length > 0 && (
              <div className="d-flex flex-wrap gap-2 mt-2">
                {comp.attachments.map((a, i) => (
                  <span
                    key={`${a.name}-${i}`}
                    className="badge bg-light text-dark border d-inline-flex align-items-center gap-2 px-2 py-1"
                  >
                    <i className="ti ti-paperclip text-primary" />
                    <span className="text-truncate" style={{ maxWidth: 180 }}>
                      {a.name}
                    </span>
                    <small className="text-muted">({fmtSize(a.size)})</small>
                    <button
                      type="button"
                      className="btn-close"
                      style={{ fontSize: 9 }}
                      aria-label="Remove"
                      onClick={() =>
                        setComp((c) => ({
                          ...c,
                          attachments: c.attachments.filter((_, j) => j !== i),
                        }))
                      }
                    />
                  </span>
                ))}
              </div>
            )}
          </Field>
          <div className="d-flex justify-content-between align-items-center gap-2 flex-wrap">
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              onClick={() => fileRef.current?.click()}
            >
              <i className="ti ti-paperclip me-1" />
              Attach
            </button>
            <div className="d-flex justify-content-end gap-2 ms-auto">
              <Btn onClick={() => setComp(null)}>Discard</Btn>
              <Btn disabled={!!bz} onClick={() => sendCompose(true)}>
                {bz === "draft" ? "Saving…" : "Save Draft"}
              </Btn>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!!bz}
                onClick={() => sendCompose(false)}
              >
                <i className="ti ti-send me-1" />
                {bz === "send" ? "Sending…" : "Send"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
