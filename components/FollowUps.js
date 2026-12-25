"use client";
import { useEffect, useMemo, useState } from "react";
import {
  STAGES,
  OWNERS,
  isOpen,
  day,
  followDay,
  fmtFollow,
  inr,
  last10,
} from "../lib/store";
import { useDebounce, usePagination } from "../lib/hooks";
import { startCrmDrag, clearCrmDrag } from "../lib/drag";
import {
  Empty,
  PageHead,
  Avatar,
  Badge,
  Lnk,
  Search,
  DataTable,
  Tr,
  Td,
  PaginationBar,
  RowContextMenu,
  DynamicSelect,
  fmtPhone,
} from "./ui";
import { ActModal } from "./Modals";
import WhatsAppIcon from "./WhatsAppIcon";

export default function FollowUps({ crm, openLead, filter }) {
  const [am, setAm] = useState(null);
  const [tab, setTab] = useState(filter?.followTab || "all");
  useEffect(() => {
    if (filter?.followTab) setTab(filter.followTab);
  }, [filter?.followTab]);
  const [q, setQ] = useState("");
  const dq = useDebounce(q, 250);
  const [ownerFlt, setOwnerFlt] = useState("");
  const [stageFlt, setStageFlt] = useState("");
  const [sortBy, setSortBy] = useState("date_asc");
  const [ctxMenu, setCtxMenu] = useState(null);

  const today = day();
  const openLeads = useMemo(
    () => (crm.leads || []).filter((l) => isOpen(l) && l.follow),
    [crm.leads],
  );

  const counts = useMemo(() => {
    let overdue = 0,
      dueToday = 0,
      upcoming = 0;
    for (const l of openLeads) {
      const d = followDay(l.follow);
      if (d < today) overdue++;
      else if (d === today) dueToday++;
      else upcoming++;
    }
    return { all: openLeads.length, overdue, today: dueToday, upcoming };
  }, [openLeads, today]);

  const ownerOpts = useMemo(() => {
    const set = new Set(OWNERS);
    for (const l of openLeads) if (l.owner) set.add(l.owner);
    return [
      { value: "", label: "All owners" },
      ...[...set].map((o) => ({ value: o, label: o })),
    ];
  }, [openLeads]);

  const stageOpts = useMemo(
    () => [
      { value: "", label: "All stages" },
      ...STAGES.filter((s) => s !== "Won" && s !== "Lost").map((s) => ({
        value: s,
        label: s,
      })),
    ],
    [],
  );

  const sortOpts = [
    { value: "date_asc", label: "Follow-up (Oldest first)" },
    { value: "date_desc", label: "Follow-up (Newest first)" },
    { value: "name_asc", label: "Name (A-Z)" },
    { value: "value_desc", label: "Value (High-Low)" },
  ];

  const filtered = useMemo(() => {
    const needle = dq.trim().toLowerCase();
    const list = openLeads.filter((l) => {
      const d = followDay(l.follow);
      if (tab === "overdue" && !(d < today)) return false;
      if (tab === "today" && d !== today) return false;
      if (tab === "upcoming" && !(d > today)) return false;
      if (ownerFlt && l.owner !== ownerFlt) return false;
      if (stageFlt && l.stage !== stageFlt) return false;
      if (needle) {
        const hay =
          `${l.name || ""} ${l.phone || ""} ${l.owner || ""} ${l.stage || ""}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "date_desc")
        return String(b.follow || "").localeCompare(String(a.follow || ""));
      if (sortBy === "name_asc")
        return String(a.name || "").localeCompare(String(b.name || ""));
      if (sortBy === "value_desc") return (+b.value || 0) - (+a.value || 0);
      return String(a.follow || "").localeCompare(String(b.follow || ""));
    });
  }, [openLeads, tab, today, ownerFlt, stageFlt, dq, sortBy]);

  const pg = usePagination(filtered, 15);

  const openWa = (l) => {
    window.dispatchEvent(
      new CustomEvent("crm-open-wa", {
        detail: { phone: l.phone, name: l.name },
      }),
    );
  };

  const hasFilters = !!(
    q ||
    ownerFlt ||
    stageFlt ||
    tab !== "all" ||
    sortBy !== "date_asc"
  );

  return (
    <>
      <PageHead title="Follow-ups" count={filtered.length} />

      <div className="card mb-0 border shadow-sm">
        <div
          className="card-header bg-white border-bottom p-3"
          style={{ background: "#f8fafc" }}
        >
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
            <div className="d-flex flex-wrap gap-2">
              {[
                ["all", "All", counts.all, "primary"],
                ["overdue", "Overdue", counts.overdue, "danger"],
                ["today", "Today", counts.today, "warning"],
                ["upcoming", "Upcoming", counts.upcoming, "info"],
              ].map(([k, lbl, cnt, tone]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTab(k)}
                  className={`btn btn-sm d-inline-flex align-items-center gap-2 ${tab === k ? `btn-${tone}` : "btn-outline-light text-dark border"}`}
                  style={{
                    borderRadius: 8,
                    padding: "6px 12px",
                    fontWeight: 600,
                  }}
                >
                  <span>{lbl}</span>
                  <span
                    className={`badge ${tab === k ? "bg-white text-dark" : `badge-soft-${tone}`}`}
                  >
                    {cnt}
                  </span>
                </button>
              ))}
            </div>
            {hasFilters && (
              <button
                type="button"
                className="btn btn-sm btn-outline-light text-muted border"
                onClick={() => {
                  setTab("all");
                  setQ("");
                  setOwnerFlt("");
                  setStageFlt("");
                  setSortBy("date_asc");
                }}
              >
                <i className="ti ti-refresh me-1" />
                Reset filters
              </button>
            )}
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
              gap: 10,
              alignItems: "center",
            }}
          >
            <div style={{ gridColumn: "span 1", minWidth: 0 }}>
              <Search
                value={q}
                onChange={(e) => setQ(e.target.value)}
                ph="Search lead, phone, owner…"
              />
            </div>
            <div style={{ minWidth: 0 }}>
              <DynamicSelect
                value={ownerFlt}
                onChange={setOwnerFlt}
                options={ownerOpts}
                placeholder="All owners"
                searchable
              />
            </div>
            <div style={{ minWidth: 0 }}>
              <DynamicSelect
                value={stageFlt}
                onChange={setStageFlt}
                options={stageOpts}
                placeholder="All stages"
              />
            </div>
            <div style={{ minWidth: 0 }}>
              <DynamicSelect
                value={sortBy}
                onChange={setSortBy}
                options={sortOpts}
                placeholder="Sort by"
              />
            </div>
          </div>
        </div>

        <div className="card-body p-0">
          {filtered.length ? (
            <>
              <DataTable
                head={[
                  "Lead",
                  "Phone",
                  "Owner",
                  "Stage",
                  "Follow-up",
                  "Value",
                  "Action",
                ]}
              >
                {pg.pagedItems.map((l) => {
                  const d = followDay(l.follow);
                  const isOverdue = d < today;
                  const isToday = d === today;
                  return (
                    <Tr
                      key={l.id}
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
                      onContextMenu={(ev) => {
                        ev.preventDefault();
                        setCtxMenu({
                          x: ev.clientX,
                          y: ev.clientY,
                          items: [
                            {
                              icon: "user",
                              label: "Open Lead Detail",
                              onClick: () => openLead(l.id),
                            },
                            {
                              icon: "phone-check",
                              label: "Add Call Note",
                              onClick: () => setAm(l),
                            },
                            {
                              icon: "phone-call",
                              label: "Call Lead",
                              onClick: () => crm.startCall?.(l),
                            },
                            {
                              icon: "brand-whatsapp",
                              label: "Open WhatsApp",
                              onClick: () => openWa(l),
                            },
                          ],
                        });
                      }}
                    >
                      <Td>
                        <div className="d-flex align-items-center gap-2">
                          <Avatar n={l.name} />
                          <Lnk onClick={() => openLead(l.id)}>{l.name}</Lnk>
                        </div>
                      </Td>
                      <Td>{fmtPhone(l.phone)}</Td>
                      <Td>
                        <span className="fw-medium">{l.owner}</span>
                      </Td>
                      <Td>
                        <Badge s={l.stage} />
                      </Td>
                      <Td>
                        <div className="d-flex align-items-center gap-2 flex-wrap">
                          <span
                            className={
                              isOverdue
                                ? "text-danger fw-semibold"
                                : isToday
                                  ? "text-warning fw-semibold"
                                  : "text-dark fw-medium"
                            }
                          >
                            {fmtFollow(l.follow)}
                          </span>
                          <span
                            className={`badge badge-soft-${isOverdue ? "danger" : isToday ? "warning" : "info"}`}
                          >
                            {isOverdue
                              ? "Overdue"
                              : isToday
                                ? "Today"
                                : "Upcoming"}
                          </span>
                        </div>
                      </Td>
                      <Td>
                        {(+l.value || 0) > 0 ? (
                          <b>{inr(l.value)}</b>
                        ) : (
                          <span className="text-muted">-</span>
                        )}
                      </Td>
                      <Td>
                        <div
                          className="d-flex align-items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <a
                            href={`tel:+91${last10(l.phone)}`}
                            onClick={() => crm.startCall?.(l)}
                            className="btn btn-sm btn-outline-light shadow"
                            title="Call"
                            aria-label={`Call ${l.name}`}
                          >
                            <i className="ti ti-phone-call text-success" />
                          </a>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-light shadow"
                            onClick={() => openWa(l)}
                            title="WhatsApp"
                            aria-label={`WhatsApp ${l.name}`}
                          >
                            <WhatsAppIcon />
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            onClick={() => setAm(l)}
                          >
                            <i className="ti ti-phone-check me-1" />
                            Call note
                          </button>
                        </div>
                      </Td>
                    </Tr>
                  );
                })}
              </DataTable>
              <PaginationBar
                page={pg.page}
                totalPages={pg.totalPages}
                total={pg.total}
                pageSize={pg.pageSize}
                onPage={pg.setPage}
                onPageSize={pg.setPageSize}
              />
            </>
          ) : (
            <Empty t="No matching follow-ups." />
          )}
        </div>
      </div>

      <RowContextMenu menu={ctxMenu} onClose={() => setCtxMenu(null)} />
      {am && (
        <ActModal
          leads={crm.leads}
          lead={am}
          onClose={() => setAm(null)}
          onSave={(...a) => {
            crm.logAct(...a);
            setAm(null);
          }}
        />
      )}
    </>
  );
}
