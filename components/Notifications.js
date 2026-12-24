'use client';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { crmCache } from '../lib/waCache';
import { useDebounce, usePagination } from '../lib/hooks';
import { preloadLeadDetail } from '../lib/preload';
import { toast } from '../lib/toast';
import { PageHead, PageSkeleton, Empty, DataTable, Tr, Td, PaginationBar, Btn } from './ui';

const KIND_META = {
  payment: { label: 'Payment', icon: 'report-money', color: '#16a34a', bg: '#dcfce7' },
  overdue: { label: 'Overdue', icon: 'alert-triangle', color: '#dc2626', bg: '#fee2e2' },
  today: { label: 'Follow-up', icon: 'calendar-time', color: '#0284c7', bg: '#e0f2fe' },
  whatsapp: { label: 'WhatsApp', icon: 'brand-whatsapp', color: '#16a34a', bg: '#dcfce7' },
  gmail: { label: 'Gmail', icon: 'mail', color: '#d97706', bg: '#fef3c7' },
  dismissed: { label: 'Dismissed', icon: 'bell-off', color: '#64748b', bg: '#f1f5f9' },
};

const TABS = [
  ['all', 'All'],
  ['unread', 'Unread'],
  ['payment', 'Payments'],
  ['followup', 'Follow-ups'],
  ['whatsapp', 'WhatsApp'],
  ['gmail', 'Gmail'],
];

const fmtAt = (a) => (a ? new Date(a).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

export default function Notifications({ crm, openLead }) {
  const [tab, setTab] = useState('all');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const dq = useDebounce(q, 200);

  const { data, isPending, refetch } = useQuery({
    queryKey: ['notifications', 'all'],
    queryFn: () => crm.api('/notifications?all=1'),
    refetchInterval: 15000,
  }, crmCache);

  const items = useMemo(() => (Array.isArray(data?.items) ? data.items : []), [data]);
  const unreadCount = useMemo(() => items.filter((x) => !x.read).length, [items]);

  const filtered = useMemo(() => {
    const needle = dq.trim().toLowerCase();
    return items.filter((n) => {
      if (tab === 'unread' && n.read) return false;
      if (tab === 'payment' && n.kind !== 'payment') return false;
      if (tab === 'followup' && n.kind !== 'overdue' && n.kind !== 'today') return false;
      if (tab === 'whatsapp' && n.kind !== 'whatsapp') return false;
      if (tab === 'gmail' && n.kind !== 'gmail') return false;
      if (needle && !`${n.text || ''} ${n.kind || ''}`.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [items, tab, dq]);

  const pg = usePagination(filtered, 20);

  const markAllRead = async () => {
    setBusy(true);
    try {
      await crm.api('/notifications', { method: 'POST', body: {} });
      toast.success('All notifications marked as read');
      await refetch();
    } catch (e) {
      toast.error(e.msg || 'Failed to mark read');
    }
    setBusy(false);
  };

  const markOneRead = async (n) => {
    if (n.read) return;
    try {
      await crm.api('/notifications', { method: 'POST', body: { id: n.id } });
      await refetch();
    } catch {}
  };

  const dismissOne = async (id) => {
    try {
      await crm.api('/notifications?id=' + encodeURIComponent(id), { method: 'DELETE' });
      toast.success('Notification dismissed');
      await refetch();
    } catch (e) {
      toast.error(e.msg || 'Failed to dismiss');
    }
  };

  return (
    <>
      <PageHead title="Notifications" count={items.length}>
        <Btn i="refresh" onClick={() => refetch()}>Refresh</Btn>
        {unreadCount > 0 && (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={markAllRead}>
            <i className="ti ti-checks me-1" />Mark all read ({unreadCount})
          </button>
        )}
      </PageHead>

      <div className="alert alert-light border d-flex align-items-center justify-content-between flex-wrap gap-2 py-2 mb-3">
        <span className="text-muted fs-13">
          <i className="ti ti-clock-hour-4 me-1 text-primary" />
          Showing all notifications from the last <b>30 days</b>. Notifications older than 30 days are automatically deleted from the database.
        </span>
        <span className="badge badge-soft-primary">{unreadCount} Unread</span>
      </div>

      <div className="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-3">
        <div className="d-flex flex-wrap gap-1">
          {TABS.map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              className={`btn btn-sm ${tab === k ? 'btn-primary' : 'btn-outline-light text-dark'}`}
              onClick={() => setTab(k)}
            >
              {lbl}
            </button>
          ))}
        </div>
        <div style={{ minWidth: 240, maxWidth: 340, flex: '1 1 240px' }}>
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
        <div className="card mb-0 border shadow-sm" style={{ overflow: 'hidden' }}>
          <div className="card-body p-0">
            <DataTable head={['Type', 'Notification', 'Status', 'Time', 'Action']}>
              {pg.pagedItems.map((n) => {
                const km = KIND_META[n.kind] || { label: n.kind || 'Alert', icon: 'bell', color: '#475569', bg: '#f1f5f9' };
                return (
                  <Tr
                    key={n.id}
                    onClick={() => {
                      markOneRead(n);
                      if (n.leadId) openLead?.(n.leadId);
                    }}
                  >
                    <Td>
                      <span
                        className="badge d-inline-flex align-items-center gap-1"
                        style={{ background: km.bg, color: km.color, fontWeight: 600 }}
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
                            style={{ width: 8, height: 8, borderRadius: '50%', background: '#e41f07', flexShrink: 0 }}
                          />
                        )}
                        <span className={n.read ? 'text-muted' : 'fw-semibold text-dark'}>{n.text}</span>
                      </div>
                    </Td>
                    <Td>
                      <span className={`badge ${n.read ? 'badge-soft-secondary' : 'badge-soft-danger'}`}>
                        {n.read ? 'Read' : 'Unread'}
                      </span>
                    </Td>
                    <Td>
                      <small className="text-muted">{fmtAt(n.at)}</small>
                    </Td>
                    <Td>
                      <div className="d-flex align-items-center gap-1">
                        {n.leadId && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-primary"
                            onMouseEnter={preloadLeadDetail}
                            onTouchStart={preloadLeadDetail}
                            onClick={(e) => {
                              e.stopPropagation();
                              markOneRead(n);
                              openLead?.(n.leadId);
                            }}
                          >
                            Open Lead
                          </button>
                        )}
                        {!n.read && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-light shadow-sm"
                            title="Mark as read"
                            onClick={(e) => {
                              e.stopPropagation();
                              markOneRead(n);
                            }}
                          >
                            <i className="ti ti-check" />
                          </button>
                        )}
                        {n.kind !== 'dismissed' && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-light text-danger shadow-sm"
                            title="Dismiss from Bell"
                            onClick={(e) => {
                              e.stopPropagation();
                              dismissOne(n.id);
                            }}
                          >
                            <i className="ti ti-x" />
                          </button>
                        )}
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
          <Empty t="No notifications found in the last 30 days." />
        </div>
      )}
    </>
  );
}
