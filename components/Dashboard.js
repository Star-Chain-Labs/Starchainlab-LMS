"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GridLayout, useContainerWidth, verticalCompactor, noCompactor } from "react-grid-layout";
import "react-grid-layout/css/styles.css";
import "driver.js/dist/driver.css";
import { startDashboardTour, DASH_TOUR_KEY } from "../lib/dash-tour";
import {
  STAGES,
  OWNERS,
  isOpen,
  inr,
  day,
  USE_API,
  followDay,
  fmtFollow,
} from "../lib/store";
import {
  getPinnedLeadIds,
  togglePinLeadId,
  startCrmDrag,
  readCrmDrag,
  clearCrmDrag,
} from "../lib/drag";
import {
  getDefaultGridLayoutV2,
  readGridLayoutV2,
  saveGridLayoutV2,
  enforceMinAndSnap,
  normalizeRowFill,
  hasCustomDashLayout,
  resetAllDashLayouts,
  GRID_NODES_V2_KEY,
} from "../lib/dash-layout";
import { computeMetricSeries } from "../lib/dash-series";
import { nodeFromLegacyId } from "../lib/dash-nodes";
import { Empty, PageHead, Avatar, DataTable, Tr, Td, STG } from "./ui";
import AdaptiveCardFrame, { MiniSparkline } from "./AdaptiveCardFrame";
import DashboardCharts from "./DashboardCharts";
import { getStatMeta, DashboardGraphCard } from "./DashboardWidget";
import FocusModal from "./FocusModal";
import { LeadForm } from "./Leads";
import { FollowModal, EstimateModal, SarvamCallModal } from "./Modals";

const sum = (a) => a.reduce((s, l) => s + (+l.value || 0), 0);
const COLOR_HEX = {
  info: "#0dcaf0",
  primary: "#e41f07",
  warning: "#ffc107",
  success: "#198754",
  danger: "#dc3545",
  secondary: "#6f42c1",
};

export default function Dashboard({ crm, openLead, go }) {
  const { leads } = crm,
    t = day(),
    op = leads.filter(isOpen),
    won = leads.filter((l) => l.stage === "Won"),
    [ad, setAd] = useState(null),
    [qa, setQa] = useState(null),
    [waStats, setWaStats] = useState(null),
    [pinIds, setPinIds] = useState([]),
    [items, setItems] = useState(() => getDefaultGridLayoutV2()),
    [customLayout, setCustomLayout] = useState(false),
    [kbMenu, setKbMenu] = useState(null),
    [mergeHoverId, setMergeHoverId] = useState(null),
    [focusState, setFocusState] = useState(null),
    [nodeOverrides, setNodeOverrides] = useState({}),
    [mergeTarget, setMergeTarget] = useState(null),
    draggingIdRef = useRef(null),
    mergeTimerRef = useRef(null),
    mergeCandRef = useRef(null),
    mergeTargetRef = useRef(null),
    undoRef = useRef([]),
    redoRef = useRef([]),
    [canUndo, setCanUndo] = useState(false),
    [canRedo, setCanRedo] = useState(false);

  const { width, mounted, containerRef } = useContainerWidth({ initialWidth: 1200 });
  const cols = width >= 900 ? 24 : width >= 600 ? 12 : 4;

  useEffect(() => {
    setPinIds(getPinnedLeadIds());
    const h = () => setPinIds(getPinnedLeadIds());
    window.addEventListener("crm-pins-changed", h);
    return () => window.removeEventListener("crm-pins-changed", h);
  }, []);

  const compactAndFill = useCallback((list, c) => {
    const extras = new Map();
    for (const it of list) {
      if (Array.isArray(it.compareIds) && it.compareIds.length) {
        extras.set(it.i, it.compareIds);
      }
    }
    const prepped = list.map((it) => (it.i === "widget:pinned" ? it : { ...it, minH: 1 }));
    const res = normalizeRowFill(verticalCompactor.compact(prepped, c), c);
    return res.map((it) => (extras.has(it.i) ? { ...it, compareIds: extras.get(it.i) } : it));
  }, []);

  useEffect(() => {
    const onLineDragOut = (e) => {
      const lid = e?.detail?.id;
      if (!lid) return;
      let targetId = lid;
      setItems((prev) => {
        if (prev.some((it) => it.i === lid)) {
          return prev;
        }
        const act = prev.find((it) => it.i === "chart:activity");
        const added = [
          ...prev,
          {
            i: lid,
            x: 0,
            y: (act?.y || 0) + (act?.h || 5),
            w: cols >= 24 ? 8 : cols >= 12 ? 6 : 4,
            h: 5,
            minW: 4,
            minH: 4,
          },
        ];
        const next = compactAndFill(added, cols);
        Promise.resolve().then(() => saveGridLayoutV2(next));
        return next;
      });
      setTimeout(() => {
        const el = document.querySelector(`[data-rgl-id="${targetId}"]`);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 90);
    };
    window.addEventListener("crm-line-drag-out", onLineDragOut);
    return () => window.removeEventListener("crm-line-drag-out", onLineDragOut);
  }, [cols, compactAndFill]);

  useEffect(() => {
    const syncLayout = () => {
      setItems(readGridLayoutV2());
      setCustomLayout(hasCustomDashLayout());
      try {
        const rawN = localStorage.getItem(GRID_NODES_V2_KEY);
        setNodeOverrides(rawN ? JSON.parse(rawN) : {});
      } catch {
        setNodeOverrides({});
      }
    };
    syncLayout();
    window.addEventListener("crm-dash-layout-changed", syncLayout);
    return () => window.removeEventListener("crm-dash-layout-changed", syncLayout);
  }, []);

  useEffect(() => {
    if (!mounted || !width) return;
    try {
      if (localStorage.getItem(DASH_TOUR_KEY)) return;
    } catch {
      return;
    }
    const timer = setTimeout(() => startDashboardTour(), 800);
    return () => clearTimeout(timer);
  }, [mounted, width]);

  useEffect(() => {
    if (!USE_API) return;
    let ok = true;
    crm
      .api("/wa-web/chats")
      .then((r) => {
        if (!ok || !Array.isArray(r?.chats)) return;
        const cs = r.chats,
          unread = cs.filter((c) => c.unread > 0).length,
          newMsgs = cs.filter((c) => c.at && Date.now() - c.at < 864e5).length,
          hot = cs.filter((c) =>
            /price|cost|quote|demo|interested|chahiye|details|plan|buy/i.test(
              c.last || "",
            ),
          ).length;
        setWaStats({ total: cs.length, unread, newMsgs, hot });
      })
      .catch(() => {});
    crm
      .api("/ad-report")
      .then((r) => ok && r && setAd(r))
      .catch(() => {});
    return () => {
      ok = false;
    };
  }, [crm]);

  const commitLayout = useCallback(
    (nextItems, pushHistory = true) => {
      if (pushHistory) {
        undoRef.current = [...undoRef.current.slice(-24), items];
        redoRef.current = [];
        setCanUndo(true);
        setCanRedo(false);
      }
      setItems(nextItems);
      saveGridLayoutV2(nextItems);
    },
    [items],
  );

  const handleUndo = useCallback(() => {
    if (!undoRef.current.length) return;
    const prev = undoRef.current[undoRef.current.length - 1];
    undoRef.current = undoRef.current.slice(0, -1);
    redoRef.current = [...redoRef.current, items];
    setCanUndo(undoRef.current.length > 0);
    setCanRedo(true);
    setItems(prev);
    saveGridLayoutV2(prev);
  }, [items]);

  const handleRedo = useCallback(() => {
    if (!redoRef.current.length) return;
    const next = redoRef.current[redoRef.current.length - 1];
    redoRef.current = redoRef.current.slice(0, -1);
    undoRef.current = [...undoRef.current, items];
    setCanUndo(true);
    setCanRedo(redoRef.current.length > 0);
    setItems(next);
    saveGridLayoutV2(next);
  }, [items]);

  useEffect(() => {
    const onKey = (e) => {
      if (/INPUT|TEXTAREA|SELECT/.test(e.target?.tagName || "")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))
      ) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleUndo, handleRedo]);

  const todayLeads = leads.filter(
    (l) => String(l.created || "").slice(0, 10) === t,
  ).length;
  const due = op
    .filter((l) => l.follow && followDay(l.follow) <= t)
    .sort((a, b) => (a.follow > b.follow ? 1 : -1));
  const od = op.filter((l) => l.follow && followDay(l.follow) < t).length;
  const cbLeadIds = new Set(
    (crm.acts || [])
      .filter(
        (a) =>
          a.source === "wa_ai_callback" ||
          /Callback requested via WhatsApp/i.test(a.text || ""),
      )
      .map((a) => a.leadId),
  );
  const cbLeads = op.filter((l) => cbLeadIds.has(l.id));
  const aiChats = Array.isArray(crm.aiChats) ? crm.aiChats : [];
  const fmtIst = (ms) =>
    ms
      ? new Date(ms).toLocaleString("en-IN", {
          timeZone: "Asia/Kolkata",
          day: "2-digit",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
        })
      : "";
  const paidTotal =
    (crm.payments || []).reduce((a, p) => a + (+p.amount || 0), 0) ||
    (crm.inv || [])
      .filter((d) => d.type === "Invoice" && d.status === "Paid")
      .reduce((a, d) => a + (+d.amount || 0), 0);

  const P =
    crm.perf ||
    OWNERS.map((o) => {
      const m = leads.filter((l) => l.owner === o),
        w = m.filter((l) => l.stage === "Won");
      return {
        owner: o,
        leads: m.length,
        open: m.filter(isOpen).length,
        won: w.length,
        revenue: sum(w),
        overdue: m.filter(
          (l) => isOpen(l) && l.follow && followDay(l.follow) < t,
        ).length,
      };
    });

  const ctx = useMemo(
    () => ({
      crm,
      leads,
      op,
      won,
      todayLeads,
      due,
      od,
      paidTotal,
      waStats,
      ad,
      cbLeads,
      aiChats,
      pinIds,
      go,
    }),
    [crm, leads, op, won, todayLeads, due, od, paidTotal, waStats, ad, cbLeads, aiChats, pinIds, go],
  );

  const last7Keys = useMemo(() => Array.from({ length: 7 }, (_, i) => day(i - 6)), []);

  const isItemVisible = (id) => {
    if (id === "widget:pinned") {
      return pinIds.some((pid) => leads.some((l) => l.id === pid));
    }
    if (id === "chart:meta") return Boolean(ad?.campaigns?.length);
    if (id.startsWith("wa:")) return Boolean(waStats);
    if (id.startsWith("meta:")) return Boolean(ad?.totals);
    return true;
  };

  const visibleItems = items.filter((it) => isItemVisible(it.i));
  const hiddenItems = items.filter((it) => !isItemVisible(it.i));

  const responsiveItems = useMemo(() => {
    if (cols >= 24) return visibleItems;
    const isStatId = (id) => id.startsWith("stat:") || id.startsWith("wa:") || id.startsWith("meta:");
    if (cols === 12) {
      const mapped = visibleItems.map((it) => {
        if (isStatId(it.i)) {
          return { ...it, w: it.h > 1 ? 6 : 4, minW: 3, minH: 1 };
        }
        return {
          ...it,
          w: it.w >= 16 || it.i === "widget:pinned" ? 12 : 6,
          minW: 4,
          minH: it.i === "widget:pinned" ? 2 : 4,
        };
      });
      return compactAndFill(mapped, 12);
    }
    // Phone (cols === 4): 2 stat cards per row (w=2), charts full width (w=4)
    const mapped = visibleItems.map((it) => {
      if (isStatId(it.i)) {
        return { ...it, w: it.h > 1 ? 4 : 2, minW: 2, minH: 1 };
      }
      return { ...it, w: 4, minW: 2, minH: it.i === "widget:pinned" ? 2 : 4 };
    });
    return compactAndFill(mapped, 4);
  }, [visibleItems, cols, compactAndFill]);

  const applyGridChange = (nextVisible) => {
    if (cols < 24) return; // keep desktop 24-col layout intact when viewing/tapping on mobile/tablet
    const prevMap = new Map(visibleItems.map((x) => [x.i, x]));
    const mapNext = new Map(nextVisible.map((x) => [x.i, x]));
    const mergedVisible = visibleItems.map((orig) => ({
      ...orig,
      ...(mapNext.get(orig.i) || {}),
      ...(Array.isArray(orig.compareIds) ? { compareIds: orig.compareIds } : {}),
    }));
    const snapped = enforceMinAndSnap(mergedVisible, cols, prevMap);
    const filled = compactAndFill(snapped, cols);
    commitLayout([...filled, ...hiddenItems]);
  };

  const updateItemPreset = (id, patch) => {
    const next = visibleItems.map((it) => (it.i === id ? { ...it, ...patch } : it));
    const filled = compactAndFill(next, cols);
    commitLayout([...filled, ...hiddenItems]);
    setKbMenu(null);
  };

  const removeCard = (id) => {
    commitLayout(items.filter((it) => it.i !== id));
    setKbMenu(null);
  };

  const saveNodeOverride = (cardId, nextNode) => {
    const updated = { ...nodeOverrides, [cardId]: nextNode };
    setNodeOverrides(updated);
    try {
      localStorage.setItem(GRID_NODES_V2_KEY, JSON.stringify(updated));
    } catch {}
  };

  const mergeSeriesInto = (targetId, sourceId, removeSource = false) => {
    if (!targetId || !sourceId || targetId === sourceId) return;
    let next = items
      .filter((it) => !(removeSource && it.i === sourceId))
      .map((it) => {
        if (it.i !== targetId) return it;
        const cur = Array.isArray(it.compareIds) ? it.compareIds : [];
        const compareIds = cur.includes(sourceId) ? cur : [...cur, sourceId];
        const isSmall = it.h <= 2 || it.w <= 4;
        return {
          ...it,
          compareIds,
          w: isSmall ? Math.min(cols, 12) : it.w,
          h: isSmall ? 5 : it.h,
          minW: isSmall ? 4 : it.minW,
          minH: isSmall ? 4 : it.minH,
        };
      });
    next = compactAndFill(next, cols);
    commitLayout(next);
    setMergeHoverId(null);
  };

  const unmergeSeriesFrom = (targetId, childId) => {
    const target = items.find((it) => it.i === targetId);
    let next = items.map((it) => {
      if (it.i !== targetId || !Array.isArray(it.compareIds)) return it;
      return { ...it, compareIds: it.compareIds.filter((c) => c !== childId) };
    });
    if (!next.some((it) => it.i === childId)) {
      const isStat = childId.startsWith("stat:") || childId.startsWith("wa:") || childId.startsWith("meta:");
      next.push({
        i: childId,
        x: 0,
        y: (target?.y || 0) + (target?.h || 5),
        w: isStat ? 4 : 8,
        h: isStat ? 1 : 5,
        minW: isStat ? 4 : 4,
        minH: isStat ? 1 : 4,
      });
    }
    next = compactAndFill(next, cols);
    commitLayout(next);
  };

  const renderMergePill = (id, label) => (
    <span
      className="crm-no-drag badge bg-light text-secondary border d-inline-flex align-items-center"
      style={{ cursor: "grab", fontSize: 10.5, padding: "2px 5px" }}
      draggable
      title={`Drag onto any card center to Merge & Compare ${label}`}
      onDragStart={(e) => {
        e.stopPropagation();
        e.dataTransfer.effectAllowed = "copyMove";
        e.dataTransfer.setData("application/x-crm-merge", id);
      }}
      onClick={(e) => e.stopPropagation()}
    >
      ⇄
    </span>
  );

  const renderSparkStatCard = (item) => {
    const id = item.i;
    const meta = getStatMeta(id, ctx);
    if (!meta) return null;
    const spark = computeMetricSeries(
      id,
      { leads, acts: crm.acts, calls: crm.calls || [], inv: crm.inv || [], payments: crm.payments || [] },
      last7Keys,
    );
    const stroke = COLOR_HEX[meta.color] || "#0dcaf0";
    return (
      <div
        className="card mb-0 h-100 crm-rgl-handle"
        style={{ cursor: "grab" }}
        onDoubleClick={meta.onClick}
        title="Drag to move/merge · Resize taller for full graph"
      >
        <div
          className="card-body px-3 py-2"
          style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 4, height: "100%" }}
        >
          <div className="d-flex align-items-center justify-content-between gap-1 min-width-0">
            <span className="text-muted text-truncate" style={{ fontSize: 11.5 }}>{meta.label}</span>
            {renderMergePill(id, meta.label)}
          </div>
          <div className="d-flex align-items-end justify-content-between gap-2">
            <h4 className="mb-0" style={{ fontSize: 16, fontWeight: 700, whiteSpace: "nowrap" }}>{meta.value}</h4>
            <MiniSparkline values={spark} color={stroke} />
          </div>
        </div>
      </div>
    );
  };

  const renderSmallStatCard = (item) => {
    const id = item.i;
    const meta = getStatMeta(id, ctx);
    if (!meta) return null;
    const valStr = String(meta.value ?? "");
    const valSize = valStr.length >= 10 ? 11.5 : valStr.length >= 8 ? 12.5 : 14.5;
    return (
      <div
        className="card mb-0 h-100 crm-rgl-handle"
        style={{ cursor: "grab" }}
        onDoubleClick={meta.onClick}
        title="Drag anywhere to move/resize · Double-click to open"
      >
        <div
          className="card-body px-2 py-1"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 4,
            height: "100%",
            overflow: "hidden",
          }}
        >
          <div className="min-width-0" style={{ minWidth: 0, flex: 1, overflow: "hidden" }}>
            <span
              className="text-muted d-block"
              style={{ fontSize: 10.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
              title={meta.label}
            >
              {meta.label}
            </span>
            <h4
              className="mb-0"
              style={{
                fontSize: valSize,
                fontWeight: 700,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                marginTop: 2,
                lineHeight: 1.15,
              }}
              title={valStr}
            >
              {meta.value}
            </h4>
          </div>
          <span className={`avatar rounded bg-soft-${meta.color} flex-shrink-0`} style={{ width: 25, height: 25 }}>
            <span className={`avatar-title text-${meta.color}`}>
              <i className={`ti ti-${meta.icon} fs-14`} />
            </span>
          </span>
        </div>
      </div>
    );
  };

  const openKbDropdown = (e, item) => {
    e.stopPropagation();
    const isCtx = e.type === "contextmenu";
    if (!isCtx && kbMenu?.item?.i === item.i) {
      setKbMenu(null);
      return;
    }
    const menuW = 210;
    const menuH = 310;
    let left;
    let top;
    if (isCtx && typeof e.clientX === "number" && typeof e.clientY === "number" && (e.clientX > 0 || e.clientY > 0)) {
      left = Math.max(8, Math.min(window.innerWidth - menuW - 8, e.clientX));
      top = e.clientY + menuH + 8 > window.innerHeight ? Math.max(8, e.clientY - menuH) : Math.max(8, e.clientY);
    } else {
      const r = e.currentTarget.getBoundingClientRect();
      left = Math.max(8, Math.min(window.innerWidth - menuW - 8, r.right - menuW));
      top = r.bottom + 6 + menuH > window.innerHeight ? Math.max(8, r.top - menuH - 6) : r.bottom + 6;
    }
    setKbMenu({ item, top, left });
  };

  const renderKbMenu = (item) => (
    <div className="position-relative crm-no-drag" style={{ zIndex: 15 }}>
      <button
        type="button"
        className="btn btn-sm py-0 px-1"
        style={{
          background: "#fff",
          border: "1px solid #e2e8f0",
          color: "#475569",
          fontSize: 12,
          lineHeight: 1.2,
        }}
        title="Move, resize, or compare"
        aria-label={`Layout options for ${item.i}`}
        onClick={(e) => openKbDropdown(e, item)}
      >
        ⋮
      </button>
    </div>
  );

  const renderRichCard = (item, tier) => {
    const id = item.i;
    const tools = renderKbMenu(item);

    if (id.startsWith("chart:")) {
      const chartId = id.slice(6);
      return (
        <div
          className="position-relative h-100"
          style={{ minWidth: 0, overflow: "hidden" }}
          onDoubleClick={() => setFocusState({ cardId: id, node: nodeOverrides[id] || nodeFromLegacyId(id) })}
        >
          <DashboardCharts
            leads={leads}
            acts={crm.acts}
            calls={crm.calls || []}
            inv={crm.inv || []}
            payments={crm.payments || []}
            ad={ad}
            go={go}
            onlyId={chartId}
            compareIds={chartId === "activity" ? item.compareIds || [] : []}
            onUnmerge={(childId) => unmergeSeriesFrom(id, childId)}
            onDragLineStart={(_e, lineId) => {
              const existing = items.find((x) => x.i === lineId);
              if (existing) {
                setFocusState({ cardId: lineId, node: nodeOverrides[lineId] || nodeFromLegacyId(lineId) });
                return;
              }
              const maxY = items.reduce((m, it) => Math.max(m, (it.y || 0) + (it.h || 2)), 0);
              const next = [...items, { i: lineId, x: 0, y: maxY, w: Math.min(cols, 6), h: 6, minW: 3, minH: 5 }];
              commitLayout(normalizeRowFill(verticalCompactor.compact(next, cols), cols));
            }}
          />
          <div className="position-absolute d-flex align-items-center gap-1" style={{ top: 8, right: chartId === "meta" ? 78 : chartId === "mix" ? 80 : chartId === "activity" ? 132 : 10, zIndex: 10 }}>
            <button
              type="button"
              className="btn btn-sm py-0 px-1 crm-no-drag"
              style={{ background: "#fff", border: "1px solid #e2e8f0", color: "#475569", fontSize: 11 }}
              title="Focus mode"
              onClick={(e) => {
                e.stopPropagation();
                setFocusState({ cardId: id, node: nodeOverrides[id] || nodeFromLegacyId(id) });
              }}
            >
              ⛶
            </button>
            {renderMergePill(id, chartId)}
            {tools}
          </div>
        </div>
      );
    }

    if (id === "widget:pinned") {
      const pinned = pinIds.map((pid) => leads.find((l) => l.id === pid)).filter(Boolean);
      return (
        <div className="card mb-0 h-100 border-primary shadow-sm">
          <div className="card-header py-2 d-flex justify-content-between align-items-center gap-2 crm-rgl-handle" style={{ background: "#f8fafc" }}>
            <h6 className="mb-0 fw-bold">
              <i className="ti ti-pin text-primary me-1" />
              Pinned Leads ({pinned.length})
            </h6>
            {tools}
          </div>
          <div className="card-body py-2 overflow-auto">
            <div className="d-flex flex-wrap gap-2">
              {pinned.map((l) => (
                <div
                  key={l.id}
                  className="d-inline-flex align-items-center gap-2 px-2 py-1 rounded border bg-white crm-click crm-no-drag"
                  style={{ cursor: "grab", userSelect: "none", WebkitUserSelect: "none" }}
                  draggable
                  onMouseDown={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onDragStart={(e) => {
                    e.stopPropagation();
                    startCrmDrag(e, { type: "lead", leadId: l.id, name: l.name, phone: l.phone, email: l.email, stage: l.stage, source: l.source });
                  }}
                  onDragEnd={clearCrmDrag}
                  onClick={() => openLead(l.id)}
                >
                  <Avatar n={l.name} />
                  <span className="fw-medium small">{l.name}</span>
                  <span className={`badge badge-soft-${STG[l.stage]?.[0] || "secondary"}`}>{l.stage}</span>
                  <button
                    type="button"
                    className="btn btn-sm border-0 p-0 text-muted"
                    title="Unpin"
                    onClick={(e) => {
                      e.stopPropagation();
                      togglePinLeadId(l.id, false);
                    }}
                  >
                    <i className="ti ti-x" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    }

    if (id === "widget:team") {
      const isNarrow = tier === "medium";
      const heads = isNarrow
        ? ["Owner", "Leads", "Won", "Revenue"]
        : ["Owner", "Leads", "Open", "Won", "Revenue", "Overdue"];
      return (
        <div data-tour="team-widget" className="card mb-0 h-100 d-flex flex-column">
          <div className="card-header d-flex justify-content-between align-items-center gap-2 crm-rgl-handle">
            <h5 className="mb-0 text-truncate">Team performance</h5>
            {tools}
          </div>
          <div className="card-body p-0 flex-grow-1 overflow-auto crm-no-drag">
            <DataTable head={heads}>
              {P.map((r) => (
                <Tr key={r.owner} onClick={() => go("leads", { owner: r.owner })}>
                  <Td>
                    <span className="d-flex align-items-center">
                      <Avatar n={r.owner} />
                      <span className="text-truncate">{r.owner}</span>
                    </span>
                  </Td>
                  <Td>{r.leads}</Td>
                  {!isNarrow && <Td>{r.open}</Td>}
                  <Td>{r.won}</Td>
                  <Td>{inr(r.revenue)}</Td>
                  {!isNarrow && (
                    <Td className={r.overdue ? "text-danger fw-medium" : ""}>{r.overdue}</Td>
                  )}
                </Tr>
              ))}
            </DataTable>
          </div>
        </div>
      );
    }

    if (id === "widget:callbacks") {
      return (
        <div data-tour="team-widget" className="card mb-0 h-100 d-flex flex-column">
          <div className="card-header d-flex justify-content-between align-items-center gap-2 crm-rgl-handle">
            <h5 className="mb-0 text-truncate">WhatsApp Callback Requests</h5>
            <div className="d-flex align-items-center gap-2">
              <span className="badge badge-soft-warning">{cbLeads.length}</span>
              {tools}
            </div>
          </div>
          <div className="card-body flex-grow-1 overflow-auto crm-no-drag">
            {cbLeads.length ? (
              cbLeads.map((l) => (
                <div
                  key={l.id}
                  className="d-flex align-items-center justify-content-between gap-2 mb-3 crm-click crm-no-drag"
                  style={{ cursor: "grab", userSelect: "none", WebkitUserSelect: "none" }}
                  draggable
                  onMouseDown={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onDragStart={(e) => {
                    e.stopPropagation();
                    startCrmDrag(e, { type: "lead", leadId: l.id, name: l.name, phone: l.phone, email: l.email, stage: l.stage, source: l.source });
                  }}
                  onDragEnd={clearCrmDrag}
                  onClick={() => openLead(l.id)}
                >
                  <span className="d-flex align-items-center min-width-0" style={{ minWidth: 0 }}>
                    <Avatar n={l.name} />
                    <span className="min-width-0" style={{ minWidth: 0 }}>
                      <div className="text-truncate fw-medium">{l.name}</div>
                      <small className="text-muted d-block text-truncate">{l.phone} · {l.owner}</small>
                    </span>
                  </span>
                  <span className="badge badge-soft-primary text-nowrap flex-shrink-0">Follow-up: {fmtFollow(l.follow) || "Today"}</span>
                </div>
              ))
            ) : (
              <Empty t="No pending WhatsApp callback requests." />
            )}
          </div>
        </div>
      );
    }

    if (id === "widget:due") {
      return (
        <div data-tour="team-widget" className="card mb-0 h-100 d-flex flex-column">
          <div className="card-header d-flex justify-content-between align-items-center gap-2 crm-rgl-handle">
            <h5 className="mb-0 text-truncate">Due follow-ups</h5>
            <div className="d-flex align-items-center gap-2">
              <span className="badge badge-soft-danger">{due.length}</span>
              {tools}
            </div>
          </div>
          <div className="card-body flex-grow-1 overflow-auto crm-no-drag">
            {due.length ? (
              due.map((l) => (
                <div
                  key={l.id}
                  className="d-flex align-items-center justify-content-between gap-2 mb-3 crm-click crm-no-drag"
                  style={{ cursor: "grab", userSelect: "none", WebkitUserSelect: "none" }}
                  draggable
                  onMouseDown={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onDragStart={(e) => {
                    e.stopPropagation();
                    startCrmDrag(e, { type: "lead", leadId: l.id, name: l.name, phone: l.phone, email: l.email, stage: l.stage, source: l.source });
                  }}
                  onDragEnd={clearCrmDrag}
                  onClick={() => openLead(l.id)}
                >
                  <span className="d-flex align-items-center min-width-0" style={{ minWidth: 0 }}>
                    <Avatar n={l.name} />
                    <span className="min-width-0" style={{ minWidth: 0 }}>
                      <div className="text-truncate fw-medium">{l.name}</div>
                      <small className="text-muted d-block text-truncate">{l.owner}</small>
                    </span>
                  </span>
                  <span className={"badge text-nowrap flex-shrink-0 badge-soft-" + (followDay(l.follow) < t ? "danger" : "warning")}>
                    {followDay(l.follow) < t ? "Overdue" : "Today"} · {fmtFollow(l.follow)}
                  </span>
                </div>
              ))
            ) : (
              <Empty t="All follow-ups are up to date." />
            )}
          </div>
        </div>
      );
    }

    if (id === "widget:aichats") {
      return (
        <div data-tour="team-widget" className="card mb-0 h-100 d-flex flex-column">
          <div className="card-header d-flex justify-content-between align-items-center gap-2 crm-rgl-handle">
            <h5 className="mb-0 text-truncate">
              <i className="ti ti-sparkles text-primary me-1" />
              Recent WhatsApp AI Chats
            </h5>
            <div className="d-flex align-items-center gap-2">
              <span className="badge badge-soft-info">{aiChats.length}</span>
              {tools}
            </div>
          </div>
          <div className="card-body flex-grow-1 overflow-auto crm-no-drag">
            {aiChats.length ? (
              aiChats.map((c) => (
                <div
                  key={c.phone + "_" + (c.at || "")}
                  className="d-flex align-items-start justify-content-between gap-2 pb-2 mb-2 border-bottom crm-click crm-no-drag"
                  style={{ cursor: "grab", userSelect: "none", WebkitUserSelect: "none" }}
                  draggable
                  onMouseDown={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onDragStart={(e) => {
                    e.stopPropagation();
                    startCrmDrag(e, { type: "lead", leadId: c.leadId || null, name: c.name || c.phone, phone: c.phone, source: "WhatsApp" });
                  }}
                  onDragEnd={clearCrmDrag}
                  onClick={() => (c.leadId ? openLead(c.leadId) : go("waweb"))}
                >
                  <span className="d-flex align-items-start min-width-0" style={{ minWidth: 0 }}>
                    <Avatar n={c.name || c.phone} />
                    <span className="min-width-0" style={{ minWidth: 0 }}>
                      <span className="fw-medium">{c.name || c.phone}</span>{" "}
                      <small className="text-muted">({c.phone})</small>
                      <br />
                      <small className="text-muted d-block text-truncate" style={{ maxWidth: 460 }}>AI: {c.lastMsg}</small>
                    </span>
                  </span>
                  <small className="text-muted text-nowrap flex-shrink-0">{fmtIst(c.at)}</small>
                </div>
              ))
            ) : (
              <Empty t="No recent WhatsApp AI conversations yet." />
            )}
          </div>
        </div>
      );
    }

    if (id === "widget:funnel") {
      return (
        <div data-tour="team-widget" className="card mb-0 h-100 d-flex flex-column">
          <div className="card-header d-flex justify-content-between align-items-center gap-2 crm-rgl-handle">
            <h5 className="mb-0 text-truncate">Stage funnel</h5>
            {tools}
          </div>
          <div className="card-body flex-grow-1 overflow-auto crm-no-drag">
            {STAGES.map((s) => {
              const n = leads.filter((l) => l.stage === s).length;
              return (
                <div key={s} className="mb-3 crm-click" onClick={() => go("leads", { stage: s })}>
                  <div className="d-flex justify-content-between mb-1">
                    <span>
                      <i className="ti ti-circle-filled fs-10 me-1" style={{ color: STG[s][1] }} />
                      {s}
                    </span>
                    <b>{n}</b>
                  </div>
                  <div className="crm-bar">
                    <i style={{ width: (leads.length ? (n / leads.length) * 100 : 0) + "%", background: STG[s][1] }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    return (
      <div className="h-100" style={{ minWidth: 0, overflow: "hidden" }}>
        <DashboardGraphCard
          id={id}
          ctx={ctx}
          headerTools={
            <span className="d-inline-flex align-items-center gap-1 crm-no-drag">
              {renderMergePill(id, getStatMeta(id, ctx)?.label || id)}
              {tools}
            </span>
          }
          compareIds={item.compareIds || []}
          onUnmerge={(childId) => unmergeSeriesFrom(id, childId)}
          isFullWidth={tier === "full"}
          tier={tier}
          customNode={nodeOverrides[id] || null}
          onUpdateNode={(nextNode) => saveNodeOverride(id, nextNode)}
          onFocusNode={(n) => setFocusState({ cardId: id, node: n })}
          openLead={openLead}
        />
      </div>
    );
  };

  return (
    <>
      <PageHead title="Dashboard">
        <span data-tour="dash-actions" className="d-inline-flex align-items-center gap-2 flex-wrap">
          <button type="button" className="btn btn-sm btn-outline-light shadow" onClick={() => setQa("lead")} title="Add Lead" aria-label="Add Lead">
            <i className="ti ti-user-plus" />
          </button>
          <button type="button" className="btn btn-sm btn-outline-light shadow" onClick={() => setQa("follow")} title="Set Next Follow-up" aria-label="Set Next Follow-up">
            <i className="ti ti-calendar-time" />
          </button>
          <button type="button" className="btn btn-sm btn-outline-light shadow" onClick={() => setQa("est")} title="Create Estimate" aria-label="Create Estimate">
            <i className="ti ti-file-report" />
          </button>
          {USE_API && (
            <button type="button" className="btn btn-sm btn-outline-light shadow" onClick={() => setQa("ai")} title="Sarvam AI Calling Assistant" aria-label="Sarvam AI Calling Assistant">
              <i className="ti ti-sparkles text-primary" />
            </button>
          )}
          {canUndo && (
            <button type="button" className="btn btn-sm btn-outline-light shadow" onClick={handleUndo} title="Undo Layout (Ctrl+Z)" aria-label="Undo Layout">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 14L4 9l5-5" />
                <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11" />
              </svg>
            </button>
          )}
          {canRedo && (
            <button type="button" className="btn btn-sm btn-outline-light shadow" onClick={handleRedo} title="Redo Layout (Ctrl+Y)" aria-label="Redo Layout">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M15 14l5-5-5-5" />
                <path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5A5.5 5.5 0 0 0 9.5 20H13" />
              </svg>
            </button>
          )}
          {customLayout && (
            <button type="button" className="btn btn-sm btn-outline-light shadow" onClick={() => resetAllDashLayouts()} title="Reset Dashboard Layout" aria-label="Reset Dashboard Layout">
              <i className="ti ti-layout-grid-remove me-1" />
              Reset Layout
            </button>
          )}
          <button type="button" className="btn btn-sm btn-primary shadow" onClick={() => startDashboardTour()} title="Dashboard Guide Tour" aria-label="Dashboard Guide Tour">
            <i className="ti ti-help me-1" />
            Tour
          </button>
        </span>
      </PageHead>

      <div ref={containerRef} data-tour="dash-grid" className={mergeTarget ? "crm-rgl-merging" : ""} style={{ width: "100%", minWidth: 0 }}>
        {mounted && width > 0 && (
          <GridLayout
            width={width}
            layout={responsiveItems}
            gridConfig={{ cols, rowHeight: cols <= 4 ? 62 : 58, margin: cols <= 4 ? [8, 8] : [10, 10], containerPadding: [0, 0] }}
            dragConfig={{ enabled: true, handle: ".crm-rgl-handle", cancel: "button,a,input,select,.crm-no-drag" }}
            resizeConfig={{ enabled: true, handles: ["se", "e", "s"] }}
            dropConfig={{ enabled: true, defaultItem: { w: cols <= 4 ? 4 : cols <= 12 ? 6 : 8, h: 5 } }}
            compactor={mergeTarget ? noCompactor : verticalCompactor}
            onDragStart={(_l, oldItem) => {
              draggingIdRef.current = oldItem?.i || null;
              clearTimeout(mergeTimerRef.current);
              mergeCandRef.current = null;
              mergeTargetRef.current = null;
              setMergeTarget(null);
            }}
            onDrag={(_l, oldItem, _n, _p, e) => {
              const pt = e?.touches?.[0] || e?.changedTouches?.[0] || e;
              const cx = pt?.clientX;
              const cy = pt?.clientY;
              if (typeof cy === "number") {
                if (cy < 85) window.scrollBy(0, -14);
                else if (cy > window.innerHeight - 85) window.scrollBy(0, 14);
              }
              if (typeof cx !== "number" || typeof cy !== "number") return;
              const dragId = oldItem?.i || draggingIdRef.current;
              const els = document.querySelectorAll("[data-rgl-id]");
              let found = null;
              for (const el of els) {
                const rid = el.getAttribute("data-rgl-id");
                if (!rid || rid === dragId) continue;
                const r = el.getBoundingClientRect();
                if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) {
                  const rx = (cx - r.left) / Math.max(1, r.width);
                  const ry = (cy - r.top) / Math.max(1, r.height);
                  if (rx >= 0.2 && rx <= 0.8 && ry >= 0.2 && ry <= 0.8) {
                    found = rid;
                  }
                  break;
                }
              }
              if (found !== mergeCandRef.current) {
                clearTimeout(mergeTimerRef.current);
                mergeCandRef.current = found;
                if (found) {
                  mergeTimerRef.current = setTimeout(() => {
                    mergeTargetRef.current = found;
                    setMergeTarget(found);
                  }, 250);
                } else {
                  mergeTargetRef.current = null;
                  setMergeTarget(null);
                }
              }
            }}
            onDragStop={(nextLayout, oldItem) => {
              clearTimeout(mergeTimerRef.current);
              const target = mergeTargetRef.current;
              const srcId = oldItem?.i || draggingIdRef.current;
              draggingIdRef.current = null;
              mergeCandRef.current = null;
              mergeTargetRef.current = null;
              setMergeTarget(null);
              if (target && srcId && target !== srcId) {
                mergeSeriesInto(target, srcId, true);
              } else {
                applyGridChange(nextLayout);
              }
            }}
            onResizeStop={(nextLayout) => applyGridChange(nextLayout)}
            onDrop={(_nextLayout, droppedItem, e) => {
              const drillRaw = e?.dataTransfer?.getData("application/x-crm-drill");
              if (drillRaw) {
                try {
                  const childNode = JSON.parse(drillRaw);
                  const drillId = `drill:${Date.now()}`;
                  saveNodeOverride(drillId, childNode);
                  const added = [
                    ...items,
                    {
                      i: drillId,
                      x: droppedItem?.x ?? 0,
                      y: droppedItem?.y ?? 0,
                      w: Math.min(cols, droppedItem?.w || 6),
                      h: droppedItem?.h || 6,
                      minW: 2,
                      minH: 2,
                    },
                  ];
                  const compacted = verticalCompactor.compact(added, cols);
                  commitLayout(normalizeRowFill(compacted, cols));
                } catch {}
                return;
              }
              const cur = readCrmDrag(e);
              let dashPayload = null;
              try {
                const rawDash = e?.dataTransfer?.getData("application/x-crm-dash");
                if (rawDash) dashPayload = JSON.parse(rawDash);
              } catch {}
              if (dashPayload?.zone === "line" && dashPayload.id) {
                const lid = dashPayload.id;
                if (!items.some((x) => x.i === lid)) {
                  const added = [
                    ...items,
                    {
                      i: lid,
                      x: droppedItem?.x ?? 0,
                      y: droppedItem?.y ?? 0,
                      w: cols >= 24 ? 8 : cols >= 12 ? 6 : 4,
                      h: 5,
                      minW: 4,
                      minH: 4,
                    },
                  ];
                  commitLayout(normalizeRowFill(verticalCompactor.compact(added, cols), cols));
                }
                return;
              }
              const navKey =
                (cur?.type === "nav_widget" && cur.navKey) ||
                (dashPayload?.source === "sidebar" && dashPayload.navKey) ||
                "";
              if (navKey) {
                const navId = `nav:${navKey}`;
                const existing = items.filter((x) => x.i !== navId);
                const added = [
                  ...existing,
                  {
                    i: navId,
                    x: droppedItem?.x ?? 0,
                    y: droppedItem?.y ?? 0,
                    w: Math.min(cols, droppedItem?.w || 4),
                    h: droppedItem?.h || 6,
                    minW: 2,
                    minH: 2,
                  },
                ];
                const compacted = verticalCompactor.compact(added, cols);
                commitLayout(normalizeRowFill(compacted, cols));
                clearCrmDrag();
              }
            }}
          >
            {responsiveItems.map((item) => (
              <div
                key={item.i}
                data-grid={item}
                data-rgl-id={item.i}
                className={
                  mergeHoverId === item.i || mergeTarget === item.i
                    ? "crm-dash-card is-drop-merge"
                    : ""
                }
                onContextMenu={(e) => {
                  e.preventDefault();
                  openKbDropdown(e, item);
                }}
                onDragOver={(e) => {
                  const hasMerge = e.dataTransfer?.types?.includes("application/x-crm-merge");
                  const cur = !hasMerge ? readCrmDrag(e) : null;
                  if (hasMerge || cur?.type === "nav_widget") {
                    e.preventDefault();
                    e.stopPropagation();
                    if (mergeHoverId !== item.i) setMergeHoverId(item.i);
                  }
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget) && mergeHoverId === item.i) {
                    setMergeHoverId(null);
                  }
                }}
                onDrop={(e) => {
                  const mergeId = e.dataTransfer?.getData("application/x-crm-merge");
                  const cur = !mergeId ? readCrmDrag(e) : null;
                  const srcId = mergeId || (cur?.type === "nav_widget" ? `nav:${cur.navKey}` : null);
                  if (srcId && srcId !== item.i) {
                    e.preventDefault();
                    e.stopPropagation();
                    mergeSeriesInto(item.i, srcId);
                    clearCrmDrag();
                  }
                  setMergeHoverId(null);
                }}
              >
                <AdaptiveCardFrame gridW={item.w} gridH={item.h}>
                  {({ tier }) => (
                    <div
                      className="h-100"
                      data-tour={
                        item.i === "stat:Total leads"
                          ? "stat-card"
                          : item.i === "stat:Today's follow-ups" || item.i === "widget:due" || item.i === "nav:follow"
                            ? "followups-widget"
                            : item.i.startsWith("chart:")
                              ? "graph-card"
                              : undefined
                      }
                    >
                      {tier === "micro"
                        ? renderSmallStatCard(item)
                        : tier === "small"
                          ? renderSparkStatCard(item)
                          : renderRichCard(item, tier)}
                    </div>
                  )}
                </AdaptiveCardFrame>
                {mergeTarget === item.i && (
                  <div className="crm-merge-badge">Drop to merge</div>
                )}
              </div>
            ))}
          </GridLayout>
        )}
      </div>

      {kbMenu &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            style={{ position: "fixed", inset: 0, zIndex: 10040 }}
            onClick={() => setKbMenu(null)}
          >
            <div
              className="card border shadow-lg p-1 mb-0"
              style={{
                position: "fixed",
                top: kbMenu.top,
                left: kbMenu.left,
                width: 210,
                borderRadius: 10,
                zIndex: 10041,
                background: "#fff",
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {[
                ["Full Row (24 cols)", () => updateItemPreset(kbMenu.item.i, { w: 24, h: Math.max(5, kbMenu.item.h) })],
                ["Half Row (12 cols)", () => updateItemPreset(kbMenu.item.i, { w: 12, h: Math.max(5, kbMenu.item.h) })],
                ["1/3 Row (8 cols)", () => updateItemPreset(kbMenu.item.i, { w: 8, h: Math.max(5, kbMenu.item.h) })],
                ["1/4 Row (6 cols)", () => updateItemPreset(kbMenu.item.i, { w: 6, h: Math.max(5, kbMenu.item.h) })],
                ["Compact Stat (Top)", () => updateItemPreset(kbMenu.item.i, { w: 3, h: 1, y: 0 })],
                ["Move Up", () => updateItemPreset(kbMenu.item.i, { y: Math.max(0, kbMenu.item.y - Math.max(4, kbMenu.item.h + 1)) })],
                ["Move Down", () => updateItemPreset(kbMenu.item.i, { y: kbMenu.item.y + 6 })],
              ].map(([lbl, fn]) => (
                <button
                  key={lbl}
                  type="button"
                  className="btn btn-sm text-start px-2 py-1 rounded"
                  style={{ fontSize: 12.5, color: "#1e293b" }}
                  onClick={fn}
                >
                  {lbl}
                </button>
              ))}
              <div className="border-top my-1 pt-1 px-2">
                <div className="text-muted fw-semibold mb-1" style={{ fontSize: 10.5 }}>+ Compare with</div>
                <div style={{ maxHeight: 110, overflowY: "auto" }}>
                  {["stat:Won revenue", "stat:Open pipeline", "stat:Total leads", "chart:pipeline", "nav:calls", "nav:integrations"]
                    .filter((cid) => cid !== kbMenu.item.i)
                    .map((cid) => (
                      <button
                        key={cid}
                        type="button"
                        className="btn btn-sm text-start w-100 px-1 py-1 rounded"
                        style={{ fontSize: 12, color: "#334155" }}
                        onClick={() => {
                          mergeSeriesInto(kbMenu.item.i, cid);
                          setKbMenu(null);
                        }}
                      >
                        {getStatMeta(cid, ctx)?.label || cid}
                      </button>
                    ))}
                </div>
              </div>
              {kbMenu.item.i.startsWith("nav:") && (
                <button type="button" className="btn btn-sm text-start text-danger px-2 py-1 mt-1 border-top" onClick={() => removeCard(kbMenu.item.i)}>
                  Remove Widget
                </button>
              )}
            </div>
          </div>,
          document.body,
        )}
      {focusState && (
        <FocusModal
          node={focusState.node}
          data={{
            leads,
            acts: crm.acts,
            calls: crm.calls || [],
            inv: crm.inv || [],
            payments: crm.payments || [],
            waStats,
            ad,
          }}
          onChangeNode={(nextNode) => {
            setFocusState({ cardId: focusState.cardId, node: nextNode });
            saveNodeOverride(focusState.cardId, nextNode);
          }}
          onClose={() => setFocusState(null)}
          openLead={openLead}
        />
      )}
      {qa === "lead" && <LeadForm crm={crm} onClose={() => setQa(null)} />}
      {qa === "follow" && <FollowModal leads={leads} crm={crm} onClose={() => setQa(null)} />}
      {qa === "est" && <EstimateModal leads={leads} crm={crm} onClose={() => setQa(null)} />}
      {qa === "ai" && <SarvamCallModal leads={leads} crm={crm} onClose={() => setQa(null)} />}
    </>
  );
}
