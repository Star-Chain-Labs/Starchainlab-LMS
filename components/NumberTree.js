"use client";
import { STAGES, LINES, OWNERS, inr } from "../lib/store";
import { startCrmDrag, clearCrmDrag } from "../lib/drag";
import { Empty, PageHead, Badge, Avatar, Lnk, fmtPhone } from "./ui";
const NOAD = "No ad (organic / manual)";
const IC = {
  chat: "message-circle-2",
  call: "phone-call",
  note: "note",
  stage: "route",
};
const clean = (t) =>
  String(t || "")
    .replace(/\*\*/g, "")
    .trim();
export default function NumberTree({ crm, openLead }) {
  const ads = new Map((crm.ads || []).map((a) => [a.adId, a]));
  const grp = (ls) => {
    const m = new Map();
    ls.forEach((l) => {
      const a = l.adId ? ads.get(l.adId) : null,
        cn = !l.adId ? NOAD : a?.campaign || "Campaign name unavailable",
        an = !l.adId ? "Direct / Manual" : a?.ad || `Ad ${l.adId}`,
        c = m.get(cn) || new Map();
      c.set(an, [...(c.get(an) || []), l]);
      m.set(cn, c);
    });
    return [...m].sort((x, y) => (x[0] === NOAD) - (y[0] === NOAD));
  };
  return (
    <>
      <PageHead title="Number Tree" />
      {LINES.map((n, i) => {
        const ls = crm.leads.filter((l) => l.line === i);
        return (
          <details key={n} className="card mb-3" open={i === 0}>
            <summary className="card-header d-flex align-items-center justify-content-between gap-2 flex-wrap">
              <div className="d-flex align-items-center gap-2">
                <i className="ti ti-message-circle-2 text-success fs-18" />
                <h5 className="mb-0">{fmtPhone(n)}</h5>
                {OWNERS[i] && (
                  <span className="badge badge-soft-info">{OWNERS[i]}</span>
                )}
              </div>
              <span className="badge badge-soft-primary">
                {ls.length} {ls.length === 1 ? "lead" : "leads"}
              </span>
            </summary>
            <div className="card-body">
              {!ls.length && <Empty t="No leads on this number." />}
              {grp(ls).map(([cn, am]) => (
                <div key={cn} className="crm-tree-camp">
                  <div className="d-flex align-items-center gap-2 fw-semibold mb-1">
                    <i className="ti ti-speakerphone text-primary" />
                    <span>{cn}</span>
                  </div>
                  {[...am].map(([an, ll]) => (
                    <div key={an} className="crm-tree-ad">
                      <div className="d-flex align-items-center gap-2 text-muted fs-13 mb-2">
                        <i className="ti ti-ad-2" />
                        <span>{an}</span>
                        <span className="badge badge-soft-secondary">
                          {ll.length}
                        </span>
                      </div>
                      {STAGES.map((s) => {
                        const c = ll.filter((l) => l.stage === s);
                        if (!c.length) return null;
                        return (
                          <div key={s} className="mb-3">
                            <div className="d-flex align-items-center gap-2 mb-1">
                              <Badge s={s} />
                              <small className="text-muted">({c.length})</small>
                            </div>
                            <div className="crm-tree-grid">
                              {c.map((l) => {
                                const h = crm.acts
                                  .filter((a) => a.leadId === l.id)
                                  .sort((a, b) => (a.at < b.at ? 1 : -1))
                                  .slice(0, 3);
                                return (
                                  <div
                                    key={l.id}
                                    className="crm-tree-lead"
                                    draggable
                                    onDragStart={(e) =>
                                      startCrmDrag(e, {
                                        leadId: l.id,
                                        name: l.name,
                                        phone: l.phone,
                                        email: l.email,
                                        stage: l.stage,
                                        source: l.source,
                                      })
                                    }
                                    onDragEnd={clearCrmDrag}
                                    onClick={() => openLead(l.id)}
                                  >
                                    <div className="d-flex align-items-center justify-content-between gap-2 mb-1">
                                      <div className="d-flex align-items-center min-width-0">
                                        <Avatar n={l.name} />
                                        <div className="min-width-0">
                                          <div className="text-truncate">
                                            <Lnk onClick={() => openLead(l.id)}>
                                              {l.name}
                                            </Lnk>
                                          </div>
                                          <small className="text-muted d-block">
                                            {fmtPhone(l.phone)}
                                          </small>
                                        </div>
                                      </div>
                                      {l.value > 0 && (
                                        <span className="badge badge-soft-success flex-shrink-0">
                                          {inr(l.value)}
                                        </span>
                                      )}
                                    </div>
                                    {h.map((a) => (
                                      <div key={a.id} className="crm-tree-act">
                                        <i
                                          className={
                                            "ti ti-" +
                                            (IC[a.type] || "note") +
                                            " text-muted mt-1 flex-shrink-0"
                                          }
                                        />
                                        <div className="min-width-0">
                                          <span className="text-muted me-1">
                                            {new Date(a.at).toLocaleDateString(
                                              "en-IN",
                                            )}
                                          </span>
                                          <span className="crm-tree-txt">
                                            {clean(a.text)}
                                          </span>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </details>
        );
      })}
    </>
  );
}
