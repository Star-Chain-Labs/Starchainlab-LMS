'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { crmCache } from '../lib/waCache';
import { inr } from '../lib/store';
import { playNote } from '../lib/sound';
import { toast } from '../lib/toast';
import { usePagination } from '../lib/hooks';
import { DataTable, Tr, Td, Lnk, Modal, Empty, PaginationBar, Btn } from './ui';
import { buildShotSrc } from './PaymentDetailModal';

export default function PaymentVerifications({ crm, openLead, leadId = '', compact = false }) {
  const isAdmin = String(crm?.me?.role || '').toLowerCase() === 'admin';
  const qKey = ['paymentRequests', leadId || 'all'];
  const { data, isPending, refetch } = useQuery({
    queryKey: qKey,
    queryFn: () => crm.api('/payments/requests' + (leadId ? `?leadId=${encodeURIComponent(leadId)}` : '')),
  }, crmCache);
  const requests = Array.isArray(data?.requests) ? data.requests : [];
  const [viewReq, setViewReq] = useState(null);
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
      <div className="card mt-3 mb-0">
        <div className="card-header d-flex justify-content-between align-items-center gap-2 flex-wrap">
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
                    <Tr key={r.id}>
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

      {viewReq && (
        <Modal title={`Payment Screenshot — ${viewReq.lead?.name || viewReq.payerName || 'Client'}`} wide onClose={() => setViewReq(null)}>
          <div className="row g-3">
            <div className="col-12 col-md-6 text-center">
              {buildShotSrc(viewReq) ? (
                <img src={buildShotSrc(viewReq)} alt="Payment Screenshot" className="img-fluid rounded border shadow-sm" style={{ maxHeight: 420, objectFit: 'contain' }} />
              ) : (
                <div className="p-4 border rounded text-muted">Local preview unavailable</div>
              )}
              {viewReq.driveUrl && (
                <div className="mt-2">
                  <a href={viewReq.driveUrl} target="_blank" rel="noopener noreferrer" className="btn btn-sm btn-outline-primary">
                    <i className="ti ti-external-link me-1" />Open in Google Drive (payment folder)
                  </a>
                </div>
              )}
            </div>
            <div className="col-12 col-md-6">
              <div className="p-3 rounded bg-light border mb-3">
                <h6 className="fw-bold mb-2">AI Scanned Details</h6>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
                  <div>Status: <span className={`badge badge-soft-${badge(viewReq.status)}`}>{viewReq.status}</span></div>
                  <div>Amount: <b>{inr(viewReq.amount)}</b></div>
                  <div>UTR / Ref No.: <b>{viewReq.utr || 'Not detected'}</b></div>
                  <div>Paid To Our UPI: {viewReq.scan?.paidToUs === true ? <b className="text-success">Yes (Verified)</b> : viewReq.scan?.paidToUs === false ? <b className="text-danger">No (Mismatch!)</b> : <span className="text-muted">Not shown</span>}</div>
                  {viewReq.scan?.payeeName && <div>Payee Name: <b>{viewReq.scan.payeeName}</b></div>}
                  {viewReq.scan?.payeeUpi && <div>Payee UPI: <b>{viewReq.scan.payeeUpi}</b></div>}
                  {viewReq.scan?.payerName && <div>Payer: <b>{viewReq.scan.payerName}</b> {viewReq.scan?.payerUpi ? `(${viewReq.scan.payerUpi})` : ''}</div>}
                  {viewReq.scan?.app && <div>App: <b>{viewReq.scan.app}</b></div>}
                  {viewReq.scan?.txDate && <div>Tx Date/Time: <b>{viewReq.scan.txDate}</b></div>}
                  {viewReq.payerEmail && <div>Customer Email: <b>{viewReq.payerEmail}</b></div>}
                  {viewReq.scan?.summary && <div className="mt-1 text-muted"><i>{viewReq.scan.summary}</i></div>}
                </div>
              </div>
              {viewReq.status === 'Pending' && isAdmin && (
                <div className="d-flex gap-2 flex-wrap">
                  <button type="button" className="btn btn-success flex-grow-1" disabled={busyId === viewReq.id} onClick={() => act(viewReq, 'approve')}>
                    {busyId === viewReq.id ? 'Approving…' : 'Approve & Send Invoice'}
                  </button>
                  <button type="button" className="btn btn-outline-danger" disabled={busyId === viewReq.id} onClick={() => act(viewReq, 'reject')}>
                    Reject
                  </button>
                </div>
              )}
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
