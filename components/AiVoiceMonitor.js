"use client";
import { useEffect, useState } from "react";

export default function AiVoiceMonitor({ crm }) {
  const [data, setData] = useState(null);
  const load = async () => {
    try {
      const r = await crm.api("/ai-voice/monitor");
      setData(r);
    } catch {}
  };

  useEffect(() => {
    load();
    const iv = setInterval(load, 8000);
    return () => clearInterval(iv);
  }, []);

  if (!data) return null;
  const w = data.weekly || {};

  return (
    <div className="card mb-3">
      <div className="card-body d-flex justify-content-between align-items-center flex-wrap gap-2">
        <div className="d-flex align-items-center gap-2">
          <span className="badge bg-success-subtle text-success">
            AI Voice Monitor • {data.activePromptVersion || "v1.0"}
          </span>
          <small className="text-muted">
            Escalation: {data.escalationNumber || "—"} | {data.killSwitch ? "PAUSED" : "ACTIVE"}
          </small>
        </div>
        <div className="d-flex align-items-center gap-2 flex-wrap">
          <span className="badge bg-light text-dark border">Calls 7d: {w.totalCalls ?? 0}</span>
          <span className="badge bg-light text-dark border">Pickup: {w.pickupRate ?? 0}%</span>
          <span className="badge bg-light text-dark border">Transfer: {w.transferRate ?? 0}%</span>
          <span className="badge bg-light text-dark border">Unanswered Q: {w.unansweredQuestions ?? 0}</span>
        </div>
      </div>
    </div>
  );
}
