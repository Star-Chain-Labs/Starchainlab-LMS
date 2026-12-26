"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { LINES, OWNERS, STAGES } from "../lib/store";
import { STG, fmtPhone } from "./ui";

const NOAD = "No ad (organic)";
const BOX_W = 152;
const BOX_H = 46;
const H_GAP = 16;
const V_GAP = 42;

function buildNumberHierarchy(crm, maxDepth, expandedIds, showAllChildren) {
  const leads = crm?.leads || [];
  const ads = new Map((crm?.ads || []).map((a) => [a.adId, a]));

  const root = {
    id: "nt:root",
    kind: "root",
    name: "All Numbers",
    sub: `${LINES.length} lines`,
    count: leads.length,
    color: "#0f172a",
    bg: "#f8fafc",
    border: "#cbd5e1",
    filters: [],
    children: [],
  };

  if (maxDepth < 1) return root;

  root.children = LINES.map((num, idx) => {
    const lineLeads = leads.filter((l) => l.line === idx);
    const numId = `nt:line:${idx}`;
    const lineFilters = [{ field: "line", value: idx, label: fmtPhone(num) }];
    const numNode = {
      id: numId,
      kind: "line",
      name: fmtPhone(num),
      sub: OWNERS[idx] || `Line ${idx + 1}`,
      count: lineLeads.length,
      color: lineLeads.length ? "#0369a1" : "#64748b",
      bg: "#ffffff",
      border: lineLeads.length ? "#7dd3fc" : "#e2e8f0",
      filters: lineFilters,
      children: [],
    };

    if (maxDepth >= 2 && expandedIds.has(numId) && lineLeads.length > 0) {
      const byCamp = new Map();
      for (const l of lineLeads) {
        const a = l.adId ? ads.get(l.adId) : null;
        const cname = !l.adId ? NOAD : a?.campaign || a?.ad || `Ad ${l.adId}`;
        if (!byCamp.has(cname)) byCamp.set(cname, []);
        byCamp.get(cname).push(l);
      }
      const campEntries = [...byCamp.entries()].sort((a, b) => b[1].length - a[1].length);
      const limit = showAllChildren.has(numId) ? campEntries.length : 4;

      numNode.children = campEntries.slice(0, limit).map(([cname, cLeads]) => {
        const campId = `${numId}:camp:${cname}`;
        const campFilters = [
          ...lineFilters,
          { field: "source", value: cname === NOAD ? "Manual" : "Meta Ad", label: cname },
        ];
        const campNode = {
          id: campId,
          kind: "campaign",
          name: cname,
          sub: cname === NOAD ? "Organic / Manual" : "Meta Ad",
          count: cLeads.length,
          color: cname === NOAD ? "#475569" : "#4f46e5",
          bg: "#ffffff",
          border: cname === NOAD ? "#cbd5e1" : "#a5b4fc",
          filters: campFilters,
          children: [],
        };

        if (maxDepth >= 3 && expandedIds.has(campId)) {
          const stageEntries = STAGES.map((st) => [st, cLeads.filter((l) => l.stage === st)]).filter(
            ([, arr]) => arr.length > 0,
          );
          const sLimit = showAllChildren.has(campId) ? stageEntries.length : 4;
          campNode.children = stageEntries.slice(0, sLimit).map(([st, sLeads]) => {
            const stColor = STG[st]?.[1] || "#64748b";
            const stId = `${campId}:stage:${st}`;
            const stFilters = [...campFilters, { field: "stage", value: st, label: st }];
            const stNode = {
              id: stId,
              kind: "stage",
              name: st,
              sub: "Stage",
              count: sLeads.length,
              color: stColor,
              bg: "#ffffff",
              border: stColor,
              filters: stFilters,
              children: [],
            };

            if (maxDepth >= 4 && expandedIds.has(stId)) {
              const lLimit = showAllChildren.has(stId) ? sLeads.length : 4;
              stNode.children = sLeads.slice(0, lLimit).map((l) => ({
                id: `${stId}:lead:${l.id}`,
                kind: "lead",
                leadId: l.id,
                name: l.name || fmtPhone(l.phone) || "Lead",
                sub: fmtPhone(l.phone),
                count: 1,
                color: "#0f172a",
                bg: "#f0fdf4",
                border: "#86efac",
                filters: stFilters,
                children: [],
              }));
              if (sLeads.length > lLimit) {
                stNode.children.push({
                  id: `${stId}:more`,
                  kind: "more",
                  parentId: stId,
                  name: `+${sLeads.length - lLimit} more`,
                  sub: "Click to expand",
                  count: sLeads.length - lLimit,
                  color: "#475569",
                  bg: "#f1f5f9",
                  border: "#cbd5e1",
                  filters: [],
                  children: [],
                });
              }
            }
            return stNode;
          });
          if (stageEntries.length > sLimit) {
            campNode.children.push({
              id: `${campId}:more`,
              kind: "more",
              parentId: campId,
              name: `+${stageEntries.length - sLimit} more`,
              sub: "Click to expand",
              count: stageEntries.length - sLimit,
              color: "#475569",
              bg: "#f1f5f9",
              border: "#cbd5e1",
              filters: [],
              children: [],
            });
          }
        }
        return campNode;
      });

      if (campEntries.length > limit) {
        numNode.children.push({
          id: `${numId}:more`,
          kind: "more",
          parentId: numId,
          name: `+${campEntries.length - limit} more`,
          sub: "Click to expand",
          count: campEntries.length - limit,
          color: "#475569",
          bg: "#f1f5f9",
          border: "#cbd5e1",
          filters: [],
          children: [],
        });
      }
    }
    return numNode;
  });

  return root;
}

function layoutTree(root) {
  function measure(node) {
    if (!node.children || !node.children.length) {
      node._w = BOX_W;
      return BOX_W;
    }
    let sum = 0;
    node.children.forEach((c, idx) => {
      sum += measure(c);
      if (idx > 0) sum += H_GAP;
    });
    node._w = Math.max(BOX_W, sum);
    return node._w;
  }

  const nodes = [];
  const edges = [];
  let maxX = BOX_W;
  let maxY = BOX_H;

  function assign(node, leftX, depth) {
    const x = leftX + node._w / 2 - BOX_W / 2;
    const y = depth * (BOX_H + V_GAP);
    node._x = x;
    node._y = y;
    maxX = Math.max(maxX, x + BOX_W);
    maxY = Math.max(maxY, y + BOX_H);
    nodes.push(node);

    if (node.children && node.children.length) {
      const childrenTotalW =
        node.children.reduce((s, c) => s + c._w, 0) + H_GAP * (node.children.length - 1);
      let cx = leftX + Math.max(0, (node._w - childrenTotalW) / 2);
      for (const c of node.children) {
        assign(c, cx, depth + 1);
        edges.push({
          id: `${node.id}->${c.id}`,
          x1: x + BOX_W / 2,
          y1: y + BOX_H,
          x2: c._x + BOX_W / 2,
          y2: c._y - 3,
        });
        cx += c._w + H_GAP;
      }
    }
  }

  measure(root);
  assign(root, 0, 0);
  return { nodes, edges, width: maxX, height: maxY };
}

export default function NumberTreeBox({ crm, tier = "medium", openLead, height = 220 }) {
  const maxDepth = tier === "small" ? 1 : tier === "full" ? 4 : 3;
  const [expanded, setExpanded] = useState(() => {
    const init = new Set(["nt:root"]);
    LINES.forEach((_, i) => init.add(`nt:line:${i}`));
    return init;
  });
  const [showAll, setShowAll] = useState(() => new Set());
  const [tf, setTf] = useState({ scale: 1, tx: 12, ty: 12 });
  const wrapRef = useRef(null);
  const panRef = useRef(null);

  const tree = useMemo(
    () => buildNumberHierarchy(crm, maxDepth, expanded, showAll),
    [crm, maxDepth, expanded, showAll],
  );
  const laid = useMemo(() => layoutTree(tree), [tree]);

  const fitToView = () => {
    const el = wrapRef.current;
    if (!el) return;
    const cw = Math.max(160, el.clientWidth - 20);
    const ch = Math.max(120, el.clientHeight - 20);
    const scale = Math.min(1.05, Math.max(0.28, Math.min(cw / laid.width, ch / laid.height)));
    const tx = Math.max(8, (el.clientWidth - laid.width * scale) / 2);
    const ty = Math.max(8, (el.clientHeight - laid.height * scale) / 2);
    setTf({ scale, tx, ty });
  };

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const cw = Math.max(160, el.clientWidth - 20);
    const ch = Math.max(120, el.clientHeight - 20);
    const scale = Math.min(1.05, Math.max(0.28, Math.min(cw / laid.width, ch / laid.height)));
    const tx = Math.max(8, (el.clientWidth - laid.width * scale) / 2);
    const ty = Math.max(8, (el.clientHeight - laid.height * scale) / 2);
    setTf({ scale, tx, ty });
  }, [laid.width, laid.height, tier]);

  const toggleNode = (node) => {
    if (node.kind === "more" && node.parentId) {
      setShowAll((prev) => {
        const next = new Set(prev);
        next.add(node.parentId);
        return next;
      });
      return;
    }
    if (node.kind === "lead" && node.leadId && openLead) {
      openLead(node.leadId);
      return;
    }
    if (node.kind === "root") return;
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(node.id)) next.delete(node.id);
      else next.add(node.id);
      return next;
    });
  };

  return (
    <div
      ref={wrapRef}
      className="crm-no-drag position-relative border rounded bg-light-subtle"
      style={{ width: "100%", height, overflow: "hidden", cursor: "grab", userSelect: "none", touchAction: "none" }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onWheel={(e) => {
        e.stopPropagation();
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        setTf((prev) => ({
          ...prev,
          scale: Math.min(2.2, Math.max(0.22, prev.scale * factor)),
        }));
      }}
      onPointerDown={(e) => {
        if (e.target.closest("[data-nt-node]")) return;
        e.stopPropagation();
        panRef.current = { x: e.clientX, y: e.clientY, tx: tf.tx, ty: tf.ty };
      }}
      onPointerMove={(e) => {
        if (!panRef.current) return;
        e.stopPropagation();
        const { x, y, tx, ty } = panRef.current;
        const dx = e.clientX - x;
        const dy = e.clientY - y;
        setTf((prev) => ({ ...prev, tx: tx + dx, ty: ty + dy }));
      }}
      onPointerUp={() => {
        panRef.current = null;
      }}
      onPointerLeave={() => {
        panRef.current = null;
      }}
    >
      <div
        className="position-absolute d-flex align-items-center gap-1"
        style={{ top: 6, right: 6, zIndex: 4 }}
      >
        <button
          type="button"
          className="btn btn-xs btn-light border shadow-sm"
          style={{ fontSize: 10.5, padding: "2px 7px" }}
          onClick={(e) => {
            e.stopPropagation();
            fitToView();
          }}
        >
          Fit to view
        </button>
      </div>

      <div
        style={{
          position: "relative",
          width: laid.width,
          height: laid.height,
          transformOrigin: "0 0",
          transform: `translate(${tf.tx}px, ${tf.ty}px) scale(${tf.scale})`,
          transition: panRef.current ? "none" : "transform 180ms ease-out",
        }}
      >
        <svg
          width={laid.width}
          height={laid.height}
          style={{ position: "absolute", inset: 0, pointerEvents: "none", overflow: "visible" }}
        >
          <defs>
            <marker
              id="nt-arrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path d="M 0 1 L 9 5 L 0 9 z" fill="#94a3b8" />
            </marker>
          </defs>
          {laid.edges.map((ed) => (
            <line
              key={ed.id}
              x1={ed.x1}
              y1={ed.y1}
              x2={ed.x2}
              y2={ed.y2}
              stroke="#94a3b8"
              strokeWidth="1.5"
              markerEnd="url(#nt-arrow)"
            />
          ))}
        </svg>

        {laid.nodes.map((n) => {
          const canDrag = n.kind !== "root" && n.kind !== "more";
          return (
            <div
              key={n.id}
              data-nt-node={n.id}
              draggable={canDrag}
              onDragStart={(e) => {
                if (!canDrag) return;
                e.stopPropagation();
                e.dataTransfer.effectAllowed = "copyMove";
                e.dataTransfer.setData(
                  "application/x-crm-drill",
                  JSON.stringify({
                    source: "leads",
                    metric: "count",
                    unit: "count",
                    groupBy: "stage",
                    filters: n.filters || [],
                    timeRange: "all",
                    timeGrain: "day",
                    depth: 1,
                    label: n.name,
                  }),
                );
              }}
              onClick={(e) => {
                e.stopPropagation();
                toggleNode(n);
              }}
              style={{
                position: "absolute",
                left: n._x,
                top: n._y,
                width: BOX_W,
                height: BOX_H,
                background: n.bg,
                border: `1.5px solid ${n.border}`,
                borderRadius: 8,
                padding: "5px 8px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 6,
                cursor: n.kind === "root" ? "default" : "pointer",
                boxShadow: "0 1px 2px rgba(15,23,42,.05)",
                transition: "left 200ms ease, top 200ms ease",
              }}
              title={`${n.name} (${n.count})`}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div
                  className="text-truncate"
                  style={{ fontSize: 11, fontWeight: 700, color: n.color, lineHeight: 1.2 }}
                >
                  {n.name}
                </div>
                <div className="text-truncate" style={{ fontSize: 9.5, color: "#64748b", lineHeight: 1.2 }}>
                  {n.sub}
                </div>
              </div>
              <span
                className="badge bg-light text-dark border flex-shrink-0"
                style={{ fontSize: 10, padding: "2px 6px" }}
              >
                {n.count}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
