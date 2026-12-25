"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  DND_ACTIONS,
  isTargetValid,
  suggestNextAction,
  getDndRecipes,
  saveCustomRecipe,
} from "../lib/dnd-registry";
import { Modal } from "./ui";

export default function SendToMenu({
  item,
  acts = [],
  role = "",
  isAdmin = false,
  onSelect,
  onRunRecipe,
  onClose,
}) {
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const [recipes, setRecipes] = useState(() => getDndRecipes());
  const [newRec, setNewRec] = useState(false);
  const [rName, setRName] = useState("");
  const [rSteps, setRSteps] = useState(["leads", "follow_tomorrow"]);
  const inputRef = useRef(null);
  const suggestion = useMemo(() => suggestNextAction(item, acts), [item, acts]);

  const actions = useMemo(() => {
    if (!item) return [];
    const list = Object.entries(DND_ACTIONS)
      .filter(([k]) => isTargetValid(item, k, role))
      .map(([id, spec]) => ({ id, ...spec }));
    const needle = q.trim().toLowerCase();
    return needle
      ? list.filter(
          (a) =>
            a.label.toLowerCase().includes(needle) || a.id.includes(needle),
        )
      : list;
  }, [item, role, q]);

  useEffect(() => {
    setIdx(0);
  }, [q]);

  useEffect(() => {
    setTimeout(() => inputRef.current?.focus(), 20);
  }, []);

  if (!item) return null;

  const onKeyDown = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setIdx((i) => (actions.length ? (i + 1) % actions.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIdx((i) =>
        actions.length ? (i - 1 + actions.length) % actions.length : 0,
      );
    } else if (e.key === "Enter" && actions[idx]) {
      e.preventDefault();
      onSelect?.(actions[idx].id);
      onClose?.();
    }
  };

  return (
    <Modal
      title={`Send "${item.name || item.phone}" to… (Ctrl+K)`}
      onClose={onClose}
    >
      <div className="position-relative mb-3">
        <i
          className="ti ti-search text-muted"
          style={{
            position: "absolute",
            left: 12,
            top: "50%",
            transform: "translateY(-50%)",
            fontSize: 16,
            pointerEvents: "none",
          }}
        />
        <input
          ref={inputRef}
          type="search"
          className="form-control"
          style={{
            paddingLeft: 36,
            borderRadius: 10,
            background: "#f8fafc",
            borderColor: "#e2e8f0",
          }}
          placeholder="Search action (Leads, Quotations, Billing, Follow-up, WhatsApp…)"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
      {suggestion && DND_ACTIONS[suggestion.targetId] && (
        <div
          className="mb-3 px-3 py-2 rounded-3 d-flex align-items-center justify-content-between gap-2 flex-wrap"
          style={{
            background: "linear-gradient(135deg, #eff6ff 0%, #f8fafc 100%)",
            border: "1px solid #bfdbfe",
          }}
        >
          <div
            className="d-flex align-items-center gap-2 min-width-0"
            style={{ flex: 1, minWidth: 180 }}
          >
            <span
              className="badge rounded-pill"
              style={{
                background: "#dbeafe",
                color: "#1d4ed8",
                fontSize: 11,
                fontWeight: 600,
              }}
            >
              <i className="ti ti-sparkles me-1" />
              Smart Suggestion
            </span>
            <span className="text-dark fw-medium" style={{ fontSize: 12.5 }}>
              {suggestion.reason}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-primary flex-shrink-0"
            style={{
              whiteSpace: "nowrap",
              borderRadius: 8,
              padding: "5px 12px",
              fontSize: 12.5,
              fontWeight: 600,
            }}
            onClick={() => {
              onSelect?.(suggestion.targetId);
              onClose?.();
            }}
          >
            {DND_ACTIONS[suggestion.targetId].label}
          </button>
        </div>
      )}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))",
          gap: 8,
          maxHeight: 270,
          overflowY: "auto",
          overflowX: "hidden",
          paddingRight: 2,
        }}
      >
        {actions.length ? (
          actions.map((a, i) => {
            const active = i === idx;
            return (
              <button
                key={a.id}
                type="button"
                onMouseEnter={() => setIdx(i)}
                onClick={() => {
                  onSelect?.(a.id);
                  onClose?.();
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  width: "100%",
                  padding: "9px 11px",
                  borderRadius: 10,
                  border: active ? "1.5px solid #e41f07" : "1px solid #e2e8f0",
                  background: active ? "#fef2f2" : "#ffffff",
                  color: "#0f172a",
                  textAlign: "left",
                  cursor: "pointer",
                  transition: "all .15s ease",
                  boxShadow: active
                    ? "0 2px 8px rgba(228,31,7,0.10)"
                    : "0 1px 2px rgba(15,23,42,0.03)",
                }}
              >
                <span
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 9,
                    minWidth: 0,
                  }}
                >
                  <span
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 8,
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                      background: active ? "#e41f07" : "#f1f5f9",
                      color: active ? "#ffffff" : "#475569",
                      fontSize: 15,
                    }}
                  >
                    <i className={`ti ti-${a.icon}`} />
                  </span>
                  <span
                    style={{
                      fontSize: 13,
                      fontWeight: 600,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {a.label}
                  </span>
                </span>
                {a.requiresConfirm ? (
                  <span
                    style={{
                      fontSize: 10.5,
                      fontWeight: 600,
                      padding: "2px 6px",
                      borderRadius: 6,
                      background: active ? "#fee2e2" : "#f1f5f9",
                      color: active ? "#b91c1c" : "#64748b",
                      flexShrink: 0,
                    }}
                  >
                    Confirm
                  </span>
                ) : active ? (
                  <i
                    className="ti ti-corner-down-left text-danger flex-shrink-0"
                    style={{ fontSize: 13 }}
                  />
                ) : null}
              </button>
            );
          })
        ) : (
          <div
            className="text-muted text-center py-3 small"
            style={{ gridColumn: "1 / -1" }}
          >
            No matching actions
          </div>
        )}
      </div>
      {onRunRecipe && (
        <div className="mt-3 pt-3" style={{ borderTop: "1px solid #e2e8f0" }}>
          <div className="d-flex justify-content-between align-items-center mb-2">
            <span
              className="fw-bold text-muted text-uppercase"
              style={{ fontSize: 11, letterSpacing: "0.04em" }}
            >
              <i className="ti ti-bolt text-warning me-1" />
              Automation Recipes
            </span>
            {isAdmin && (
              <button
                type="button"
                className="btn btn-sm btn-outline-light shadow-sm"
                style={{ fontSize: 11.5, padding: "2px 10px", borderRadius: 8 }}
                onClick={() => setNewRec((v) => !v)}
              >
                {newRec ? "Cancel" : "+ New Recipe"}
              </button>
            )}
          </div>
          {newRec && (
            <div className="p-2 rounded-3 border bg-light mb-2">
              <input
                className="form-control form-control-sm mb-2"
                placeholder="Recipe name (e.g. Lead + Follow-up + Quote)"
                value={rName}
                onChange={(e) => setRName(e.target.value)}
              />
              <div
                className="d-flex flex-wrap gap-2 mb-2"
                style={{ fontSize: 12 }}
              >
                {[
                  ["follow_tomorrow", "Follow-up Tomorrow"],
                  ["quotations", "Quotation Draft"],
                  ["billing", "Estimate Draft"],
                  ["waweb", "Open WhatsApp"],
                ].map(([sv, sl]) => (
                  <label
                    key={sv}
                    className="d-inline-flex align-items-center gap-1"
                    style={{ cursor: "pointer" }}
                  >
                    <input
                      type="checkbox"
                      checked={rSteps.includes(sv)}
                      onChange={(e) =>
                        setRSteps((p) =>
                          e.target.checked
                            ? [...p, sv]
                            : p.filter((x) => x !== sv),
                        )
                      }
                    />
                    <span>{sl}</span>
                  </label>
                ))}
              </div>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  if (!rName.trim() || !rSteps.length) return;
                  saveCustomRecipe({
                    name: rName.trim(),
                    steps: ["leads", ...rSteps.filter((x) => x !== "leads")],
                  });
                  setRecipes(getDndRecipes());
                  setRName("");
                  setNewRec(false);
                }}
              >
                Save Recipe
              </button>
            </div>
          )}
          <div className="d-flex flex-wrap gap-2">
            {recipes.map((rc) => (
              <button
                key={rc.id}
                type="button"
                onClick={() => {
                  onRunRecipe(rc);
                  onClose?.();
                }}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "5px 11px",
                  borderRadius: 999,
                  border: "1px solid #cbd5e1",
                  background: "#f8fafc",
                  color: "#1e293b",
                  fontSize: 12,
                  fontWeight: 500,
                  cursor: "pointer",
                }}
              >
                <i
                  className="ti ti-bolt text-warning"
                  style={{ fontSize: 13 }}
                />
                <span>{rc.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}
