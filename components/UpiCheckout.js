'use client';
import { useCallback, useEffect, useState } from 'react';

const fmtPaise = (p) => '₹' + (Number(p || 0) / 100).toLocaleString('en-IN', { minimumFractionDigits: Number(p || 0) % 100 ? 2 : 0, maximumFractionDigits: 2 });

export default function UpiCheckout({ token }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    const qs = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const orderId = qs?.get('orderId') || '';
    const url = '/api/upi/pay/' + encodeURIComponent(token) + (orderId ? `?orderId=${encodeURIComponent(orderId)}` : '');
    try {
      const r = await fetch(url, { cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErr(j?.error || 'Payment link not found');
        return;
      }
      setData(j);
      setErr('');
    } catch {
      setErr('Unable to load payment details');
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!data || data.status !== 'PENDING') return;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [data, load]);

  const startPay = async () => {
    setBusy(true);
    setErr('');
    try {
      const r = await fetch('/api/upi/pay/' + encodeURIComponent(token), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.paymentUrl) {
        setErr(j?.error || 'Unable to start PhonePe checkout');
        setBusy(false);
        return;
      }
      window.location.href = j.paymentUrl;
    } catch {
      setErr('Network error while starting payment');
      setBusy(false);
    }
  };

  if (err && !data) {
    return (
      <div className="min-vh-100 d-flex align-items-center justify-content-center p-4" style={{ background: '#f8fafc' }}>
        <div className="card shadow-sm border-0" style={{ maxWidth: 440, width: '100%' }}>
          <div className="card-body text-center p-4">
            <img src="/logo.png" alt="StarChain Labs" style={{ height: 34 }} className="mb-3" />
            <h5 className="text-danger mb-2">Payment Link Unavailable</h5>
            <p className="text-muted mb-0">{err}</p>
          </div>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-vh-100 d-flex align-items-center justify-content-center p-4" style={{ background: '#f8fafc' }}>
        <div className="spin" />
      </div>
    );
  }

  const isSuccess = data.linkStatus === 'PAID' || data.status === 'SUCCESS';
  const isPending = !isSuccess && data.status === 'PENDING';
  const isFailed = !isSuccess && (data.status === 'FAILED' || data.status === 'AMOUNT_MISMATCH');

  return (
    <div className="min-vh-100 d-flex align-items-center justify-content-center p-3" style={{ background: 'linear-gradient(135deg, #f8fafc 0%, #eef2ff 100%)' }}>
      <div className="card shadow border-0" style={{ maxWidth: 480, width: '100%', borderRadius: 16 }}>
        <div className="card-body p-4">
          <div className="d-flex align-items-center justify-content-between mb-3 pb-3 border-bottom">
            <img src="/logo.png" alt="StarChain Labs" style={{ height: 30 }} />
            <span className="badge badge-soft-primary">PhonePe UPI</span>
          </div>

          <div className="mb-3">
            <small className="text-muted text-uppercase fw-semibold" style={{ fontSize: 11 }}>Service / Purpose</small>
            <h5 className="mb-1 mt-1 fw-bold text-dark">{data.course}</h5>
            <div className="fs-24 fw-bold text-primary mt-2">{fmtPaise(data.amountPaise)}</div>
          </div>

          {isSuccess ? (
            <div className="rounded-3 p-3 text-center" style={{ background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
              <div className="text-success fw-bold fs-18 mb-1">
                <i className="ti ti-circle-check me-1" />Payment Successful
              </div>
              <p className="text-muted small mb-2">Your payment has been confirmed.</p>
              {data.transactionId && (
                <div className="small text-dark">
                  Transaction ID: <code>{data.transactionId}</code>
                </div>
              )}
              {data.paidAt && (
                <div className="small text-muted mt-1">
                  Paid at: {new Date(data.paidAt).toLocaleString('en-IN')}
                </div>
              )}
              {data.duplicatePayment && (
                <div className="alert alert-warning py-2 px-3 mt-3 mb-0 small">
                  Duplicate payment detected on this link. Our team has flagged it for refund review.
                </div>
              )}
            </div>
          ) : isPending ? (
            <div className="rounded-3 p-3 text-center" style={{ background: '#fffbeb', border: '1px solid #fde68a' }}>
              <div className="text-warning fw-bold fs-16 mb-1">Payment Pending</div>
              <p className="text-muted small mb-3">
                We are confirming your payment with PhonePe. This page refreshes automatically.
              </p>
              <button type="button" className="btn btn-sm btn-outline-primary" onClick={load}>
                Refresh Status
              </button>
            </div>
          ) : (
            <>
              {isFailed && (
                <div className="alert alert-danger py-2 px-3 mb-3 small">
                  {data.amountMismatch
                    ? 'Payment amount mismatch detected. Course access was not granted. Please contact support.'
                    : 'Previous payment attempt failed or was cancelled. You can try again below.'}
                </div>
              )}
              {err && <div className="alert alert-danger py-2 px-3 mb-3 small">{err}</div>}
              <button
                type="button"
                className="btn btn-primary w-100 py-2 fw-semibold"
                style={{ borderRadius: 10, fontSize: 15 }}
                disabled={busy}
                onClick={startPay}
              >
                {busy ? 'Redirecting to PhonePe…' : `Pay with UPI (${fmtPaise(data.amountPaise)})`}
              </button>
              <small className="d-block text-center text-muted mt-2">
                Secure checkout powered by PhonePe UPI
              </small>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
