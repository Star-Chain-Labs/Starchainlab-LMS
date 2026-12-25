'use client';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { crmCache } from '../lib/waCache';
import { useDebounce, usePagination } from '../lib/hooks';
import { startCrmDrag, clearCrmDrag } from '../lib/drag';
import { toast } from '../lib/toast';
import { PageHead, PageSkeleton, Empty, DataTable, Tr, Td, PaginationBar, Btn, Field, SearchableLeadSelect, fmtPhone } from './ui';
import PaymentLinkShareModal from './PaymentLinkShareModal';

const inrPaise = (p) => '₹' + (Number(p || 0) / 100).toLocaleString('en-IN', { minimumFractionDigits: Number(p || 0) % 100 ? 2 : 0, maximumFractionDigits: 2 });
const fmtDt = (a) => (a ? new Date(a).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

const STATUS_STYLE = {
  PAID: { label: 'Success / Paid', bg: '#dcfce7', color: '#16a34a' },
  SUCCESS: { label: 'Success / Paid', bg: '#dcfce7', color: '#16a34a' },
  PENDING: { label: 'Pending', bg: '#fef3c7', color: '#d97706' },
  FAILED: { label: 'Failed', bg: '#fee2e2', color: '#dc2626' },
  AMOUNT_MISMATCH: { label: 'Amount Mismatch', bg: '#fee2e2', color: '#b91c1c' },
};

export default function UpiPayments({ crm }) {
  const [selectedLeadId, setSelectedLeadId] = useState('');
  const [studentName, setStudentName] = useState('');
  const [phone, setPhone] = useState('');
  const [amount, setAmount] = useState('');
  const [course, setCourse] = useState('');
  const [busy, setBusy] = useState(false);
  const [recheckId, setRecheckId] = useState('');
  const [err, setErr] = useState('');
  const [createdLink, setCreatedLink] = useState(null);
  const [shareLink, setShareLink] = useState(null);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const dq = useDebounce(q, 200);

  const leads = useMemo(() => crm?.leads || [], [crm]);

  const { data, isPending, refetch } = useQuery({
    queryKey: ['upi', 'links'],
    queryFn: () => crm.api('/upi/links'),
    refetchInterval: 10000,
  }, crmCache);

  const links = useMemo(() => (Array.isArray(data?.links) ? data.links : []), [data]);

  const stats = useMemo(() => {
    let paidAmt = 0;
    let paidCount = 0;
    let pendingCount = 0;
    let flaggedCount = 0;
    for (const l of links) {
      if (l.linkStatus === 'PAID') {
        paidAmt += Number(l.amountPaise || 0);
        paidCount++;
      } else {
        pendingCount++;
      }
      if (l.needsRefundReview || l.amountMismatchFlag) flaggedCount++;
    }
    return { paidAmt, paidCount, pendingCount, flaggedCount };
  }, [links]);

  const filtered = useMemo(() => {
    const needle = dq.trim().toLowerCase();
    return links.filter((l) => {
      if (statusFilter === 'paid' && l.linkStatus !== 'PAID') return false;
      if (statusFilter === 'pending' && l.linkStatus === 'PAID') return false;
      if (statusFilter === 'flagged' && !l.needsRefundReview && !l.amountMismatchFlag) return false;
      if (needle && !`${l.studentName} ${l.phone} ${l.course} ${l.transactionId} ${l.latestOrderId}`.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [links, statusFilter, dq]);

  const pg = usePagination(filtered, 20);

  const onPickLead = (id) => {
    setSelectedLeadId(id);
    const l = leads.find((x) => x.id === id);
    if (!l) return;
    setStudentName(l.name || '');
    setPhone(String(l.phone || '').replace(/\D/g, '').slice(-10));
    const paid = (crm?.payments || []).filter((p) => p.leadId === l.id).reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const total = Number(l.value) || 0;
    const due = total > 0 ? Math.max(0, total - paid) : 0;
    if (due > 0) setAmount(String(due));
    else if (total > 0) setAmount(String(total));
    if (!course.trim()) setCourse(l.source ? `${l.source} Service` : 'CRM Service');
  };

  const dragLink = (e, l) => {
    startCrmDrag(e, {
      type: 'payment_link',
      name: `${l.studentName} (${inrPaise(l.amountPaise)})`,
      phone: l.phone,
      meta: {
        payUrl: l.payUrl,
        amountPaise: l.amountPaise,
        course: l.course,
        studentName: l.studentName,
        token: l.token,
      },
    });
  };

  const createLink = async (e) => {
    e.preventDefault();
    const nm = studentName.trim();
    const ph = phone.replace(/\D/g, '').slice(-10);
    const crs = course.trim();
    const amt = Number(amount);
    if (!nm) return setErr('Enter client / lead name');
    if (ph.length !== 10) return setErr('Enter a valid 10-digit phone number');
    if (!crs) return setErr('Enter service / project purpose');
    if (!Number.isFinite(amt) || amt < 1) return setErr('Enter a valid amount (minimum ₹1)');

    setBusy(true);
    setErr('');
    try {
      const r = await crm.api('/upi/links', {
        method: 'POST',
        body: { studentName: nm, phone: ph, amount: amt, course: crs },
      });
      toast.success('UPI payment link created');
      setCreatedLink(r?.link || null);
      setSelectedLeadId('');
      setStudentName('');
      setPhone('');
      setAmount('');
      setCourse('');
      if (r?.link?.payUrl && navigator.clipboard) {
        navigator.clipboard.writeText(r.link.payUrl).catch(() => {});
      }
      await refetch();
    } catch (ex) {
      const msg = ex?.msg || 'Failed to create payment link';
      setErr(msg);
      toast.error(msg);
    }
    setBusy(false);
  };

  const copyLink = async (payUrl) => {
    try {
      await navigator.clipboard.writeText(payUrl);
      toast.success('Payment link copied');
    } catch {
      toast.error('Unable to copy link');
    }
  };

  const recheckOrder = async (orderId) => {
    if (!orderId) return;
    setRecheckId(orderId);
    try {
      const r = await crm.api('/upi/links', { method: 'POST', body: { action: 'recheck', orderId } });
      const st = r?.result?.status || 'checked';
      toast.success(`Recheck complete: ${st}`);
      await refetch();
    } catch (ex) {
      toast.error(ex?.msg || 'Recheck failed');
    }
    setRecheckId('');
  };

  return (
    <>
      <PageHead title="Payments" count={links.length}>
        <Btn i="refresh" onClick={() => refetch()}>Refresh</Btn>
      </PageHead>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14, marginBottom: 18 }}>
        <div className="card mb-0 border shadow-sm">
          <div className="card-body py-3">
            <small className="text-muted d-block">Collected (PhonePe V2)</small>
            <h4 className="mb-0 mt-1 text-success">{inrPaise(stats.paidAmt)}</h4>
          </div>
        </div>
        <div className="card mb-0 border shadow-sm">
          <div className="card-body py-3">
            <small className="text-muted d-block">Paid Links</small>
            <h4 className="mb-0 mt-1">{stats.paidCount}</h4>
          </div>
        </div>
        <div className="card mb-0 border shadow-sm">
          <div className="card-body py-3">
            <small className="text-muted d-block">Pending Links</small>
            <h4 className="mb-0 mt-1 text-warning">{stats.pendingCount}</h4>
          </div>
        </div>
        <div className="card mb-0 border shadow-sm">
          <div className="card-body py-3">
            <small className="text-muted d-block">Flagged (Refund / Mismatch)</small>
            <h4 className={`mb-0 mt-1 ${stats.flaggedCount ? 'text-danger' : ''}`}>{stats.flaggedCount}</h4>
          </div>
        </div>
      </div>

      <div className="card mb-3 border shadow-sm">
        <div className="card-header d-flex align-items-center justify-content-between flex-wrap gap-2" style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
          <h5 className="mb-0">Create UPI Payment Link</h5>
          <small className="text-muted">Tip: Drag any created link to <b>WhatsApp Web</b> in the sidebar to send to any lead.</small>
        </div>
        <form className="card-body" onSubmit={createLink}>
          <div className="mb-3" style={{ maxWidth: 420 }}>
            <Field l="Select Existing Lead (Optional — auto-fills details)">
              <SearchableLeadSelect leads={leads} value={selectedLeadId} onChange={onPickLead} />
            </Field>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
            <Field l="Client / Lead Name *">
              <input className="form-control" placeholder="e.g. Rahul Sharma" value={studentName} onChange={(e) => setStudentName(e.target.value)} />
            </Field>
            <Field l="Phone (10-digit) *">
              <input className="form-control" inputMode="tel" placeholder="9876543210" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </Field>
            <Field l="Amount (INR) *">
              <input className="form-control" type="number" min="1" step="0.01" placeholder="e.g. 4999" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <Field l="Service / Project / Purpose *">
              <input className="form-control" placeholder="e.g. Website Development / CRM Plan" value={course} onChange={(e) => setCourse(e.target.value)} />
            </Field>
          </div>
          {err && <p className="text-danger fw-medium mb-2">{err}</p>}
          <div className="d-flex align-items-center justify-content-between flex-wrap gap-2">
            <small className="text-muted">Amount is locked server-side in paise. Successful payment auto-updates matching lead to Won.</small>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              <i className="ti ti-plus me-1" />{busy ? 'Creating…' : 'Create Payment Link'}
            </button>
          </div>
        </form>
      </div>

      {createdLink && (
        <div
          className="card mb-3 border shadow-sm"
          draggable
          onDragStart={(e) => dragLink(e, createdLink)}
          onDragEnd={clearCrmDrag}
          style={{ background: '#f0fdf4', borderColor: '#bbf7d0', cursor: 'grab' }}
        >
          <div className="card-body py-3 d-flex align-items-center justify-content-between flex-wrap gap-2">
            <div className="min-width-0">
              <div className="fw-bold text-success d-flex align-items-center gap-1">
                <i className="ti ti-circle-check" />
                <span>Payment Link Ready — {createdLink.studentName} ({inrPaise(createdLink.amountPaise)})</span>
              </div>
              <small className="text-muted d-block text-truncate">{createdLink.payUrl}</small>
            </div>
            <div className="d-flex align-items-center gap-2 flex-wrap">
              <button type="button" className="btn btn-sm btn-outline-light bg-white shadow-sm" onClick={() => copyLink(createdLink.payUrl)}>
                <i className="ti ti-copy me-1" />Copy Link
              </button>
              <button type="button" className="btn btn-sm btn-success" onClick={() => setShareLink(createdLink)}>
                <i className="ti ti-message-circle-2 me-1" />Send on WhatsApp
              </button>
              <button type="button" className="btn btn-sm border-0 text-muted" aria-label="Dismiss" onClick={() => setCreatedLink(null)}>
                <i className="ti ti-x" />
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-3">
        <div className="d-flex flex-wrap gap-1">
          {[['all', 'All'], ['paid', 'Paid'], ['pending', 'Pending'], ['flagged', 'Flagged']].map(([k, lbl]) => (
            <button key={k} type="button" className={`btn btn-sm ${statusFilter === k ? 'btn-primary' : 'btn-outline-light text-dark'}`} onClick={() => setStatusFilter(k)}>
              {lbl}
            </button>
          ))}
        </div>
        <div style={{ minWidth: 240, maxWidth: 340, flex: '1 1 240px' }}>
          <input type="search" className="form-control form-control-sm" placeholder="Search client, phone, service, txn…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      {isPending && !data ? (
        <PageSkeleton />
      ) : filtered.length ? (
        <div className="card mb-0 border shadow-sm" style={{ overflow: 'hidden' }}>
          <div className="card-body p-0">
            <DataTable head={['Client / Lead', 'Service / Purpose', 'Amount', 'Status', 'Transaction ID', 'Created', 'Paid', 'Actions']}>
              {pg.pagedItems.map((l) => {
                const st = STATUS_STYLE[l.status] || STATUS_STYLE.PENDING;
                return (
                  <Tr
                    key={l.id}
                    draggable
                    onDragStart={(e) => dragLink(e, l)}
                    onDragEnd={clearCrmDrag}
                  >
                    <Td>
                      <b>{l.studentName}</b>
                      <small className="d-block text-muted">{fmtPhone(l.phone)}</small>
                    </Td>
                    <Td>{l.course}</Td>
                    <Td><b>{inrPaise(l.amountPaise)}</b></Td>
                    <Td>
                      <span className="badge" style={{ background: st.bg, color: st.color, fontWeight: 600 }}>{st.label}</span>
                      {l.needsRefundReview && (
                        <small className="d-block text-danger fw-semibold mt-1">
                          Duplicate Payment ({l.duplicatePaymentCount}) — Refund Needed
                        </small>
                      )}
                      {l.amountMismatchFlag && (
                        <small className="d-block text-danger fw-semibold mt-1">
                          Amount Mismatch Flagged
                        </small>
                      )}
                    </Td>
                    <Td>
                      {l.transactionId ? <code className="fs-12">{l.transactionId}</code> : <span className="text-muted">—</span>}
                    </Td>
                    <Td><small className="text-muted">{fmtDt(l.createdAt)}</small></Td>
                    <Td><small className="text-muted">{fmtDt(l.paidAt)}</small></Td>
                    <Td>
                      <div className="d-flex align-items-center gap-1">
                        {l.linkStatus !== 'PAID' && l.latestOrderId && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-primary"
                            disabled={recheckId === l.latestOrderId}
                            title="Manually recheck payment status with PhonePe"
                            onClick={() => recheckOrder(l.latestOrderId)}
                          >
                            <i className="ti ti-refresh me-1" />{recheckId === l.latestOrderId ? 'Checking…' : 'Recheck'}
                          </button>
                        )}
                        <button type="button" className="btn btn-sm btn-outline-light shadow-sm" title="Copy Payment Link" onClick={() => copyLink(l.payUrl)}>
                          <i className="ti ti-copy me-1" />Copy
                        </button>
                        <button type="button" className="btn btn-sm btn-outline-success" title="Share on WhatsApp" onClick={() => setShareLink(l)}>
                          <i className="ti ti-message-circle-2 me-1" />WhatsApp
                        </button>
                      </div>
                    </Td>
                  </Tr>
                );
              })}
            </DataTable>
            <PaginationBar page={pg.page} totalPages={pg.totalPages} total={pg.total} pageSize={pg.pageSize} onPage={pg.setPage} onPageSize={pg.setPageSize} />
          </div>
        </div>
      ) : (
        <div className="card">
          <Empty t="No UPI payment links created yet." />
        </div>
      )}

      {shareLink && (
        <PaymentLinkShareModal link={shareLink} crm={crm} onClose={() => setShareLink(null)} />
      )}
    </>
  );
}
