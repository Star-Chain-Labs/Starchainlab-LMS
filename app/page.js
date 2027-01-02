"use client";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useCRM, USE_API, day, STAGES, OWNERS, LINES } from "../lib/store";
import {
  readCrmDrag,
  startCrmDrag,
  clearCrmDrag,
  subscribeDragState,
  extractPhoneFromText,
  createDragItem,
} from "../lib/drag";
import {
  isTargetValid,
  executeDropAction,
  executeSubDropAction,
  executeRecipe,
} from "../lib/dnd-registry";
import { toast } from "../lib/toast";
import {
  preloadPage,
  preloadLeadDetail,
  preloadCorePages,
} from "../lib/preload";
import { PageSkeleton, Avatar, Modal, Field, DynamicSelect } from "../components/ui";
import Bell from "../components/Bell";
import WhatsAppIcon from "../components/WhatsAppIcon";
import HeaderSearch from "../components/HeaderSearch";
import ProfileMenu from "../components/ProfileMenu";
import Toaster from "../components/Toast";
import NotFoundView from "../components/NotFoundView";
import "driver.js/dist/driver.css";
import { startPageTour } from "../lib/dash-tour";
import {
  installUiSounds,
  playSidebar,
  playResize,
  playReveal,
} from "../lib/sound";

const Skel = () => <PageSkeleton />;
const retry = (fn, n = 2) =>
  fn().catch((e) => {
    if (n > 0) return new Promise((r) => setTimeout(r, 250)).then(() => retry(fn, n - 1));
    const msg = String(e?.message || e || "");
    if (typeof window !== "undefined" && /ChunkLoadError|Loading chunk|dynamically imported module/i.test(msg)) {
      try {
        if (!sessionStorage.getItem("crm_chunk_reload")) {
          sessionStorage.setItem("crm_chunk_reload", "1");
          window.location.reload();
        }
      } catch {}
    }
    return Promise.reject(e);
  });
const Dashboard = dynamic(
  () => retry(() => import("../components/Dashboard")),
  { loading: Skel },
);
const Leads = dynamic(() => retry(() => import("../components/Leads")), {
  loading: Skel,
});
const Pipeline = dynamic(() => retry(() => import("../components/Pipeline")), {
  loading: Skel,
});
const LeadDetail = dynamic(
  () => retry(() => import("../components/LeadDetail")),
  { loading: Skel },
);
const FollowUps = dynamic(
  () => retry(() => import("../components/FollowUps")),
  { loading: Skel },
);
const Calls = dynamic(() => retry(() => import("../components/Calls")), {
  loading: Skel,
});
const NumberTree = dynamic(
  () => retry(() => import("../components/NumberTree")),
  { loading: Skel },
);
const Billing = dynamic(() => retry(() => import("../components/Billing")), {
  loading: Skel,
});
const Quotations = dynamic(
  () => retry(() => import("../components/Quotations")),
  { loading: Skel },
);
const TeamNumbers = dynamic(
  () => retry(() => import("../components/TeamNumbers")),
  { loading: Skel },
);
// const WhatsApp=dynamic(()=>retry(()=>import('../components/WhatsApp')),{loading:Skel});
const WhatsAppWeb = dynamic(
  () => retry(() => import("../components/WhatsAppWeb")),
  { loading: Skel },
);
const Gmail = dynamic(() => retry(() => import("../components/Gmail")), {
  loading: Skel,
});
const AdReport = dynamic(() => retry(() => import("../components/AdReport")), {
  loading: Skel,
});
const Integrations = dynamic(
  () => retry(() => import("../components/Integrations")),
  { loading: Skel },
);
const Notifications = dynamic(
  () => retry(() => import("../components/Notifications")),
  { loading: Skel },
);
const UpiPayments = dynamic(
  () => retry(() => import("../components/UpiPayments")),
  { loading: Skel },
);
const Trash = dynamic(() => retry(() => import("../components/Trash")), {
  loading: Skel,
});
const Login = dynamic(() => retry(() => import("../components/Login")), {
  loading: Skel,
});
const CallBar = dynamic(() => retry(() => import("../components/CallBar")), {
  ssr: false,
});
const EstimateModal = dynamic(
  () =>
    retry(() =>
      import("../components/Modals").then((m) => ({
        default: m.EstimateModal,
      })),
    ),
  { ssr: false },
);
const ActModal = dynamic(
  () =>
    retry(() =>
      import("../components/Modals").then((m) => ({ default: m.ActModal })),
    ),
  { ssr: false },
);
const StageModal = dynamic(
  () =>
    retry(() =>
      import("../components/Modals").then((m) => ({ default: m.StageModal })),
    ),
  { ssr: false },
);
const DropDock = dynamic(() => retry(() => import("../components/DropDock")), {
  ssr: false,
});
const SendToMenu = dynamic(
  () => retry(() => import("../components/SendToMenu")),
  { ssr: false },
);
const PaymentLinkShareModal = dynamic(
  () => retry(() => import("../components/PaymentLinkShareModal")),
  { ssr: false },
);
const NAV = [
  ["dashboard", "Dashboard", "dashboard"],
  ["leads", "Leads", "chart-arcs"],
  /* ['inbox','WhatsApp Inbox','brand-whatsapp'], */ [
    "waweb",
    "WhatsApp Web",
    "brand-whatsapp",
  ],
  ["gmail", "Gmail", "mail"],
  ["pipeline", "Pipeline", "timeline-event-exclamation"],
  ["follow", "Follow-ups", "calendar-time"],
  ["calls", "Calls", "phone-call"],
  ["tree", "Number Tree", "hierarchy"],
  ["billing", "Billing", "file-invoice"],
  ["upiPayments", "Payments", "report-money"],
  ["quotations", "Quotations", "file-report"],
  ["adreport", "Ad Report", "chart-bar"],
  ["users", "Team & Numbers", "user-shield"],
  ["integrations", "Integrations", "settings"],
  ["notifications", "Notifications", "bell"],
  ["trash", "Trash", "trash"],
];
const V = {
  dashboard: Dashboard,
  leads: Leads,
  pipeline: Pipeline,
  follow: FollowUps,
  calls: Calls,
  tree: NumberTree,
  billing: Billing,
  upiPayments: UpiPayments,
  quotations: Quotations,
  users: TeamNumbers,
  /* inbox:WhatsApp, */ waweb: WhatsAppWeb,
  gmail: Gmail,
  adreport: AdReport,
  integrations: Integrations,
  notifications: Notifications,
  trash: Trash,
};
const SLUG = {
  dashboard: "dashboard",
  leads: "leads",
  /* inbox:'whatsapp-inbox', */ waweb: "whatsapp-web",
  gmail: "gmail",
  pipeline: "pipeline",
  follow: "follow-ups",
  calls: "calls",
  tree: "number-tree",
  billing: "billing",
  upiPayments: "payments",
  quotations: "quotations",
  adreport: "ad-report",
  users: "team-numbers",
  integrations: "integrations",
  notifications: "notifications",
  trash: "trash",
};
const BY_SLUG = Object.fromEntries(
  Object.entries(SLUG).map(([k, v]) => [v, k]),
);
const parsePath = (p) => {
  const s = String(p || "/")
    .replace(/^\/+|\/+$/g, "")
    .split("/")
    .filter(Boolean);
  if (!s.length) return { pg: "dashboard", lid: null };
  if (s[0] === "leads" && s[1] && s.length === 2) return { pg: "leads", lid: s[1] };
  if (s.length === 1 && BY_SLUG[s[0]]) return { pg: BY_SLUG[s[0]], lid: null };
  return { pg: "notFound", lid: null };
};
export default function Page() {
  const path = usePathname(),
    init = parsePath(path);
  const crm = useCRM(),
    [pg, setPg] = useState(init.pg),
    [nav, setNav] = useState(false),
    [lid, setLid] = useState(init.lid),
    [flt, setFlt] = useState({}),
    [sideW, setSideW] = useState(252),
    [resizing, setResizing] = useState(false),
    [tip, setTip] = useState(null),
    [dragOver, setDragOver] = useState(null),
    [activeDrag, setActiveDrag] = useState(null),
    [subMenu, setSubMenu] = useState(null),
    [dockItems, setDockItems] = useState([]),
    [sendToItem, setSendToItem] = useState(null),
    [undoBox, setUndoBox] = useState(null),
    [dropEst, setDropEst] = useState(null),
    [dropPayShare, setDropPayShare] = useState(null),
    [dropAct, setDropAct] = useState(null),
    [dropStage, setDropStage] = useState(null),
    [dropOwner, setDropOwner] = useState(null),
    [dropLine, setDropLine] = useState(null);
  const showUndo = (u) => {
    setUndoBox(u);
    setTimeout(() => setUndoBox((cur) => (cur === u ? null : cur)), 8000);
  };
  const hoverSubRef = useRef(null);
  useEffect(
    () =>
      subscribeDragState((d) => {
        setActiveDrag(d);
        if (!d) {
          clearTimeout(hoverSubRef.current);
          setSubMenu(null);
          setDragOver(null);
        }
      }),
    [],
  );
  useEffect(() => {
    const onSend = (e) => {
      if (e.detail) setSendToItem(createDragItem(e.detail));
    };
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (lid) {
          const cur = (crm.leads || []).find((x) => x.id === lid);
          if (cur)
            setSendToItem(
              createDragItem({
                type: "lead",
                leadId: cur.id,
                name: cur.name,
                phone: cur.phone,
                email: cur.email,
                stage: cur.stage,
                source: cur.source,
              }),
            );
        }
      }
    };
    window.addEventListener("crm-send-to", onSend);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("crm-send-to", onSend);
      window.removeEventListener("keydown", onKey);
    };
  }, [lid, crm.leads]);
  useEffect(() => {
    const onStart = (e) => {
      if (e.dataTransfer?.types?.includes("application/x-crm-entity")) return;
      const sel = window.getSelection?.()?.toString?.() || "";
      const phone = extractPhoneFromText(sel);
      if (phone)
        startCrmDrag(e, {
          type: "text_phone",
          phone,
          name: phone,
          source: "Text Selection",
        });
    };
    const onEnd = () => clearCrmDrag();
    document.addEventListener("dragstart", onStart);
    document.addEventListener("dragend", onEnd);
    return () => {
      document.removeEventListener("dragstart", onStart);
      document.removeEventListener("dragend", onEnd);
    };
  }, []);
  useEffect(() => {
    try {
      const w = Number(localStorage.getItem("crm_side_w"));
      if (w >= 72 && w <= 340) setSideW(w < 135 ? 72 : w);
    } catch {}
  }, []);
  useEffect(() => {
    const sync = () => {
      const x = parsePath(window.location.pathname);
      setPg(x.pg);
      setLid(x.lid);
    };
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  useEffect(() => installUiSounds(), []);
  useEffect(() => {
    if (!crm.loading && !crm.needLogin) playReveal();
  }, [pg, lid, crm.loading, crm.needLogin]);
  useEffect(() => {
    preloadPage(init.pg);
  }, []);
  useEffect(() => {
    if (!crm.loading && !crm.needLogin)
      return preloadCorePages(undefined, crm.api);
  }, [crm.loading, crm.needLogin]);
  useEffect(() => {
    if (!nav) return;
    const k = (e) => {
      if (e.key === "Escape" || e.key === "Esc" || e.keyCode === 27)
        setNav(false);
    };
    document.addEventListener("keydown", k, true);
    return () => document.removeEventListener("keydown", k, true);
  }, [nav]);
  const pushUrl = (u) => {
    if (typeof window !== "undefined" && window.location.pathname !== u)
      window.history.pushState(null, "", u);
  };
  useEffect(() => {
    if (crm.loading || crm.needLogin) return;
    try {
      const saved = localStorage.getItem("crm_last_path");
      if (saved && saved !== "/" && window.location.pathname === "/") {
        localStorage.removeItem("crm_last_path");
        const x = parsePath(saved);
        setPg(x.pg);
        setLid(x.lid);
        window.history.replaceState(null, "", saved);
      }
    } catch {}
  }, [crm.loading, crm.needLogin]);
  const go = (p, f = {}) => {
    setPg(p);
    setFlt(f);
    setLid(null);
    setNav(false);
    pushUrl("/" + (SLUG[p] || "dashboard"));
    if (USE_API && p === "calls") crm.refresh?.();
  };
  useEffect(() => {
    const h = (e) => {
      const d = e.detail || {};
      go("waweb", {
        waPhone: d.phone || "",
        waName: d.name || "",
        waText: d.text || "",
      });
    };
    window.addEventListener("crm-open-wa", h);
    return () => window.removeEventListener("crm-open-wa", h);
  }, []);
  useEffect(() => {
    if (crm.loading || crm.needLogin || !crm.me) return;
    const key = lid ? "leaddetail" : pg;
    if (!key || key === "notFound") return;
    const timer = setTimeout(() => startPageTour(key), 800);
    return () => clearTimeout(timer);
  }, [crm.loading, crm.needLogin, crm.me, pg, lid]);

  if (crm.loading)
    return (
      <>
        <Toaster />
        <div
          className="crm-login crm-boot"
          style={{
            minHeight: "100dvh",
            width: "100%",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 14,
            padding: 24,
            textAlign: "center",
          }}
        >
          <img
            src="/logo.png"
            alt="StarChain Labs"
            className="crm-login-logo"
          />
          <div className="spin" />
          <small className="text-muted fw-medium">Loading…</small>
        </div>
      </>
    );
  if (crm.needLogin)
    return (
      <>
        <Toaster />
        <Login crm={crm} />
      </>
    );
  const adm = crm.isAdmin,
    menu = NAV.filter(
      (n) => adm || !["users", "adreport", "integrations", "upiPayments"].includes(n[0]),
    ).filter(
      (n) =>
        USE_API ||
        !["users", "inbox", "adreport", "integrations", "waweb", "upiPayments"].includes(n[0]),
    );
  const curPg = pg === "notFound" ? "notFound" : menu.some((m) => m[0] === pg) ? pg : "dashboard";
  const openLead = (id) => {
    if (id) preloadLeadDetail();
    setLid(id);
    if (id) pushUrl("/leads/" + id);
    else pushUrl("/" + (SLUG[curPg] || "dashboard"));
  };
  if (!lid && curPg === "notFound") {
    return (
      <>
        <Toaster />
        <NotFoundView badPath={path} onHome={() => go("dashboard")} fullPage />
      </>
    );
  }
  const View = V[curPg];
  const collapsed = sideW <= 120;
  const setWidth = (w, fromW = sideW) => {
    const n = w <= 120 ? 72 : Math.min(340, Math.max(121, Math.round(w)));
    setSideW(n);
    try {
      localStorage.setItem("crm_side_w", String(n));
    } catch {}
    if (fromW <= 120 !== n <= 120) playSidebar(n > 120);
    return n;
  };
  const startResize = (e) => {
    if (e.button && e.button !== 0) return;
    e.preventDefault();
    setResizing(true);
    setTip(null);
    const startW = sideW;
    let lastSndW = startW,
      lastSndT = 0;
    const move = (ev) => {
      const w = Math.min(340, Math.max(72, Math.round(ev.clientX)));
      setSideW(w);
      const t = performance.now();
      if (Math.abs(w - lastSndW) >= 12 && t - lastSndT >= 95) {
        playResize(w > lastSndW);
        lastSndW = w;
        lastSndT = t;
      }
    };
    const up = (ev) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      setResizing(false);
      const x = Math.round(ev.clientX);
      if (startW <= 120 && x > 92 && x <= 150) {
        setWidth(215, startW);
        return;
      }
      setWidth(x, startW);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };
  const showTip = (e, text) => {
    if (!collapsed || window.innerWidth < 992) return;
    const r = e.currentTarget.getBoundingClientRect();
    setTip({ text, top: r.top + r.height / 2 });
  };
  const getSubItems = (k) => {
    if (k === "pipeline") return STAGES.map((s) => ({ value: s, label: s }));
    if (k === "follow")
      return [
        { value: day(0), label: "Today" },
        { value: day(1), label: "Tomorrow" },
        { value: day(7), label: "Next Week" },
      ];
    if (k === "users") return OWNERS.map((o) => ({ value: o, label: o }));
    if (k === "tree")
      return LINES.map((ln, idx) => ({
        value: String(idx),
        label: `Line ${idx + 1}: ${ln}`,
      }));
    return [];
  };
  const addToDock = (batch) =>
    setDockItems((prev) => {
      const seen = new Set(prev.map((x) => x.leadId || x.phone10));
      return [
        ...prev,
        ...batch.filter((x) => !seen.has(x.leadId || x.phone10)),
      ];
    });
  const onDropSidebar = (e, k) => {
    e.preventDefault();
    clearTimeout(hoverSubRef.current);
    setDragOver(null);
    setSubMenu(null);
    const item = readCrmDrag(e);
    clearCrmDrag();
    if (!item) return;
    executeDropAction(item, k, {
      crm,
      go,
      openLead,
      addToDock,
      setDropEst,
      setDropPayShare,
      setDropAct: (l) => setDropAct({ lead: l, follow: "" }),
      setDropOwner,
      setDropLine,
      setUndo: showUndo,
      toast,
      nextDay: day,
      role: crm.me?.role || "",
    });
  };
  const onDropSub = (e, k, val) => {
    e.preventDefault();
    e.stopPropagation();
    clearTimeout(hoverSubRef.current);
    setDragOver(null);
    setSubMenu(null);
    const item = readCrmDrag(e);
    clearCrmDrag();
    if (!item) return;
    executeSubDropAction(item, k, val, {
      crm,
      setDropStage,
      setDropAct,
      setUndo: showUndo,
      toast,
      nextDay: day,
      role: crm.me?.role || "",
    });
  };
  const doLogout = () => {
    if (
      !crm.pending ||
      window.confirm(
        crm.pending +
          " change(s) have not been saved to the server yet. Logging out will discard them. Are you sure you want to log out?",
      )
    ) {
      try {
        localStorage.setItem("crm_last_path", window.location.pathname);
      } catch {}
      crm.logout();
    }
  };
  return (
    <div
      className={
        "main-wrapper" +
        (resizing ? " resizing" : "") +
        (curPg === "waweb" && !lid ? " waweb-page" : "") +
        (curPg === "gmail" && !lid ? " gmail-page" : "")
      }
      style={{ "--sidenav-width": sideW + "px" }}
    >
      <Toaster />
      <header className="navbar-header">
        <div className="page-container topbar-menu">
          <div className="d-flex align-items-center gap-2 flex-shrink-0">
            <button
              className="btn topbar-link d-lg-none"
              onClick={() => setNav(true)}
              aria-label="Menu"
            >
              <i className="ti ti-menu-deep fs-20" />
            </button>
            <img
              src="/logo.png"
              alt="StarChain Labs"
              className="crm-header-logo d-lg-none"
            />
          </div>
          <HeaderSearch crm={crm} openLead={openLead} go={go} />
          <div className="d-flex align-items-center gap-2 flex-shrink-0">
            {crm.busy && <small className="text-muted">Syncing…</small>}
            {USE_API && <Bell crm={crm} openLead={openLead} go={go} />}
            <ProfileMenu
              crm={crm}
              go={go}
              onLogout={doLogout}
              useApi={USE_API}
              onStartTour={() => startPageTour(lid ? "leaddetail" : curPg, { force: true })}
            />
          </div>
        </div>
      </header>
      <div
        className={
          "sidebar" + (nav ? " open" : "") + (collapsed ? " collapsed" : "")
        }
        id="sidebar"
      >
        <div className="sidebar-logo">
          <a className="logo logo-normal">
            <img
              src="/logo.png"
              alt="StarChain Labs"
              className="crm-sidebar-logo"
            />
          </a>
          <button
            className="sidebar-close border-0 bg-transparent p-0 d-lg-none"
            onClick={() => setNav(false)}
            aria-label="Close"
          >
            <i className="ti ti-x" />
          </button>
        </div>
        <div className="sidebar-inner">
          <div id="sidebar-menu" className="sidebar-menu">
            <ul>
              <li className="menu-title">
                <span>CRM</span>
              </li>
              <li>
                <ul>
                  {menu.map(([k, l, i]) => {
                    const valid = activeDrag
                      ? isTargetValid(activeDrag, k, crm.me?.role || "")
                      : false;
                    const dimmed =
                      activeDrag &&
                      activeDrag.type !== "nav_widget" &&
                      !valid;
                    return (
                      <li key={k} className="submenu">
                        <a
                          draggable={k !== "dashboard"}
                          onDragStart={(e) => {
                            if (k === "dashboard") return;
                            startCrmDrag(e, {
                              type: "nav_widget",
                              navKey: k,
                              name: l,
                              icon: i,
                            });
                            e.dataTransfer.setData(
                              "application/x-crm-dash",
                              JSON.stringify({
                                source: "sidebar",
                                id: `nav:${k}`,
                                navKey: k,
                                name: l,
                                icon: i,
                              }),
                            );
                          }}
                          onDragEnd={clearCrmDrag}
                          className={
                            (curPg === k && !lid ? "active" : "") +
                            (dragOver === k ? " border border-danger" : "")
                          }
                          style={{
                            ...(dragOver === k
                              ? {
                                  background: "rgba(228,31,7,0.12)",
                                  outline: "2px dashed #e41f07",
                                  outlineOffset: "-2px",
                                  borderRadius: 8,
                                }
                              : valid
                                ? {
                                    outline: "1px dashed rgba(228,31,7,0.35)",
                                    outlineOffset: "-2px",
                                    borderRadius: 8,
                                  }
                                : undefined),
                            ...(dimmed ? { opacity: 0.4 } : undefined),
                            transition: "opacity .15s ease",
                          }}
                          onClick={() => go(k)}
                          onDragOver={(e) => {
                            const cur = activeDrag || readCrmDrag(e);
                            if (
                              !cur ||
                              !isTargetValid(cur, k, crm.me?.role || "")
                            )
                              return;
                            e.preventDefault();
                            if (dragOver !== k) {
                              setDragOver(k);
                              clearTimeout(hoverSubRef.current);
                              const subs = getSubItems(k);
                              if (subs.length) {
                                const r =
                                  e.currentTarget.getBoundingClientRect();
                                hoverSubRef.current = setTimeout(
                                  () =>
                                    setSubMenu({
                                      k,
                                      label: l,
                                      top: Math.max(
                                        12,
                                        Math.min(
                                          window.innerHeight - 240,
                                          r.top,
                                        ),
                                      ),
                                      left: sideW + 8,
                                      items: subs,
                                    }),
                                  320,
                                );
                              }
                            }
                          }}
                          onDragLeave={() => {
                            if (dragOver === k) setDragOver(null);
                          }}
                          onDrop={(e) => onDropSidebar(e, k)}
                          onMouseEnter={(e) => {
                            preloadPage(k, crm.api);
                            showTip(e, l);
                          }}
                          onTouchStart={() => preloadPage(k, crm.api)}
                          onMouseLeave={() => setTip(null)}
                          onFocus={(e) => {
                            preloadPage(k, crm.api);
                            showTip(e, l);
                          }}
                          onBlur={() => setTip(null)}
                          role="button"
                          tabIndex={0}
                          aria-label={l}
                          onKeyDown={(e) => e.key === "Enter" && go(k)}
                        >
                          <i
                            className={
                              k === "inbox" ||
                              k === "waweb" ||
                              k === "notifications"
                                ? ""
                                : "ti ti-" + i
                            }
                          >
                            {(k === "inbox" || k === "waweb") && (
                              <WhatsAppIcon />
                            )}
                            {k === "notifications" && (
                              <svg
                                xmlns="http://www.w3.org/2000/svg"
                                width="16"
                                height="16"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                className="icon icon-tabler icons-tabler-outline icon-tabler-bell-ringing"
                              >
                                <path
                                  stroke="none"
                                  d="M0 0h24v24H0z"
                                  fill="none"
                                />
                                <path d="M10 5a2 2 0 0 1 4 0a7 7 0 0 1 4 6v3a4 4 0 0 0 2 3h-16a4 4 0 0 0 2 -3v-3a7 7 0 0 1 4 -6" />
                                <path d="M9 17v1a3 3 0 0 0 6 0v-1" />
                                <path d="M21 6.727a11.05 11.05 0 0 0 -2.794 -3.727" />
                                <path d="M3 6.727a11.05 11.05 0 0 1 2.792 -3.727" />
                              </svg>
                            )}
                          </i>
                          <span>{l}</span>
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </li>
            </ul>
          </div>
        </div>
        {crm.me && (
          <div className="crm-side-profile">
            <div
              onMouseEnter={(e) =>
                showTip(e, `${crm.me.name} (${crm.me.role})`)
              }
              onMouseLeave={() => setTip(null)}
            >
              <Avatar n={crm.me.name} />
            </div>
            <div className="min-width-0 crm-side-user" style={{ flex: 1 }}>
              <div className="fw-semibold text-truncate fs-14">
                {crm.me.name}
              </div>
              <small className="text-muted text-capitalize d-block">
                {crm.me.role}
              </small>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-outline-light shadow flex-shrink-0"
              onClick={doLogout}
              onMouseEnter={(e) => showTip(e, "Logout")}
              onMouseLeave={() => setTip(null)}
              aria-label="Logout"
            >
              <i className="ti ti-arrow-bar-to-left" />
            </button>
          </div>
        )}
        <div
          className="crm-side-resizer"
          onPointerDown={startResize}
          onDoubleClick={() => setWidth(collapsed ? 252 : 72)}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          title="Drag to resize · Double-click to collapse/expand"
        />
        <button
          type="button"
          data-sound="none"
          className="crm-side-toggle"
          onClick={() => setWidth(collapsed ? 252 : 72)}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          <i className={"ti ti-chevron-" + (collapsed ? "right" : "left")} />
        </button>
      </div>
      {collapsed && tip && (
        <div
          className="crm-side-tip"
          style={{ top: tip.top, left: sideW + 10 }}
        >
          {tip.text}
        </div>
      )}
      {subMenu && activeDrag && (
        <div
          className="card shadow-lg border"
          style={{
            position: "fixed",
            top: subMenu.top,
            left: subMenu.left,
            zIndex: 10070,
            minWidth: 190,
            maxWidth: 250,
            padding: 6,
          }}
          onDragOver={(e) => e.preventDefault()}
        >
          <div
            className="px-2 py-1 border-bottom mb-1 fw-semibold text-muted"
            style={{ fontSize: 11 }}
          >
            {subMenu.label} — Drop to pick:
          </div>
          <div className="d-flex flex-column gap-1">
            {subMenu.items.map((it) => (
              <div
                key={it.value}
                className="px-2 py-1 rounded border"
                style={{
                  fontSize: 12.5,
                  cursor: "copy",
                  background: "#f8fafc",
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.currentTarget.style.background = "#fee2e2";
                }}
                onDragLeave={(e) => {
                  e.currentTarget.style.background = "#f8fafc";
                }}
                onDrop={(e) => onDropSub(e, subMenu.k, it.value)}
              >
                {it.label}
              </div>
            ))}
          </div>
        </div>
      )}
      {nav && <div className="sidebar-overlay" onClick={() => setNav(false)} />}
      <div className="page-wrapper">
        <div
          className={
            "content" +
            ((curPg === "waweb" || curPg === "gmail") && !lid ? " p-0" : "")
          }
        >
          {crm.offline && (
            <div className="alert alert-warning d-flex justify-content-between align-items-center gap-2 flex-wrap">
              <span>
                <i className="ti ti-alert-triangle me-1" />
                Unable to connect to the server. Working with local data
                {crm.pending ? ` (${crm.pending} change(s) pending sync)` : ""}.
                Will retry automatically.
              </span>
              <button
                className="btn btn-sm btn-outline-light shadow flex-shrink-0"
                onClick={crm.retry}
              >
                <i className="ti ti-refresh me-1" />
                Retry
              </button>
            </div>
          )}
          {crm.err && (
            <div className="alert alert-warning d-flex justify-content-between align-items-center">
              {crm.err}
              <button
                className="btn btn-sm border-0"
                onClick={() => crm.setErr("")}
                aria-label="Close"
              >
                <i className="ti ti-x" />
              </button>
            </div>
          )}
          <div key={lid ? "lead-" + lid : curPg} className="crm-page-enter">
            {lid ? (
              <LeadDetail
                crm={crm}
                id={lid}
                go={go}
                back={() => openLead(null)}
              />
            ) : curPg === "notFound" ? (
              <NotFoundView badPath={path} onHome={() => go("dashboard")} />
            ) : (
              <View
                crm={crm}
                openLead={openLead}
                go={go}
                filter={flt}
                initialLeadId={
                  curPg === "quotations" ? flt?.quotLeadId || "" : ""
                }
                onConsumedLead={() => setFlt({})}
                openNav={() => setNav(true)}
              />
            )}
          </div>
        </div>
      </div>
      {dropEst && (
        <EstimateModal
          lead={dropEst}
          crm={crm}
          forceNew
          onClose={() => setDropEst(null)}
        />
      )}
      {dropPayShare && (
        <PaymentLinkShareModal
          link={dropPayShare}
          crm={crm}
          onClose={() => setDropPayShare(null)}
        />
      )}
      {dropAct && (
        <ActModal
          leads={crm.leads}
          lead={dropAct.lead}
          initialFollow={dropAct.follow || ""}
          onClose={() => setDropAct(null)}
          onSave={(...a) => {
            crm.logAct(...a);
            setDropAct(null);
          }}
        />
      )}
      {dropStage && (
        <StageModal
          lead={dropStage.lead}
          to={dropStage.to}
          onClose={() => setDropStage(null)}
          onSave={(n, f) => {
            crm.moveStage(dropStage.lead.id, dropStage.to, n, f);
            setDropStage(null);
          }}
        />
      )}
      {dropOwner && (
        <Modal
          title={`Assign Owner — ${dropOwner.name}`}
          onClose={() => setDropOwner(null)}
        >
          <Field l="Select Team Member">
            <DynamicSelect
              searchable
              ariaLabel="Select Team Member"
              value={dropOwner.owner || ""}
              onChange={(v) => {
                if (v) {
                  crm.updateLead(dropOwner.id, { owner: v });
                  toast.success(`Assigned to ${v}`);
                  setDropOwner(null);
                }
              }}
              options={OWNERS}
            />
          </Field>
        </Modal>
      )}
      {dropLine && (
        <Modal
          title={`Assign WhatsApp Line — ${dropLine.name}`}
          onClose={() => setDropLine(null)}
        >
          <Field l="Select Line">
            <DynamicSelect
              ariaLabel="Select Line"
              value={String(dropLine.line ?? 0)}
              onChange={(v) => {
                crm.updateLead(dropLine.id, { line: Number(v) });
                toast.success("WhatsApp line updated");
                setDropLine(null);
              }}
              options={LINES.map((ln, i) => ({ value: String(i), label: `Line ${i + 1}: ${ln}` }))}
            />
          </Field>
        </Modal>
      )}{" "}
      <DropDock
        crm={crm}
        items={dockItems}
        activeDrag={activeDrag}
        onAddItems={(batch) =>
          setDockItems((prev) => {
            const seen = new Set(prev.map((x) => x.leadId || x.phone10));
            return [
              ...prev,
              ...batch.filter((x) => !seen.has(x.leadId || x.phone10)),
            ];
          })
        }
        onRemoveItem={(idx) =>
          setDockItems((prev) => prev.filter((_, i) => i !== idx))
        }
        onClear={() => setDockItems([])}
      />
      {sendToItem && (
        <SendToMenu
          item={sendToItem}
          acts={crm.acts}
          role={crm.me?.role || ""}
          isAdmin={crm.isAdmin}
          onSelect={(tid) =>
            executeDropAction(sendToItem, tid, {
              crm,
              go,
              openLead,
              setDropEst,
              setDropAct: (l) => setDropAct({ lead: l, follow: "" }),
              setDropOwner,
              setDropLine,
              setUndo: showUndo,
              toast,
              nextDay: day,
              role: crm.me?.role || "",
            })
          }
          onRunRecipe={(rc) =>
            executeRecipe(sendToItem, rc, {
              crm,
              go,
              setDropEst,
              toast,
              nextDay: day,
            })
          }
          onClose={() => setSendToItem(null)}
        />
      )}
      {undoBox && (
        <div
          className="d-flex align-items-center gap-2 px-3 py-2 rounded shadow-lg"
          style={{
            position: "fixed",
            bottom: dockItems.length ? 72 : 18,
            right: 18,
            zIndex: 10045,
            background: "#0f172a",
            color: "#fff",
            border: "1px solid rgba(255,255,255,0.16)",
            fontSize: 12.5,
          }}
        >
          <span>{undoBox.label}</span>
          <button
            type="button"
            className="btn btn-sm btn-warning py-0 px-2 fw-semibold"
            onClick={() => {
              undoBox.undo?.();
              setUndoBox(null);
              toast.info("Action undone");
            }}
          >
            Undo
          </button>
          <button
            type="button"
            className="btn-close btn-close-white"
            style={{ fontSize: 9 }}
            aria-label="Close"
            onClick={() => setUndoBox(null)}
          />
        </div>
      )}
      <CallBar crm={crm} openLead={openLead} />
    </div>
  );
}
