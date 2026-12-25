"use client";
import { useEffect, useState } from "react";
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
  clearCrmDrag,
} from "../lib/drag";
import { Empty, PageHead, Avatar, Lnk, DataTable, Tr, Td, STG } from "./ui";
import DashboardCharts from "./DashboardCharts";
import { LeadForm } from "./Leads";
import { FollowModal, EstimateModal, SarvamCallModal } from "./Modals";
const sum = (a) => a.reduce((s, l) => s + (+l.value || 0), 0);
const money = (n, c) =>
  n == null
    ? "—"
    : new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: c || "INR",
        maximumFractionDigits: 0,
      }).format(n);
export default function Dashboard({ crm, openLead, go }) {
  const { leads } = crm,
    t = day(),
    op = leads.filter(isOpen),
    won = leads.filter((l) => l.stage === "Won"),
    [ad, setAd] = useState(null),
    [qa, setQa] = useState(null),
    [waStats, setWaStats] = useState(null),
    [pinIds, setPinIds] = useState([]);
  useEffect(() => {
    setPinIds(getPinnedLeadIds());
    const h = () => setPinIds(getPinnedLeadIds());
    window.addEventListener("crm-pins-changed", h);
    return () => window.removeEventListener("crm-pins-changed", h);
  }, []);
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
        setWaStats({ unread, newMsgs, hot });
      })
      .catch(() => {});
    return () => {
      ok = false;
    };
  }, []);
  useEffect(() => {
    if (!USE_API || !crm.isAdmin) return;
    let ok = true;
    crm
      .api("/ad-report")
      .then((r) => {
        if (ok) setAd(r);
      })
      .catch(() => {});
    return () => {
      ok = false;
    };
  }, [crm.isAdmin]);
  if (!leads.length)
    return (
      <>
        <PageHead title="Dashboard" />
        <div className="card">
          <Empty t="No leads yet. Add your first lead from the Leads page." />
        </div>
      </>
    );
  const istOf = (v) =>
    v
      ? new Date(new Date(v).getTime() + 19800000).toISOString().slice(0, 10)
      : "";
  const todayLeads = leads.filter(
    (l) => istOf(l.createdAt || l.u) === t,
  ).length;
  const due = op
      .filter((l) => l.follow && followDay(l.follow) <= t)
      .sort((a, b) => (a.follow > b.follow ? 1 : -1)),
    od = op.filter((l) => l.follow && followDay(l.follow) < t).length;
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
  const S = [
    [
      "Total leads",
      leads.length,
      "chart-arcs",
      "info",
      () => go("leads"),
      { leadFilter: {}, waTab: "leads" },
    ],
    [
      "Today's leads",
      todayLeads,
      "user-plus",
      "primary",
      () =>
        go("leads", {
          createdToday: true,
          filterLabel: "Today's leads",
          filterKey: Date.now(),
        }),
      { leadFilter: { createdToday: true }, waTab: "new" },
    ],
    [
      "Open pipeline",
      inr(sum(op)),
      "timeline-event-exclamation",
      "warning",
      () => go("pipeline"),
      { leadFilter: { openOnly: true }, waTab: "leads" },
    ],
    [
      "Won revenue",
      inr(Math.max(sum(won), paidTotal)),
      "report-money",
      "success",
      () => go("leads", { stage: "Won" }),
      { leadFilter: { stage: "Won" }, waTab: "leads" },
    ],
    [
      "Payments received",
      inr(paidTotal),
      "report-money",
      "success",
      () => go("billing"),
      { leadFilter: { hasPaid: true }, waTab: "leads" },
    ],
    [
      "Conversion",
      Math.round((won.length / leads.length) * 100) + "%",
      "chart-pie",
      "primary",
      () => go("pipeline"),
      { leadFilter: { stage: "Won" }, waTab: "leads" },
    ],
    [
      "Today's follow-ups",
      due.length - od,
      "calendar-time",
      "info",
      () => go("follow", { followTab: "today" }),
      { leadFilter: { followToday: true }, followTab: "today", waTab: "leads" },
    ],
    [
      "Overdue",
      od,
      "alert-triangle",
      "danger",
      () => go("follow", { followTab: "overdue" }),
      {
        leadFilter: { followOverdue: true },
        followTab: "overdue",
        waTab: "leads",
      },
    ],
  ];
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
  const T = ad?.totals,
    TD = ad?.today,
    ac = ad?.currency;
  return (
    <>
      <PageHead title="Dashboard">
        <button
          type="button"
          className="btn btn-sm btn-outline-light shadow"
          onClick={() => setQa("lead")}
          title="Add Lead"
          aria-label="Add Lead"
        >
          <i className="ti ti-user-plus" />
        </button>
        <button
          type="button"
          className="btn btn-sm btn-outline-light shadow"
          onClick={() => setQa("follow")}
          title="Set Next Follow-up"
          aria-label="Set Next Follow-up"
        >
          <i className="ti ti-calendar-time" />
        </button>
        <button
          type="button"
          className="btn btn-sm btn-outline-light shadow"
          onClick={() => setQa("est")}
          title="Create Estimate"
          aria-label="Create Estimate"
        >
          <i className="ti ti-file-report" />
        </button>
        {USE_API && (
          <button
            type="button"
            className="btn btn-sm btn-outline-light shadow"
            onClick={() => setQa("ai")}
            title="Sarvam AI Calling Assistant"
            aria-label="Sarvam AI Calling Assistant"
          >
            <i className="ti ti-sparkles text-primary" />
          </button>
        )}
      </PageHead>
      {pinIds.length > 0 &&
        (() => {
          const pinned = pinIds
            .map((id) => leads.find((l) => l.id === id))
            .filter(Boolean);
          return pinned.length ? (
            <div className="card mb-3 border-primary shadow-sm">
              <div
                className="card-header py-2 d-flex justify-content-between align-items-center"
                style={{ background: "#f8fafc" }}
              >
                <h6 className="mb-0 fw-bold">
                  <i className="ti ti-pin text-primary me-1" />
                  Pinned Leads ({pinned.length})
                </h6>
                <small className="text-muted">
                  Drag any lead to Dashboard to pin
                </small>
              </div>
              <div className="card-body py-2">
                <div className="d-flex flex-wrap gap-2">
                  {pinned.map((l) => (
                    <div
                      key={l.id}
                      className="d-inline-flex align-items-center gap-2 px-2 py-1 rounded border bg-white crm-click"
                      onClick={() => openLead(l.id)}
                    >
                      <Avatar n={l.name} />
                      <span className="fw-medium small">{l.name}</span>
                      <span
                        className={`badge badge-soft-${STG[l.stage]?.[0] || "secondary"}`}
                      >
                        {l.stage}
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm border-0 p-0 text-muted"
                        title="Unpin"
                        aria-label={`Unpin ${l.name}`}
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
          ) : null;
        })()}
      <div className="stat-grid compact">
        {S.map(([l, v, i, c, fn, meta]) => (
          <div
            key={l}
            className="card mb-0 crm-click"
            role="button"
            tabIndex={0}
            draggable
            onDragStart={(e) =>
              startCrmDrag(e, { type: "stat_filter", name: l, meta })
            }
            onDragEnd={clearCrmDrag}
            onClick={fn}
            onKeyDown={(e) => e.key === "Enter" && fn()}
            title="Click to open · Drag to Leads/WhatsApp/Follow-ups to filter"
          >
            <div className="card-body d-flex align-items-center justify-content-between">
              <div className="min-width-0" style={{ minWidth: 0 }}>
                <span className="text-muted">{l}</span>
                <h4 className="mb-0 mt-1">{v}</h4>
              </div>
              <span className={`avatar rounded bg-soft-${c}`}>
                <span className={"avatar-title text-" + c}>
                  <i className={"ti ti-" + i + " fs-20"} />
                </span>
              </span>
            </div>
          </div>
        ))}
      </div>
      {waStats && (
        <>
          <h5 className="mb-2 mt-3">WhatsApp Live Insights</h5>
          <div className="stat-grid compact">
            {[
              [
                "New messages (24h)",
                waStats.newMsgs,
                "message-circle-2",
                "info",
                "new",
                { waTab: "new", leadFilter: { createdToday: true } },
              ],
              [
                "Unread chats",
                waStats.unread,
                "mail",
                "warning",
                "unread",
                { waTab: "unread", leadFilter: { openOnly: true } },
              ],
              [
                "High conversion chance",
                waStats.hot,
                "trending-up",
                "success",
                "hot",
                { waTab: "hot", leadFilter: { stage: "Interested" } },
              ],
            ].map(([l, v, i, c, tab, meta]) => (
              <div
                key={l}
                className="card mb-0 crm-click"
                role="button"
                tabIndex={0}
                draggable
                onDragStart={(e) =>
                  startCrmDrag(e, { type: "stat_filter", name: l, meta })
                }
                onDragEnd={clearCrmDrag}
                onClick={() => go("waweb", { waTab: tab })}
                onKeyDown={(e) =>
                  e.key === "Enter" && go("waweb", { waTab: tab })
                }
                title="Click to open · Drag to Leads/WhatsApp to filter"
              >
                <div className="card-body d-flex align-items-center justify-content-between">
                  <div className="min-width-0" style={{ minWidth: 0 }}>
                    <span className="text-muted">{l}</span>
                    <h4 className="mb-0 mt-1">{v}</h4>
                  </div>
                  <span className={`avatar rounded bg-soft-${c}`}>
                    <span className={"avatar-title text-" + c}>
                      <i className={"ti ti-" + i + " fs-20"} />
                    </span>
                  </span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      {T && (
        <>
          <h5 className="mb-2">Meta Ads overview</h5>
          <div className="stat-grid compact">
            {[
              ["Spend", money(T.spend, ac), "report-money", "warning"],
              ["Meta leads", T.metaLeads || 0, "chart-bar", "info"],
              ["CRM leads", T.adLeads, "chart-arcs", "info"],
              ["Cost per lead", money(T.cpl, ac), "target", "primary"],
              ["Won leads", T.won, "trophy", "success"],
              ...(TD
                ? [
                    [
                      "Today's ad spend",
                      money(TD.spend, ac),
                      "report-money",
                      "warning",
                    ],
                    [
                      "Today's ad leads",
                      TD.metaLeads || 0,
                      "speakerphone",
                      "info",
                    ],
                    [
                      "Today's cost / lead",
                      money(TD.cpl, ac),
                      "coin-rupee",
                      "primary",
                    ],
                  ]
                : []),
            ].map(([l, v, i, c]) => (
              <div
                key={l}
                className="card mb-0 crm-click"
                role="button"
                tabIndex={0}
                draggable
                onDragStart={(e) =>
                  startCrmDrag(e, {
                    type: "stat_filter",
                    name: l,
                    meta: { leadFilter: { source: "Meta Ad" }, waTab: "leads" },
                  })
                }
                onDragEnd={clearCrmDrag}
                onClick={() => go("adreport")}
                onKeyDown={(e) => e.key === "Enter" && go("adreport")}
              >
                <div className="card-body d-flex align-items-center justify-content-between">
                  <div className="min-width-0" style={{ minWidth: 0 }}>
                    <span className="text-muted">{l}</span>
                    <h4 className="mb-0 mt-1">{v}</h4>
                  </div>
                  <span className={`avatar rounded bg-soft-${c}`}>
                    <span className={"avatar-title text-" + c}>
                      <i className={"ti ti-" + i + " fs-20"} />
                    </span>
                  </span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      <DashboardCharts leads={leads} acts={crm.acts} ad={ad} go={go} />
      <h5 className="mb-3">Team performance</h5>
      <DataTable head={["Owner", "Leads", "Open", "Won", "Revenue", "Overdue"]}>
        {P.map((r) => (
          <Tr
            key={r.owner}
            draggable
            onDragStart={(e) =>
              startCrmDrag(e, {
                type: "stat_filter",
                name: `${r.owner}'s Leads`,
                meta: { leadFilter: { owner: r.owner }, waTab: "leads" },
              })
            }
            onDragEnd={clearCrmDrag}
            onClick={() => go("leads", { owner: r.owner })}
          >
            <Td>
              <span className="d-flex align-items-center">
                <Avatar n={r.owner} />
                {r.owner}
              </span>
            </Td>
            <Td>{r.leads}</Td>
            <Td>{r.open}</Td>
            <Td>{r.won}</Td>
            <Td>{inr(r.revenue)}</Td>
            <Td className={r.overdue ? "text-danger fw-medium" : ""}>
              {r.overdue}
            </Td>
          </Tr>
        ))}
      </DataTable>
      <div className="row mt-3">
        <div className="col-lg-6 mb-3">
          <div className="card h-100">
            <div className="card-header d-flex justify-content-between align-items-center">
              <h5 className="mb-0">WhatsApp Callback Requests</h5>
              <span className="badge badge-soft-warning">{cbLeads.length}</span>
            </div>
            <div
              className="card-body"
              style={{
                maxHeight: "min(340px, 45vh)",
                overflowY: "auto",
                WebkitOverflowScrolling: "touch",
              }}
            >
              {cbLeads.length ? (
                cbLeads.map((l) => (
                  <div
                    key={l.id}
                    className="d-flex align-items-center justify-content-between gap-2 mb-3 crm-click"
                    draggable
                    onDragStart={(e) =>
                      startCrmDrag(e, {
                        type: "lead",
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
                    <span
                      className="d-flex align-items-center min-width-0"
                      style={{ minWidth: 0 }}
                    >
                      <Avatar n={l.name} />
                      <span className="min-width-0" style={{ minWidth: 0 }}>
                        <div className="text-truncate">
                          <Lnk onClick={() => openLead(l.id)}>{l.name}</Lnk>
                        </div>
                        <small className="text-muted d-block text-truncate">
                          {l.phone} · {l.owner}
                        </small>
                      </span>
                    </span>
                    <span className="badge badge-soft-primary text-nowrap flex-shrink-0">
                      Follow-up: {fmtFollow(l.follow) || "Today"}
                    </span>
                  </div>
                ))
              ) : (
                <Empty t="No pending WhatsApp callback requests." />
              )}
            </div>
          </div>
        </div>
        <div className="col-lg-6 mb-3">
          <div className="card h-100">
            <div className="card-header d-flex justify-content-between align-items-center">
              <h5 className="mb-0">Due follow-ups</h5>
              <span className="badge badge-soft-danger">{due.length}</span>
            </div>
            <div
              className="card-body"
              style={{
                maxHeight: "min(340px, 45vh)",
                overflowY: "auto",
                WebkitOverflowScrolling: "touch",
              }}
            >
              {due.length ? (
                due.map((l) => (
                  <div
                    key={l.id}
                    className="d-flex align-items-center justify-content-between gap-2 mb-3 crm-click"
                    draggable
                    onDragStart={(e) =>
                      startCrmDrag(e, {
                        type: "lead",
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
                    <span
                      className="d-flex align-items-center min-width-0"
                      style={{ minWidth: 0 }}
                    >
                      <Avatar n={l.name} />
                      <span className="min-width-0" style={{ minWidth: 0 }}>
                        <div className="text-truncate">
                          <Lnk onClick={() => openLead(l.id)}>{l.name}</Lnk>
                        </div>
                        <small className="text-muted d-block text-truncate">
                          {l.owner}
                        </small>
                      </span>
                    </span>
                    <span
                      className={
                        "badge text-nowrap flex-shrink-0 badge-soft-" +
                        (followDay(l.follow) < t ? "danger" : "warning")
                      }
                    >
                      {followDay(l.follow) < t ? "Overdue" : "Today"} ·{" "}
                      {fmtFollow(l.follow)}
                    </span>
                  </div>
                ))
              ) : (
                <Empty t="All follow-ups are up to date." />
              )}
            </div>
          </div>
        </div>
        <div className="col-lg-12 mb-3">
          <div className="card h-100">
            <div className="card-header d-flex justify-content-between align-items-center">
              <h5 className="mb-0">
                <i className="ti ti-sparkles text-primary me-1" />
                Recent WhatsApp AI Chats
              </h5>
              <div className="d-flex align-items-center gap-2">
                <span className="badge badge-soft-info">{aiChats.length}</span>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-primary"
                  onClick={() => go("waweb")}
                >
                  Open WhatsApp
                </button>
              </div>
            </div>
            <div
              className="card-body"
              style={{
                maxHeight: "min(340px, 45vh)",
                overflowY: "auto",
                WebkitOverflowScrolling: "touch",
              }}
            >
              {aiChats.length ? (
                aiChats.map((c) => (
                  <div
                    key={c.phone + "_" + (c.at || "")}
                    className="d-flex align-items-start justify-content-between gap-2 pb-2 mb-2 border-bottom crm-click"
                    draggable
                    onDragStart={(e) =>
                      startCrmDrag(e, {
                        type: c.leadId ? "lead" : "contact",
                        leadId: c.leadId || "",
                        name: c.name || c.phone,
                        phone: c.phone,
                        source: "WhatsApp AI",
                      })
                    }
                    onDragEnd={clearCrmDrag}
                    onClick={() =>
                      c.leadId ? openLead(c.leadId) : go("waweb")
                    }
                  >
                    <span
                      className="d-flex align-items-start min-width-0"
                      style={{ minWidth: 0 }}
                    >
                      <Avatar n={c.name || c.phone} />
                      <span className="min-width-0" style={{ minWidth: 0 }}>
                        <span className="fw-medium">{c.name || c.phone}</span>{" "}
                        <small className="text-muted">({c.phone})</small>
                        {c.leadId ? (
                          <span className="badge badge-soft-success ms-1">
                            Lead
                          </span>
                        ) : null}
                        <br />
                        <small
                          className="text-muted d-block text-truncate"
                          style={{ maxWidth: 520 }}
                        >
                          AI: {c.lastMsg}
                        </small>
                      </span>
                    </span>
                    <small className="text-muted text-nowrap flex-shrink-0">
                      {fmtIst(c.at)}
                    </small>
                  </div>
                ))
              ) : (
                <Empty t="No recent WhatsApp AI conversations yet." />
              )}
            </div>
          </div>
        </div>
        <div className="col-lg-12 mb-3">
          <div className="card h-100">
            <div className="card-header">
              <h5 className="mb-0">Stage funnel</h5>
            </div>
            <div className="card-body">
              {STAGES.map((s) => {
                const n = leads.filter((l) => l.stage === s).length;
                return (
                  <div
                    key={s}
                    className="mb-3 crm-click"
                    role="button"
                    tabIndex={0}
                    draggable
                    onDragStart={(e) =>
                      startCrmDrag(e, {
                        type: "stat_filter",
                        name: `${s} Stage Leads`,
                        meta: { leadFilter: { stage: s }, waTab: "leads" },
                      })
                    }
                    onDragEnd={clearCrmDrag}
                    onClick={() => go("leads", { stage: s })}
                    onKeyDown={(e) =>
                      e.key === "Enter" && go("leads", { stage: s })
                    }
                  >
                    <div className="d-flex justify-content-between mb-1">
                      <span>
                        <i
                          className="ti ti-circle-filled fs-10 me-1"
                          style={{ color: STG[s][1] }}
                        />
                        {s}
                      </span>
                      <b>{n}</b>
                    </div>
                    <div className="crm-bar">
                      <i
                        style={{
                          width: (n / leads.length) * 100 + "%",
                          background: STG[s][1],
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      {qa === "lead" && <LeadForm crm={crm} onClose={() => setQa(null)} />}
      {qa === "follow" && (
        <FollowModal leads={leads} crm={crm} onClose={() => setQa(null)} />
      )}
      {qa === "est" && (
        <EstimateModal leads={leads} crm={crm} onClose={() => setQa(null)} />
      )}
      {qa === "ai" && (
        <SarvamCallModal leads={leads} crm={crm} onClose={() => setQa(null)} />
      )}
    </>
  );
}
