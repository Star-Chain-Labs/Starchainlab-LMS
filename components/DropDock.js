"use client";
import { useState } from "react";
import { STAGES, OWNERS, csv, day } from "../lib/store";
import { readCrmDrag, clearCrmDrag } from "../lib/drag";
import { resolveOrCreateLead } from "../lib/dnd-registry";
import { toast } from "../lib/toast";
import { Modal, Field, FollowInput } from "./ui";

export default function DropDock({
  crm,
  items = [],
  onAddItems,
  onRemoveItem,
  onClear,
  activeDrag,
}) {
  const [over, setOver] = useState(false);
  const [bulkMode, setBulkMode] = useState(""); // 'stage' | 'owner' | 'follow'
  const [stage, setStage] = useState("Contacted");
  const [owner, setOwner] = useState(OWNERS[0] || "");
  const [follow, setFollow] = useState(day(1));
  const [note, setNote] = useState("");
  const [bz, setBz] = useState(false);

  if (!activeDrag && !items.length) return null;

  const handleDrop = (e) => {
    e.preventDefault();
    setOver(false);
    const drag = readCrmDrag(e);
    clearCrmDrag();
    if (!drag) return;
    const batch =
      Array.isArray(drag.items) && drag.items.length ? drag.items : [drag];
    onAddItems?.(batch);
    toast.success(`Added ${batch.length} item(s) to Drop Dock`);
  };

  const resolveDockLeads = () => {
    const out = [];
    for (const it of items) {
      const r = resolveOrCreateLead(it, {
        leads: crm.leads,
        addLead: crm.addLead,
        nextDay: day,
      });
      if (r.lead) out.push(r.lead);
    }
    return out;
  };

  const runBulk = () => {
    const targets = resolveDockLeads();
    if (!targets.length) {
      toast.error("No valid leads in dock");
      return;
    }
    if (bulkMode === "stage") {
      const open = stage !== "Won" && stage !== "Lost";
      if (!note.trim()) {
        toast.error("Note is required");
        return;
      }
      if (open && !follow) {
        toast.error("Follow-up date is required");
        return;
      }
      if (!window.confirm(`Move ${targets.length} lead(s) to "${stage}"?`))
        return;
      setBz(true);
      for (const l of targets) {
        if (l.stage !== stage)
          crm.moveStage(l.id, stage, note.trim(), open ? follow : "");
      }
      setBz(false);
      setBulkMode("");
      onClear?.();
      toast.success(`Moved ${targets.length} lead(s) to ${stage}`);
    } else if (bulkMode === "owner") {
      if (!owner) return;
      if (!window.confirm(`Assign ${targets.length} lead(s) to "${owner}"?`))
        return;
      setBz(true);
      for (const l of targets) crm.updateLead(l.id, { owner });
      setBz(false);
      setBulkMode("");
      onClear?.();
      toast.success(`Assigned ${targets.length} lead(s) to ${owner}`);
    } else if (bulkMode === "follow") {
      if (!follow) {
        toast.error("Follow-up date is required");
        return;
      }
      if (
        !window.confirm(
          `Schedule follow-up (${follow}) for ${targets.length} lead(s)?`,
        )
      )
        return;
      setBz(true);
      for (const l of targets)
        crm.logAct(
          l.id,
          "note",
          note.trim() || "Bulk follow-up scheduled",
          "",
          follow,
        );
      setBz(false);
      setBulkMode("");
      onClear?.();
      toast.success(`Scheduled follow-up for ${targets.length} lead(s)`);
    }
  };

  const exportDock = () => {
    const targets = resolveDockLeads();
    if (!targets.length) return;
    if (!window.confirm(`Export ${targets.length} lead(s) to CSV?`)) return;
    csv("dock-leads.csv", [
      ["Name", "Phone", "Email", "Owner", "Stage", "Value"],
      ...targets.map((l) => [
        l.name,
        l.phone,
        l.email,
        l.owner,
        l.stage,
        l.value,
      ]),
    ]);
  };

  return (
    <>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!over) setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={handleDrop}
        style={{
          position: "fixed",
          bottom: 16,
          left: "50%",
          transform: "translateX(-50%)",
          zIndex: 10040,
          background: over ? "#fef2f2" : "#0f172a",
          color: over ? "#0f172a" : "#ffffff",
          border: over
            ? "2px dashed #e41f07"
            : "1px solid rgba(255,255,255,0.16)",
          borderRadius: 12,
          padding: "8px 14px",
          boxShadow: "0 14px 36px rgba(15,23,42,0.32)",
          display: "flex",
          alignItems: "center",
          gap: 10,
          flexWrap: "wrap",
          maxWidth: "calc(100vw - 24px)",
        }}
      >
        <span
          className="fw-semibold d-inline-flex align-items-center gap-2"
          style={{ fontSize: 12.5 }}
        >
          <i className="ti ti-stack-2 text-danger" />
          Drop Dock ({items.length})
        </span>
        {items.length > 0 && (
          <div
            className="d-flex align-items-center gap-1 flex-wrap"
            style={{ maxWidth: 340 }}
          >
            {items.slice(0, 4).map((it, i) => (
              <span
                key={`${it.leadId || it.phone10}-${i}`}
                className="badge bg-secondary d-inline-flex align-items-center gap-1"
                style={{ fontSize: 11 }}
              >
                {it.name || it.phone10}
                <button
                  type="button"
                  className="btn-close btn-close-white"
                  style={{ fontSize: 7 }}
                  aria-label="Remove"
                  onClick={() => onRemoveItem?.(i)}
                />
              </span>
            ))}
            {items.length > 4 && (
              <span className="badge bg-secondary">
                +{items.length - 4} more
              </span>
            )}
          </div>
        )}
        {items.length === 0 ? (
          <small style={{ color: over ? "#dc2626" : "#cbd5e1", fontSize: 12 }}>
            Drop leads/contacts here for bulk action
          </small>
        ) : (
          <div className="d-flex align-items-center gap-1 flex-wrap">
            <button
              type="button"
              className="btn btn-sm btn-primary py-0 px-2"
              style={{ fontSize: 11.5 }}
              onClick={() => setBulkMode("stage")}
            >
              Move Stage
            </button>
            {crm.isAdmin && (
              <button
                type="button"
                className="btn btn-sm btn-info py-0 px-2"
                style={{ fontSize: 11.5 }}
                onClick={() => setBulkMode("owner")}
              >
                Assign
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-warning py-0 px-2"
              style={{ fontSize: 11.5 }}
              onClick={() => setBulkMode("follow")}
            >
              Follow-up
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-light py-0 px-2"
              style={{ fontSize: 11.5 }}
              onClick={exportDock}
            >
              Export
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-danger py-0 px-2"
              style={{ fontSize: 11.5 }}
              onClick={onClear}
            >
              Clear
            </button>
          </div>
        )}
      </div>

      {bulkMode && (
        <Modal
          title={`Bulk Action (${items.length} items)`}
          onClose={() => !bz && setBulkMode("")}
        >
          {bulkMode === "stage" && (
            <>
              <Field l="Target Stage *">
                <select
                  className="form-select"
                  value={stage}
                  onChange={(e) => setStage(e.target.value)}
                >
                  {STAGES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </Field>
              <Field l="Note *">
                <textarea
                  className="form-control"
                  rows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Bulk stage move reason"
                />
              </Field>
              {stage !== "Won" && stage !== "Lost" && (
                <Field l="Next Follow-up *">
                  <FollowInput
                    min={day()}
                    value={follow}
                    onChange={setFollow}
                  />
                </Field>
              )}
            </>
          )}
          {bulkMode === "owner" && (
            <Field l="Assign To *">
              <select
                className="form-select"
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
              >
                {OWNERS.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            </Field>
          )}
          {bulkMode === "follow" && (
            <>
              <Field l="Follow-up Date *">
                <FollowInput min={day()} value={follow} onChange={setFollow} />
              </Field>
              <Field l="Note">
                <textarea
                  className="form-control"
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Bulk follow-up note"
                />
              </Field>
            </>
          )}
          <div className="d-flex justify-content-end gap-2 mt-2">
            <button
              type="button"
              className="btn btn-outline-light shadow"
              disabled={bz}
              onClick={() => setBulkMode("")}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={bz}
              onClick={runBulk}
            >
              Confirm &amp; Apply
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
