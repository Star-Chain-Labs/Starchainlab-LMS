"use client";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { crmCache } from "../lib/waCache";
import { useDebounce, usePagination } from "../lib/hooks";
import { preloadLeadDetail } from "../lib/preload";
import { toast } from "../lib/toast";
import {
  PageHead,
  PageSkeleton,
  Empty,
  DataTable,
  Tr,
  Td,
  PaginationBar,
  Btn,
  Modal,
  RowContextMenu,
} from "./ui";

const KIND_META = {
  payment: {
    label: "Payment",
    icon: "report-money",
    color: "#16a34a",
    bg: "#dcfce7",
  },
  overdue: {
    label: "Overdue",
    icon: "alert-triangle",
    color: "#dc2626",
    bg: "#fee2e2",
  },
  today: {
    label: "Follow-up",
    icon: "calendar-time",
    color: "#0284c7",
    bg: "#e0f2fe",
  },
  calendar: {
    label: "Calendar",
    icon: "calendar-event",
    color: "#7c3aed",
    bg: "#ede9fe",
  },
  whatsapp: {
    label: "WhatsApp",
    icon: "message-circle-2",
    color: "#16a34a",
    bg: "#dcfce7",
  },
  wa_msg: {
    label: "WhatsApp",
    icon: "message-circle-2",
    color: "#16a34a",
    bg: "#dcfce7",
  },
  gmail: { label: "Gmail", icon: "mail", color: "#d97706", bg: "#fef3c7" },
  gmail_msg: { label: "Gmail", icon: "mail", color: "#d97706", bg: "#fef3c7" },
  dismissed: {
    label: "Dismissed",
    icon: "bell-check",
    color: "#64748b",
    bg: "#f1f5f9",
  },
};

const TABS = [
  ["all", "All"],
  ["unread", "Unread"],
  ["payment", "Payments"],
  ["followup", "Follow-ups"],
  ["whatsapp", "WhatsApp"],
  ["gmail", "Gmail"],
];

const RETENTION_OPTIONS = [
  { days: 1, label: "1 Day", desc: "Keep notifications for 1 day" },
  { days: 3, label: "3 Days", desc: "Keep notifications for 3 days" },
  { days: 7, label: "7 Days", desc: "Keep notifications for 7 days" },
  { days: 14, label: "14 Days", desc: "Keep notifications for 14 days" },
  {
    days: 30,
    label: "30 Days (Default)",
    desc: "Keep notifications for 30 days",
  },
];

const fmtAt = (a) =>
  a
    ? new Date(a).toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

export default function Notifications({ crm, openLead }) {
  const [tab, setTab] = useState("all");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState([]);
  const [delModal, setDelModal] = useState(null);
  const [gearOpen, setGearOpen] = useState(false);
  const [pickDays, setPickDays] = useState(30);
  const [ctxMenu, setCtxMenu] = useState(null);
  const dq = useDebounce(q, 200);

  const { data, isPending, refetch } = useQuery(
    {
      queryKey: ["notifications", "all"],
      queryFn: () => crm.api("/notifications?all=1"),
      refetchInterval: 15000,
    },
    crmCache,
  );

  const items = useMemo(
    () => (Array.isArray(data?.items) ? data.items : []),
    [data],
  );
  const retentionDays = data?.retentionDays || 30;
  const unreadCount = useMemo(
    () => items.filter((x) => !x.read).length,
    [items],
  );

  const filtered = useMemo(() => {
    const needle = dq.trim().toLowerCase();
    return items.filter((n) => {
      if (tab === "unread" && n.read) return false;
      if (tab === "payment" && n.kind !== "payment") return false;
      if (
        tab === "followup" &&
        n.kind !== "overdue" &&
        n.kind !== "today" &&
        n.kind !== "calendar"
      )
        return false;
      if (tab === "whatsapp" && n.kind !== "whatsapp" && n.kind !== "wa_msg")
        return false;
      if (tab === "gmail" && n.kind !== "gmail" && n.kind !== "gmail_msg")
        return false;
      if (
        needle &&
        !`${n.text || ""} ${n.kind || ""}`.toLowerCase().includes(needle)
      )
        return false;
      return true;
    });
  }, [items, tab, dq]);

  const pg = usePagination(filtered, 20);
  const pageIds = useMemo(
    () => pg.pagedItems.map((x) => x.id),
    [pg.pagedItems],
  );
  const allPageSelected =
    pageIds.length > 0 && pageIds.every((id) => selected.includes(id));

  const toggleSelectAllPage = () => {
    if (allPageSelected) {
      const s = new Set(pageIds);
      setSelected((prev) => prev.filter((id) => !s.has(id)));
    } else {
      setSelected((prev) => [...new Set([...prev, ...pageIds])]);
    }
  };

  const toggleOne = (id) => {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const markAllRead = async () => {
    setBusy(true);
    try {
      await crm.api("/notifications", { method: "POST", body: {} });
      toast.success("All notifications marked as read");
      await refetch();
    } catch (e) {
      toast.error(e.msg || "Failed to mark read");
    }
    setBusy(false);
  };

  const markOneRead = async (n) => {
    if (n.read) return;
    try {
      await crm.api("/notifications", {
        method: "POST",
        body: { action: "markRead", id: n.id },
      });
      await refetch();
    } catch {}
  };

  const markOneUnread = async (n) => {
    if (!n.read) return;
    try {
      await crm.api("/notifications", {
        method: "POST",
        body: { action: "markUnread", id: n.id },
      });
      toast.success("Marked as unread");
      await refetch();
    } catch (e) {
      toast.error(e.msg || "Failed to mark unread");
    }
  };

  const markSelected = async (unread) => {
    if (!selected.length) return;
    setBusy(true);
    try {
      await crm.api("/notifications", {
        method: "POST",
        body: { action: unread ? "markUnread" : "markRead", ids: selected },
      });
      toast.success(
        unread
          ? `${selected.length} notification(s) marked as unread`
          : `${selected.length} notification(s) marked as read`,
      );
      await refetch();
    } catch (e) {
      toast.error(e.msg || "Action failed");
    }
    setBusy(false);
  };

  const dismissOne = async (id) => {
    try {
      await crm.api("/notifications?id=" + encodeURIComponent(id), {
        method: "DELETE",
      });
      toast.success("Notification dismissed");
      await refetch();
    } catch (e) {
      toast.error(e.msg || "Failed to dismiss");
    }
  };

  const confirmDelete = async () => {
    if (!delModal) return;
    setBusy(true);
    try {
      if (delModal.mode === "all") {
        await crm.api("/notifications", {
          method: "POST",
          body: { action: "deleteAll" },
        });
        setSelected([]);
        toast.success("All notifications deleted permanently");
      } else {
        await crm.api("/notifications", {
          method: "POST",
          body: { action: "deleteSelected", ids: delModal.ids },
        });
        const removed = new Set(delModal.ids);
        setSelected((prev) => prev.filter((id) => !removed.has(id)));
        toast.success(
          `${delModal.ids.length} notification(s) deleted permanently`,
        );
      }
      setDelModal(null);
      await refetch();
    } catch (e) {
      toast.error(e.msg || "Failed to delete notifications");
    }
    setBusy(false);
  };

  const saveRetention = async () => {
    setBusy(true);
    try {
      const r = await crm.api("/notifications", {
        method: "POST",
        body: { action: "retention", days: pickDays },
      });
      const purgedMsg =
        r?.purged > 0 ? ` (${r.purged} older notification(s) deleted)` : "";
      toast.success(`Auto-delete set to ${pickDays} days${purgedMsg}`);
      setGearOpen(false);
      await refetch();
    } catch (e) {
      toast.error(e.msg || "Failed to save retention setting");
    }
    setBusy(false);
  };

  return (
    <>
      <PageHead title="Notifications" count={items.length}>
        <Btn i="refresh" onClick={() => refetch()}>
          Refresh
        </Btn>
        {selected.length > 0 ? (
          <>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => markSelected(false)}
            >
              <i className="ti ti-check me-1" />
              Mark as Read ({selected.length})
            </button>
            <button
              type="button"
              className="btn btn-outline-primary"
              disabled={busy}
              onClick={() => markSelected(true)}
            >
              <i className="ti ti-mail me-1" />
              Mark as Unread ({selected.length})
            </button>
            <button
              type="button"
              className="btn btn-outline-danger"
              disabled={busy}
              onClick={() => setDelModal({ mode: "selected", ids: selected })}
            >
              <i className="ti ti-trash me-1" />
              Delete Selected ({selected.length})
            </button>
          </>
        ) : (
          unreadCount > 0 && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={markAllRead}
            >
              <i className="ti ti-check me-1" />
              Mark all as read ({unreadCount})
            </button>
          )
        )}
        {items.length > 0 && (
          <button
            type="button"
            className="btn btn-outline-danger"
            disabled={busy}
            onClick={() => setDelModal({ mode: "all", count: items.length })}
          >
            <i className="ti ti-trash me-1" />
            Delete All
          </button>
        )}
        <button
          type="button"
          className="btn btn-outline-light shadow-sm"
          title={`Auto-delete settings (${retentionDays} days)`}
          aria-label="Auto-delete settings"
          onClick={() => {
            setPickDays(retentionDays);
            setGearOpen(true);
          }}
        >
          <i className="ti ti-settings fs-18" />
        </button>
      </PageHead>

      <div className="alert alert-light border d-flex align-items-center justify-content-between flex-wrap gap-2 py-2 mb-3">
        <span className="text-muted fs-13">
          <i className="ti ti-calendar-time me-1 text-primary" />
          Showing notifications from the last <b>{retentionDays} days</b>.
          Notifications older than {retentionDays} days are automatically
          deleted from the database.
        </span>
        <div className="d-flex align-items-center gap-2">
          <span className="badge badge-soft-primary">{unreadCount} Unread</span>
          <button
            type="button"
            className="btn btn-sm btn-outline-light text-dark py-0 px-2"
            onClick={() => {
              setPickDays(retentionDays);
              setGearOpen(true);
            }}
          >
            <i className="ti ti-settings me-1" />
            {retentionDays}d
          </button>
        </div>
      </div>

      <div className="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-3">
        <div className="d-flex flex-wrap gap-1">
          {TABS.map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              className={`btn btn-sm ${tab === k ? "btn-primary" : "btn-outline-light text-dark"}`}
              onClick={() => setTab(k)}
            >
              {lbl}
            </button>
          ))}
        </div>
        <div style={{ minWidth: 240, maxWidth: 340, flex: "1 1 240px" }}>
          <input
            type="search"
            className="form-control form-control-sm"
            placeholder="Search notifications…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </div>

      {isPending && !data ? (
        <PageSkeleton />
      ) : filtered.length ? (
        <div
          className="card mb-0 border shadow-sm"
          style={{ overflow: "hidden" }}
        >
          <div className="card-body p-0">
            <DataTable
              head={[
                <input
                  key="chk-all"
                  type="checkbox"
                  className="form-check-input"
                  aria-label="Select all on page"
                  checked={allPageSelected}
                  onChange={toggleSelectAllPage}
                />,
                "Type",
                "Notification",
                "Status",
                "Time",
                "Action",
              ]}
            >
              {pg.pagedItems.map((n) => {
                const km = KIND_META[n.kind] || {
                  label: n.kind || "Alert",
                  icon: "bell",
                  color: "#475569",
                  bg: "#f1f5f9",
                };
                const isSel = selected.includes(n.id);
                return (
                  <Tr
                    key={n.id}
                    onClick={() => {
                      markOneRead(n);
                      if (n.leadId) openLead?.(n.leadId);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setCtxMenu({
                        x: e.clientX,
                        y: e.clientY,
                        items: [
                          ...(n.leadId
                            ? [
                                {
                                  icon: "user",
                                  label: "Open Lead Detail",
                                  onClick: () => {
                                    markOneRead(n);
                                    openLead?.(n.leadId);
                                  },
                                },
                              ]
                            : []),
                          !n.read
                            ? {
                                icon: "check",
                                label: "Mark as Read",
                                onClick: () => markOneRead(n),
                              }
                            : {
                                icon: "mail",
                                label: "Mark as Unread",
                                onClick: () => markOneUnread(n),
                              },
                          ...(n.kind !== "dismissed"
                            ? [
                                {
                                  icon: "bell-check",
                                  label: "Dismiss from Bell",
                                  onClick: () => dismissOne(n.id),
                                },
                              ]
                            : []),
                          {
                            icon: "trash",
                            label: "Delete Forever",
                            danger: true,
                            onClick: () =>
                              setDelModal({ mode: "selected", ids: [n.id] }),
                          },
                        ],
                      });
                    }}
                  >
                    <Td>
                      <input
                        type="checkbox"
                        className="form-check-input"
                        aria-label={`Select notification ${n.id}`}
                        checked={isSel}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggleOne(n.id)}
                      />
                    </Td>
                    <Td>
                      <span
                        className="badge d-inline-flex align-items-center gap-1"
                        style={{
                          background: km.bg,
                          color: km.color,
                          fontWeight: 600,
                        }}
                      >
                        <i className={`ti ti-${km.icon}`} />
                        {km.label}
                      </span>
                    </Td>
                    <Td wrap>
                      <div className="d-flex align-items-center gap-2">
                        {!n.read && (
                          <span
                            title="Unread"
                            style={{
                              width: 8,
                              height: 8,
                              borderRadius: "50%",
                              background: "#e41f07",
                              flexShrink: 0,
                            }}
                          />
                        )}
                        <span
                          className={
                            n.read ? "text-muted" : "fw-semibold text-dark"
                          }
                        >
                          {n.text}
                        </span>
                      </div>
                    </Td>
                    <Td>
                      <span
                        className={`badge ${n.read ? "badge-soft-secondary" : "badge-soft-danger"}`}
                      >
                        {n.read ? "Read" : "Unread"}
                      </span>
                    </Td>
                    <Td>
                      <small className="text-muted">{fmtAt(n.at)}</small>
                    </Td>
                    <Td>
                      <div className="d-flex align-items-center justify-content-end gap-2">
                        {n.leadId && (
                          <button
                            type="button"
                            onMouseEnter={preloadLeadDetail}
                            onTouchStart={preloadLeadDetail}
                            onClick={(e) => {
                              e.stopPropagation();
                              markOneRead(n);
                              openLead?.(n.leadId);
                            }}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                              padding: "4px 10px",
                              borderRadius: 8,
                              border: "1px solid #bfdbfe",
                              background: "#eff6ff",
                              color: "#1d4ed8",
                              fontSize: 12,
                              fontWeight: 600,
                              cursor: "pointer",
                              whiteSpace: "nowrap",
                            }}
                          >
                            <i
                              className="ti ti-arrow-right"
                              style={{ fontSize: 13 }}
                            />
                            <span>Open Lead</span>
                          </button>
                        )}
                        <button
                          type="button"
                          title={n.read ? "Mark as unread" : "Mark as read"}
                          aria-label={
                            n.read ? "Mark as unread" : "Mark as read"
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            if (n.read) markOneUnread(n);
                            else markOneRead(n);
                          }}
                          style={{
                            width: 30,
                            height: 30,
                            borderRadius: 8,
                            border: n.read
                              ? "1px solid #e2e8f0"
                              : "1px solid #bbf7d0",
                            background: n.read ? "#ffffff" : "#f0fdf4",
                            color: n.read ? "#475569" : "#16a34a",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            cursor: "pointer",
                            flexShrink: 0,
                          }}
                        >
                          <i
                            className={`ti ti-${n.read ? "mail" : "check"}`}
                            style={{ fontSize: 15 }}
                          />
                        </button>
                        <button
                          type="button"
                          title="Delete notification"
                          aria-label="Delete notification"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDelModal({ mode: "selected", ids: [n.id] });
                          }}
                          style={{
                            width: 30,
                            height: 30,
                            borderRadius: 8,
                            border: "1px solid #fecaca",
                            background: "#fef2f2",
                            color: "#dc2626",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            cursor: "pointer",
                            flexShrink: 0,
                          }}
                        >
                          <i className="ti ti-trash" style={{ fontSize: 15 }} />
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
          </div>
        </div>
      ) : (
        <div className="card">
          <Empty
            t={`No notifications found in the last ${retentionDays} days.`}
          />
        </div>
      )}

      {delModal && (
        <Modal
          title={
            delModal.mode === "all"
              ? "Delete All Notifications"
              : "Delete Selected Notifications"
          }
          onClose={() => !busy && setDelModal(null)}
        >
          <div className="d-flex align-items-start gap-3 mb-3">
            <span className="avatar rounded-circle bg-soft-danger flex-shrink-0">
              <span className="avatar-title text-danger">
                <i className="ti ti-trash fs-20" />
              </span>
            </span>
            <div>
              <div className="fw-semibold text-dark mb-1">
                {delModal.mode === "all"
                  ? `Permanently delete all ${delModal.count} notifications?`
                  : `Permanently delete ${delModal.ids.length} selected notification(s)?`}
              </div>
              <small className="text-muted">
                They will be removed from the database permanently and cannot be
                restored.
              </small>
            </div>
          </div>
          <div className="d-flex justify-content-end gap-2">
            <Btn onClick={() => !busy && setDelModal(null)}>Cancel</Btn>
            <button
              type="button"
              className="btn btn-danger"
              disabled={busy}
              onClick={confirmDelete}
            >
              {busy ? "Deleting…" : "Delete Forever"}
            </button>
          </div>
        </Modal>
      )}

      {gearOpen && (
        <Modal
          title="Notification Auto-Delete Settings"
          onClose={() => !busy && setGearOpen(false)}
        >
          <p className="text-muted fs-13 mb-3">
            Choose how long notifications are kept in the database before
            automatic deletion. Saving a shorter period immediately deletes
            older notifications.
          </p>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 10,
              marginBottom: 18,
            }}
          >
            {RETENTION_OPTIONS.map((opt) => {
              const active = pickDays === opt.days;
              return (
                <label
                  key={opt.days}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    width: "100%",
                    padding: "12px 14px",
                    borderRadius: 10,
                    cursor: "pointer",
                    background: active ? "#fef2f2" : "#ffffff",
                    border: active
                      ? "1.5px solid #e41f07"
                      : "1px solid #e2e8f0",
                    boxShadow: active
                      ? "0 2px 8px rgba(228,31,7,0.08)"
                      : "none",
                    transition: "all .15s ease",
                    margin: 0,
                  }}
                >
                  <span
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 12,
                      minWidth: 0,
                    }}
                  >
                    <input
                      type="radio"
                      name="notifRetention"
                      className="form-check-input mt-0 flex-shrink-0"
                      checked={active}
                      onChange={() => setPickDays(opt.days)}
                    />
                    <span
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 8,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                        background: active ? "#e41f07" : "#f1f5f9",
                        color: active ? "#ffffff" : "#475569",
                        fontSize: 16,
                      }}
                    >
                      <i className="ti ti-calendar-time" />
                    </span>
                    <span>
                      <div
                        className="fw-semibold text-dark"
                        style={{ fontSize: 14 }}
                      >
                        {opt.label}
                      </div>
                      <small className="text-muted">{opt.desc}</small>
                    </span>
                  </span>
                  {active && (
                    <span
                      className="badge rounded-pill flex-shrink-0"
                      style={{
                        background: "#fee2e2",
                        color: "#dc2626",
                        fontSize: 11,
                        fontWeight: 600,
                        padding: "4px 10px",
                      }}
                    >
                      Active
                    </span>
                  )}
                </label>
              );
            })}
          </div>
          <div className="d-flex justify-content-end gap-2">
            <Btn onClick={() => !busy && setGearOpen(false)}>Cancel</Btn>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={saveRetention}
            >
              {busy ? "Saving…" : "Save & Apply"}
            </button>
          </div>
        </Modal>
      )}
      <RowContextMenu menu={ctxMenu} onClose={() => setCtxMenu(null)} />
    </>
  );
}
