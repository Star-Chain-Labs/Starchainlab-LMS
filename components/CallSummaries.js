"use client";
import { useCallback, useEffect, useState } from "react";
import { Lnk } from "./ui";
// AI summary: draft aata hai, salesperson edit karke Confirm kare tabhi final + lead history me jaata hai
export default function CallSummaries({ crm, openLead }) {
  const [rows, setRows] = useState([]),
    [ed, setEd] = useState({}),
    [er, setEr] = useState(""),
    [bz, setBz] = useState("");
  const load = useCallback(async () => {
    try {
      const r = await crm.api("/calls?status=draft");
      setRows(r.calls);
    } catch (e) {
      if (!e.net) setEr(e.msg || "");
    }
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load]);
  const ok = async (c) => {
    setBz(c.id);
    setEr("");
    try {
      await crm.api("/calls/" + c.id, {
        method: "POST",
        body: { summary: ed[c.id] ?? c.summary },
      });
      await load();
      crm.refresh && crm.refresh();
    } catch (e) {
      setEr(e.msg || "Failed to confirm");
    }
    setBz("");
  };
  if (!rows.length && !er) return null;
  return (
    <div className="card">
      <div className="card-header">
        <h5 className="mb-0">
          <i className="ti ti-sparkles me-2" />
          AI call summary — confirm{" "}
          <span className="badge badge-soft-warning ms-2">{rows.length}</span>
        </h5>
      </div>
      <div className="card-body">
        {er && <p className="text-danger">{er}</p>}
        {rows.map((c) => (
          <div key={c.id} className="mb-4">
            <div className="mb-1">
              <Lnk onClick={() => c.leadId && openLead(c.leadId)}>
                {c.lead || c.clientNumber}
              </Lnk>{" "}
              <small className="text-muted">
                · {c.direction} · {Math.floor(c.duration / 60)}m{" "}
                {c.duration % 60}s · {new Date(c.at).toLocaleString("en-IN")}
              </small>
            </div>
            <textarea
              className="form-control mb-2"
              rows={5}
              value={ed[c.id] ?? c.summary}
              onChange={(e) => setEd({ ...ed, [c.id]: e.target.value })}
              maxLength={4000}
            />
            <button
              className="btn btn-primary btn-sm"
              disabled={bz === c.id || !c.leadId}
              onClick={() => ok(c)}
            >
              <i className="ti ti-check me-1" />
              Confirm (final)
            </button>
            {!c.leadId && (
              <small className="text-muted ms-2">
                Create a lead for this number first
              </small>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
