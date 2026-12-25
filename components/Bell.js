"use client";
import { useEffect, useRef, useState } from "react";
import { playNotify, playSwoosh } from "../lib/sound";
export default function Bell({ crm, openLead, go }) {
  const [d, setD] = useState({ unread: 0, items: [] }),
    [o, setO] = useState(false),
    [ex, setEx] = useState([]),
    [perm, setPerm] = useState(() =>
      typeof window !== "undefined" && "Notification" in window
        ? window.Notification.permission
        : "denied",
    ),
    wrap = useRef(null),
    prevU = useRef(null),
    seen = useRef(new Set());
  const fireDevice = (it) => {
    if (
      typeof window === "undefined" ||
      !("Notification" in window) ||
      window.Notification.permission !== "granted" ||
      !it
    )
      return;
    try {
      const n = new window.Notification("StarChain Labs CRM", {
        body: it.text,
        icon: "/logo.png",
        tag: it.id,
      });
      n.onclick = () => {
        window.focus();
        if (it.leadId) openLead(it.leadId);
        n.close();
      };
    } catch {}
  };
  const askPerm = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    try {
      setPerm(await window.Notification.requestPermission());
    } catch {}
  };
  const ld = async () => {
    try {
      const r = await crm.api("/notifications");
      const items = Array.isArray(r.items) ? r.items : [];
      if (prevU.current !== null && r.unread > prevU.current) {
        playNotify();
        const fresh = items.filter((x) => !x.read && !seen.current.has(x.id));
        fresh.slice(0, 3).forEach(fireDevice);
      }
      items.forEach((x) => seen.current.add(x.id));
      prevU.current = r.unread;
      setD(r);
    } catch {}
  };
  useEffect(() => {
    ld();
    const t = setInterval(ld, 15000);
    const onPay = (ev) => {
      playNotify();
      if (ev?.detail?.text)
        fireDevice({
          id: "pay_" + Date.now(),
          text: ev.detail.text,
          leadId: ev.detail.leadId,
        });
      setTimeout(ld, 800);
    };
    window.addEventListener("crm:notify", onPay);
    return () => {
      clearInterval(t);
      window.removeEventListener("crm:notify", onPay);
    };
  }, []);
  useEffect(() => {
    if (!o) return;
    const onK = (e) => {
      if (e.key === "Escape" || e.key === "Esc" || e.keyCode === 27)
        setO(false);
    };
    const onM = (e) => {
      if (wrap.current && !wrap.current.contains(e.target)) setO(false);
    };
    document.addEventListener("keydown", onK, true);
    document.addEventListener("mousedown", onM);
    return () => {
      document.removeEventListener("keydown", onK, true);
      document.removeEventListener("mousedown", onM);
    };
  }, [o]);
  const toggle = async () => {
    const n = !o;
    setO(n);
    if (n) {
      if (perm === "default") askPerm();
      await ld();
    }
  };
  const dismiss = async (id) => {
    playSwoosh();
    if (id) {
      setEx((x) => (x.includes(id) ? x : [...x, id]));
      setTimeout(async () => {
        setD((x) => ({
          ...x,
          items: x.items.filter((i) => i.id !== id),
          unread: x.items.filter((i) => i.id !== id && !i.read).length,
        }));
        setEx((x) => x.filter((k) => k !== id));
        try {
          await crm.api("/notifications?id=" + encodeURIComponent(id), {
            method: "DELETE",
          });
        } catch {
          ld();
        }
      }, 260);
      return;
    }
    const ids = d.items.map((i) => i.id);
    if (!ids.length) return;
    ids.forEach((k, idx) =>
      setTimeout(() => setEx((x) => (x.includes(k) ? x : [...x, k])), idx * 70),
    );
    setTimeout(
      async () => {
        setD((x) => ({ ...x, items: [], unread: 0 }));
        setEx([]);
        try {
          await crm.api("/notifications", { method: "DELETE" });
        } catch {
          ld();
        }
      },
      ids.length * 70 + 260,
    );
  };
  return (
    <div ref={wrap} className="crm-bell-wrap">
      <button
        type="button"
        className="btn btn-outline-light shadow btn-sm crm-bell-btn"
        onClick={toggle}
        aria-label="Alerts"
        aria-expanded={o}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M10 5a2 2 0 1 1 4 0a7 7 0 0 1 4 6v3a4 4 0 0 0 2 3h-16a4 4 0 0 0 2 -3v-3a7 7 0 0 1 4 -6" />
          <path d="M9 17v1a3 3 0 0 0 6 0v-1" />
        </svg>
        {d.unread > 0 && <span className="badge bg-danger">{d.unread}</span>}
      </button>
      {o && (
        <div className="card crm-bell-drop">
          <div className="card-body p-2">
            {perm === "default" && (
              <div className="px-2 pb-2 mb-1 border-bottom d-flex justify-content-between align-items-center gap-2">
                <small className="text-muted">Device alerts off</small>
                <button
                  type="button"
                  className="btn btn-sm btn-primary py-0 px-2"
                  onClick={askPerm}
                >
                  Enable
                </button>
              </div>
            )}
            {d.items.length ? (
              <>
                <div className="d-flex justify-content-between align-items-center px-2 pb-2 border-bottom">
                  <small className="fw-semibold text-muted">
                    Alerts ({d.items.length})
                  </small>
                  <div className="d-flex align-items-center gap-1">
                    {go && (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-primary py-0 px-2"
                        onClick={() => {
                          setO(false);
                          go("notifications");
                        }}
                      >
                        View all
                      </button>
                    )}
                    <button
                      type="button"
                      data-sound="none"
                      className="btn btn-sm btn-outline-light py-0 px-2"
                      disabled={!!ex.length}
                      onClick={() => dismiss("")}
                    >
                      Clear all
                    </button>
                  </div>
                </div>
                {d.items.map((n) => (
                  <div
                    key={n.id}
                    className={
                      "p-2 border-bottom d-flex justify-content-between align-items-start gap-2 crm-alert-item" +
                      (ex.includes(n.id) ? " exit" : "")
                    }
                    style={{ cursor: n.leadId ? "pointer" : "default" }}
                    onClick={() => {
                      if (!n.read) {
                        crm
                          .api("/notifications", {
                            method: "POST",
                            body: { action: "markRead", id: n.id },
                          })
                          .catch(() => {});
                        setD((x) => ({
                          ...x,
                          unread: Math.max(0, x.unread - 1),
                          items: x.items.map((i) =>
                            i.id === n.id ? { ...i, read: true } : i,
                          ),
                        }));
                      }
                      if (n.leadId) {
                        setO(false);
                        openLead(n.leadId);
                      }
                    }}
                  >
                    <div className="min-width-0">
                      <small className={n.read ? "text-muted" : "fw-medium"}>
                        {n.text}
                      </small>
                      <br />
                      <small className="text-muted">
                        {new Date(n.at).toLocaleString("en-IN")}
                      </small>
                    </div>
                    <button
                      type="button"
                      data-sound="none"
                      className="btn btn-sm border-0 p-1 text-muted flex-shrink-0"
                      aria-label="Dismiss"
                      onClick={(e) => {
                        e.stopPropagation();
                        dismiss(n.id);
                      }}
                    >
                      <i className="ti ti-x" />
                    </button>
                  </div>
                ))}
              </>
            ) : (
              <div className="text-center p-3">
                <p className="text-muted mb-2">No new alerts.</p>
                {go && (
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-primary py-1 px-2"
                    onClick={() => {
                      setO(false);
                      go("notifications");
                    }}
                  >
                    View all notifications
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
