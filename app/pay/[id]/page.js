'use client';
import { useEffect, useState } from 'react';
import { UPI_ID, upiPayUrl, upiQrDataUrl } from '@/lib/upi';

export default function PayPage({ params }) {
  const id = String(params?.id || '');
  const [doc, setDoc] = useState(null);
  const [qr, setQr] = useState('');
  const [utr, setUtr] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(null);

  useEffect(() => {
    if (!id) return;
    fetch('/api/payments/confirm?id=' + encodeURIComponent(id))
      .then(r => r.json().then(j => ({ ok: r.ok, j })))
      .then(async ({ ok, j }) => {
        if (!ok) { setErr(j?.error || 'Document not found'); return; }
        setDoc(j);
        setName(j.leadName || '');
        setEmail(j.leadEmail || '');
        if (j.left > 0) {
          const u = await upiQrDataUrl({ doc: { id: j.id, type: j.type, amount: j.left }, lead: { name: j.leadName }, width: 220 });
          setQr(u);
        }
      })
      .catch(() => setErr('Unable to load payment details'));
  }, [id]);

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const r = await fetch('/api/payments/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentId: id, utr, payerName: name, email, amount: doc?.left || doc?.amount }),
      });
      const j = await r.json();
      if (!r.ok) { setErr(j?.error || 'Failed to confirm payment'); setBusy(false); return; }
      setDone(j);
      setDoc(d => d ? { ...d, status: 'Paid', left: 0 } : d);
    } catch {
      setErr('Network error. Please try again.');
    }
    setBusy(false);
  };

  return (
    <div className="min-vh-100 d-flex align-items-center justify-content-center p-3" style={{ background: '#f3f4f6' }}>
      <div className="card shadow-sm border-0 w-100" style={{ maxWidth: 440, borderRadius: 14, overflow: 'hidden' }}>
        <div style={{ background: '#2b2d30', color: '#fff', padding: '18px 20px', borderBottom: '4px solid #f5b935' }} className="d-flex justify-content-between align-items-center">
          <img src="/logo.png" alt="StarChain Labs" style={{ height: 30, background: '#fff', borderRadius: 6, padding: '3px 8px' }} />
          <span className="badge fw-bold px-2 py-1" style={{ background: '#f5b935', color: '#1f2020', borderRadius: 6, fontSize: 11 }}>UPI Payment</span>
        </div>
        <div className="card-body p-4">
          {err && !doc && <div className="alert alert-danger mb-0">{err}</div>}
          {!doc && !err && <div className="text-center text-muted py-4">Loading payment details…</div>}
          {doc && (() => {
            const isPaid = !!(done || doc.left === 0 || doc.status === 'Paid' || doc.status === 'Converted');
            return (
            <>
              <div className="d-flex justify-content-between align-items-start mb-3">
                <div>
                  <div className="text-muted fs-12">Payable For</div>
                  <h5 className="mb-0">{doc.leadName}</h5>
                  <small className="text-muted">{doc.type} #{doc.id}</small>
                </div>
                <div className="text-end">
                  <div className="text-muted fs-12">{isPaid ? 'Amount Paid' : 'Amount Due'}</div>
                  <h4 className={`mb-0 fw-bold ${isPaid ? 'text-success' : 'text-danger'}`}>₹{Number(isPaid ? doc.amount : (doc.left || 0)).toLocaleString('en-IN')}</h4>
                </div>
              </div>

              {isPaid ? (
                <div className="alert alert-success text-center mb-0">
                  <h6 className="mb-1">Payment Confirmed!</h6>
                  <small>Thank you! Your Invoice PDF has been generated{done?.emailedTo ? ` and sent to ${done.emailedTo}` : ''}.</small>
                </div>
              ) : (
                <>
                  <div className="text-center p-3 rounded border bg-light mb-3">
                    {qr && <img src={qr} alt="UPI QR" className="mx-auto d-block rounded border bg-white p-1 mb-2" style={{ width: 180, height: 180 }} />}
                    <div className="fw-bold text-dark">{UPI_ID}</div>
                    <small className="text-muted d-block mb-2">GPay • PhonePe • Paytm • BHIM</small>
                    <a href={upiPayUrl({ doc: { id: doc.id, type: doc.type, amount: doc.left }, lead: { name: doc.leadName } })} className="btn btn-warning fw-bold w-100">
                      Pay ₹{Number(doc.left).toLocaleString('en-IN')} via UPI App
                    </a>
                  </div>

                  <form onSubmit={submit}>
                    <div className="fw-semibold fs-13 mb-2">Already paid? Enter UTR / Ref No. to get instant Invoice:</div>
                    <div className="mb-2">
                      <input type="text" className="form-control form-control-sm" placeholder="Your Name" value={name} onChange={e => setName(e.target.value)} required />
                    </div>
                    <div className="mb-2">
                      <input type="email" className="form-control form-control-sm" placeholder="Your Email (for Invoice PDF)" value={email} onChange={e => setEmail(e.target.value)} required />
                    </div>
                    <div className="mb-2">
                      <input type="text" className="form-control form-control-sm" placeholder="12-digit UPI UTR / Transaction Ref No." value={utr} onChange={e => setUtr(e.target.value)} required />
                    </div>
                    {err && <p className="text-danger fs-12 mb-2">{err}</p>}
                    <button type="submit" className="btn btn-primary w-100" disabled={busy}>
                      {busy ? 'Confirming…' : 'Confirm Payment & Get Invoice'}
                    </button>
                  </form>
                </>
              )}
            </>
            );
          })()}
        </div>
      </div>
    </div>
  );
}
