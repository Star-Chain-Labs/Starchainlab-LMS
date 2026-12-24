'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { crmCache } from '../lib/waCache';
import { inr } from '../lib/store';
import { playNote } from '../lib/sound';
import { toast } from '../lib/toast';
import { usePagination } from '../lib/hooks';
import { DataTable, Tr, Td, Lnk, Empty, PaginationBar, Btn, RowContextMenu } from './ui';
import PaymentDetailModal from './PaymentDetailModal';

export default function PaymentVerifications({ crm, openLead, leadId = '', compact = false }) {
  const isAdmin = String(crm?.me?.role || '').toLowerCase() === 'admin';
  const qKey = ['paymentRequests', leadId || 'all'];
  const { data, isPending, refetch } = useQuery({
    queryKey: qKey,
    queryFn: () => crm.api('/payments/requests' + (leadId ? `?leadId=${encodeURIComponent(leadId)}` : '')),
  }, crmCache);
  const requests = Array.isArray(data?.requests) ? data.requests : [];
  const [viewReq, setViewReq] = useState(null);
  const [ctxMenu, setCtxMenu] = useState(null);
  const [busyId, setBusyId] = useState('');
  const pg = usePagination(requests, compact ? 5 : 15);

  const act = async (req, action) => {
    let reason = '';
    if (action === 'reject') {
      reason = window.prompt('Reason for rejecting this payment?', 'Payment not received / invalid UTR');
      if (reason === null) return;
    }
    setBusyId(req.id);
    try {
      const r = await crm.api('/payments/requests', { method: 'POST', body: { action, id: req.id, reason } });
      playNote();
      toast.success(action === 'approve'
        ? `Payment approved! Invoice${r.emailedTo ? ` emailed to ${r.emailedTo}` : ' marked Paid'}.`
        : 'Payment request rejected');
      setViewReq(null);
      await refetch();
      crmCache.invalidateQueries({ queryKey: ['paymentRequests'] });
      crm.refresh?.();
    } catch (e) {
      toast.error(e.msg || 'Action failed');
    }
    setBusyId('');
  };

  const badge = (st) => st === 'Approved' ? 'success' : st === 'Rejected' ? 'danger' : 'warning';

  if (compact && !isPending && !requests.length) return null;

  return (
    <>
      <div className="card mb-0 border shadow-sm" style={{ overflow: 'hidden' }}>
        <div className="card-header d-flex justify-content-between align-items-center gap-2 flex-wrap" style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
          <h5 className="mb-0">
            Payment Verifications ({requests.length})
            {requests.filter(r => r.status === 'Pending').length > 0 && (
              <span className="badge bg-warning text-dark ms-2">{requests.filter(r => r.status === 'Pending').length} Pending</span>
            )}
          </h5>
          <Btn i="refresh" onClick={() => refetch()}>Refresh</Btn>
        </div>
        <div className="card-body p-0">
          {isPending && !requests.length ? (
            <div className="p-4 text-center text-muted">Loading payment verifications…</div>
          ) : !requests.length ? (
            <Empty t="No payment screenshots submitted yet." />
          ) : (
            <>
              <DataTable head={leadId ? ['Doc & Amount', 'UTR & AI Scan', 'Screenshot', 'Status', 'Action'] : ['Lead', 'Doc & Amount', 'UTR & AI Scan', 'Screenshot', 'Status', 'Action']}>
                {pg.pagedItems.map((r) => {
                  const s = r.scan || {};
                  return (
                    <Tr
                      key={r.id}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setCtxMenu({
                          x: e.clientX,
                          y: e.clientY,
                          items: [
                            { icon: 'photo', label: 'View Screenshot & Details', onClick: () => setViewReq(r) },
                            ...(openLead && r.leadId ? [{ icon: 'user', label: 'Open Lead Detail', onClick: () => openLead(r.leadId) }] : []),
                            ...(r.status === 'Pending' && isAdmin ? [
                              { icon: 'check', label: 'Approve & Send Invoice', onClick: () => act(r, 'approve') },
                              { icon: 'x', label: 'Reject Payment', danger: true, onClick: () => act(r, 'reject') },
                            ] : []),
                          ],
                        });
                      }}
                    >
                      {!leadId && (
                        <Td>
                          <Lnk onClick={() => openLead?.(r.leadId)}>{r.lead?.name || r.payerName || '?'}</Lnk>
                          {r.payerEmail && <small className="d-block text-muted">{r.payerEmail}</small>}
                        </Td>
                      )}
                      <Td>
                        <b>{inr(r.amount)}</b>
                        <small className="d-block text-muted">{r.document?.type || 'Doc'} #{r.documentId}</small>
                      </Td>
                      <Td>
                        <div className="fw-semibold">{r.utr ? `UTR: ${r.utr}` : 'UTR not detected'}</div>
                        <div className="d-flex gap-1 flex-wrap mt-1">
                          {s.app && <span className="badge badge-soft-info">{s.app}</span>}
                          {s.paidToUs === true && <span className="badge badge-soft-success">Our UPI Verified</span>}
                          {s.paidToUs === false && <span className="badge badge-soft-danger">UPI Mismatch</span>}
                        </div>
                        {s.payeeUpi && <small className="d-block text-muted">To: {s.payeeUpi}</small>}
                      </Td>
                      <Td>
                        <div className="d-flex gap-2 flex-wrap align-items-center">
                          <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => setViewReq(r)}>
                            <i className="ti ti-photo me-1" />View Screenshot
                          </button>
                          {r.driveUrl && (
                            <a href={r.driveUrl} target="_blank" rel="noopener noreferrer" className="btn btn-sm btn-outline-secondary">
                              <i className="ti ti-brand-google-drive me-1" />Drive
                            </a>
                          )}
                        </div>
                      </Td>
                      <Td>
                        <span className={`badge badge-soft-${badge(r.status)}`}>{r.status}</span>
                        <small className="d-block text-muted">{new Date(r.createdAt).toLocaleString('en-IN')}</small>
                      </Td>
                      <Td>
                        {r.status === 'Pending' && isAdmin ? (
                          <div className="d-flex gap-1 flex-wrap">
                            <button type="button" className="btn btn-sm btn-success" disabled={busyId === r.id} onClick={() => act(r, 'approve')}>
                              {busyId === r.id ? 'Approving…' : 'Approve & Send Invoice'}
                            </button>
                            <button type="button" className="btn btn-sm btn-outline-danger" disabled={busyId === r.id} onClick={() => act(r, 'reject')}>
                              Reject
                            </button>
                          </div>
                        ) : (
                          <small className="text-muted">{r.reviewedBy ? `By ${r.reviewedBy}` : (r.status === 'Pending' ? 'Admin approval needed' : '-')}</small>
                        )}
                      </Td>
                    </Tr>
                  );
                })}
              </DataTable>
              <PaginationBar page={pg.page} totalPages={pg.totalPages} total={pg.total} pageSize={pg.pageSize} onPage={pg.setPage} onPageSize={pg.setPageSize} />
            </>
          )}
        </div>
      </div>

      <RowContextMenu menu={ctxMenu} onClose={() => setCtxMenu(null)} />
      <PaymentDetailModal
        detail={viewReq ? { lead: viewReq.lead, req: viewReq, status: viewReq.status, utr: viewReq.utr, amount: viewReq.amount } : null}
        onClose={() => setViewReq(null)}
        onOpenLead={openLead}
        busy={!!viewReq && busyId === viewReq.id}
        onApprove={isAdmin && viewReq?.status === 'Pending' ? () => act(viewReq, 'approve') : undefined}
        onReject={isAdmin && viewReq?.status === 'Pending' ? () => act(viewReq, 'reject') : undefined}
      />
    </>
  );
}
