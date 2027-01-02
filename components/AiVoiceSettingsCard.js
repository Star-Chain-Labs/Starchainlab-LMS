"use client";
import { useEffect, useRef, useState } from "react";
import { toast } from "../lib/toast";
import { Field, Pri } from "./ui";

export default function AiVoiceSettingsCard({ crm }) {
  const [cfg, setCfg] = useState(null);
  const [saving, setSaving] = useState(false);
  const apiRef = useRef(crm.api);
  apiRef.current = crm.api;

  useEffect(() => {
    apiRef
      .current("/ai-voice/config")
      .then((r) => setCfg(r?.config || null))
      .catch(() => {});
  }, []);

  if (!cfg) return null;

  const save = async () => {
    setSaving(true);
    try {
      const r = await crm.api("/ai-voice/config", {
        method: "PUT",
        body: cfg,
      });
      if (r?.config) setCfg(r.config);
      toast.success("AI Voice & Escalation settings saved");
    } catch (err) {
      toast.error(err?.msg || err?.message || "Failed to save AI Voice settings");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card" style={{ marginTop: 20, marginBottom: 20 }}>
      <div
        className="card-header d-flex justify-content-between align-items-center flex-wrap gap-3"
        style={{ padding: "14px 20px" }}
      >
        <div>
          <h6 className="mb-0 fw-semibold">
            WhatsApp AI Voice Agent & Escalation
          </h6>
          <small className="text-muted">
            Configure senior/admin escalation number, calling hours (IST), missed-call callback threshold & kill switch.
          </small>
        </div>
        <label className="form-check form-switch mb-0 d-flex align-items-center gap-2">
          <input
            type="checkbox"
            className="form-check-input"
            checked={!!cfg.killSwitch}
            onChange={(e) => setCfg({ ...cfg, killSwitch: e.target.checked })}
          />
          <span className={cfg.killSwitch ? "text-danger fw-semibold" : "text-muted"}>
            {cfg.killSwitch ? "Kill Switch ON" : "Kill Switch OFF"}
          </span>
        </label>
      </div>
      <div className="card-body" style={{ padding: "18px 20px" }}>
        <div
          className="d-grid gap-3"
          style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}
        >
          <Field l="Escalation Number (Admin / Senior)">
            <input
              className="form-control"
              value={cfg.escalationNumber || ""}
              placeholder="10-digit WhatsApp number"
              onChange={(e) => setCfg({ ...cfg, escalationNumber: e.target.value })}
            />
          </Field>
          <Field l="Backup Escalation Number">
            <input
              className="form-control"
              value={cfg.backupEscalationNumber || ""}
              placeholder="Optional backup 10-digit"
              onChange={(e) => setCfg({ ...cfg, backupEscalationNumber: e.target.value })}
            />
          </Field>
          <Field l="IST Calling Start">
            <input
              className="form-control"
              value={cfg.hoursStart || "10:00"}
              onChange={(e) => setCfg({ ...cfg, hoursStart: e.target.value })}
            />
          </Field>
          <Field l="IST Calling End">
            <input
              className="form-control"
              value={cfg.hoursEnd || "20:00"}
              onChange={(e) => setCfg({ ...cfg, hoursEnd: e.target.value })}
            />
          </Field>
          <Field l="Missed-Call Threshold">
            <input
              type="number"
              className="form-control"
              value={cfg.missedCallThreshold ?? 3}
              onChange={(e) => setCfg({ ...cfg, missedCallThreshold: Number(e.target.value) })}
            />
          </Field>
          <Field l="Cooldown (minutes)">
            <input
              type="number"
              className="form-control"
              value={cfg.cooldownMinutes ?? 15}
              onChange={(e) => setCfg({ ...cfg, cooldownMinutes: Number(e.target.value) })}
            />
          </Field>
          <Field l="Rollout %">
            <input
              type="number"
              className="form-control"
              min={0}
              max={100}
              value={cfg.rolloutPercent ?? 100}
              onChange={(e) => setCfg({ ...cfg, rolloutPercent: Number(e.target.value) })}
            />
          </Field>
        </div>
        <div className="d-flex justify-content-end mt-2">
          <Pri i="device-floppy" disabled={saving} onClick={save}>
            {saving ? "Saving..." : "Save AI Config"}
          </Pri>
        </div>
      </div>
    </div>
  );
}
