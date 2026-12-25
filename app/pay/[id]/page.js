'use client';
import { useEffect, useState } from 'react';
import { UPI_ID, upiPayUrl, upiQrDataUrl } from '@/lib/upi';
import UpiCheckout from '@/components/UpiCheckout';

const compressScreenshot = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onerror = () => reject(new Error('Failed to read file'));
  r.onload = () => {
    const img = new Image();
    img.onerror = () => reject(new Error('Invalid image file'));
    img.onload = () => {
      const max = 1200;
      const scale = Math.min(1, max / Math.max(img.width || max, img.height || max));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      resolve(c.toDataURL('image/jpeg', 0.86));
    };
    img.src = r.result;
  };
  r.readAsDataURL(file);
});

export default function PayPage({ params }) {
  const id = String(params?.id || '');
  if (id.startsWith('up_')) return <UpiCheckout token={id} />;
  return <DocPayPage id={id} />;
}

function DocPayPage({ id }) {
  const [doc, setDoc] = useState(null);
  const [qr, setQr] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [shotData, setShotData] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scan, setScan] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [submitted, setSubmitted] = useState(null);

  useEffect(() => {
    if (!id) return;
    fetch('/api/payments/confirm?id=' + encodeURIComponent(id))
      .then(r => r.json().then(j => ({ ok: r.ok, j })))
      .then(async ({ ok, j }) => {
        if (!ok) { setErr(j?.error || 'Document not found'); return; }
        setDoc(j);
        setName(j.leadName || '');
        setEmail(j.leadEmail || '');
        if (j.pendingRequest) setSubmitted(j.pendingRequest);
        if (j.left > 0) {
          const u = await upiQrDataUrl({ doc: { id: j.id, type: j.type, amount: j.left }, lead: { name: j.leadName }, width: 220 });
          setQr(u);
        }
      })
      .catch(() => setErr('Unable to load payment details'));
  }, [id]);

  const onFilePick = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErr('');
    setScan(null);
    setScanning(true);
    try {
      const dataUrl = await compressScreenshot(file);
      setShotData(dataUrl);
      const r = await fetch('/api/payments/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'scan', documentId: id, imageData: dataUrl }),
      });
      const j = await r.json();
      if (!r.ok || !j?.scan) {
        setErr(j?.error || 'Could not scan screenshot. Please try another image.');
      } else {
        setScan(j.scan);
        if (!j.scan.isPaymentReceipt) {
          setErr(`Galat Screenshot: ${j.scan.summary || 'Ye successful payment receipt nahi lag rahi.'} Kripya valid Paid screenshot upload karein.`);
        }
      }
    } catch (ex) {
      setErr(ex?.message || 'Failed to read screenshot');
    }
    setScanning(false);
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!shotData || !scan?.isPaymentReceipt) return;
    setErr('');
    setBusy(true);
    try {
      const r = await fetch('/api/payments/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'submit', documentId: id, payerName: name, email, imageData: shotData }),
      });
      const j = await r.json();
      if (!r.ok) {
        setErr(j?.error || 'Failed to submit payment');
        if (j?.scan) setScan(j.scan);
        setBusy(false);
        return;
      }
      setSubmitted({ id: j.requestId, status: 'Pending', utr: j.scan?.utr, amount: j.scan?.amount || doc?.left, scan: j.scan });
    } catch {
      setErr('Network error. Please try again.');
    }
    setBusy(false);
  };

  return (
    <div className="min-vh-100 d-flex align-items-center justify-content-center p-3" style={{ background: '#f3f4f6' }}>
      <div className="card shadow-sm border-0 w-100" style={{ maxWidth: 480, borderRadius: 14, overflow: 'hidden' }}>
        <div style={{ background: '#2b2d30', color: '#fff', padding: '18px 20px', borderBottom: '4px solid #f5b935' }} className="d-flex justify-content-between align-items-center">
          <img src="/logo.png" alt="StarChain Labs" style={{ height: 30, background: '#fff', borderRadius: 6, padding: '3px 8px' }} />
          <span className="badge fw-bold px-2 py-1" style={{ background: '#f5b935', color: '#1f2020', borderRadius: 6, fontSize: 11 }}>UPI Payment</span>
        </div>
        <div className="card-body p-4">
          {err && !doc && <div className="alert alert-danger mb-0">{err}</div>}
          {!doc && !err && <div className="text-center text-muted py-4">Loading payment details…</div>}
          {doc && (() => {
            const isPaid = !!(doc.left === 0 || doc.status === 'Paid' || doc.status === 'Converted');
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
                    <small>Thank you! Your Invoice PDF has been generated and approved.</small>
                  </div>
                ) : submitted ? (
                  <div className="alert alert-info text-center mb-0 p-3">
                    <h6 className="mb-1 fw-bold">Payment Screenshot Submitted!</h6>
                    <p className="small mb-2">Hamari team aapke payment screenshot ko verify kar rahi hai. Approve hote hi aapka official Invoice PDF email par bhej diya jayega.</p>
                    <div className="small text-muted">
                      {submitted.amount ? <div>Amount: <b>₹{Number(submitted.amount).toLocaleString('en-IN')}</b></div> : null}
                      {submitted.utr ? <div>UTR / Ref: <b>{submitted.utr}</b></div> : null}
                      <div>Status: <span className="badge bg-warning text-dark">Pending Admin Approval</span></div>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="text-center p-3 rounded border bg-light mb-3">
                      {qr && (
                        <div className="d-flex justify-content-center mb-2">
                          <img src={qr} alt="UPI QR" className="rounded border bg-white p-2" style={{ width: 184, height: 184, display: 'block' }} />
                        </div>
                      )}
                      <div className="fw-bold text-dark">{UPI_ID}</div>
                      <small className="text-muted d-block mb-2">GPay • PhonePe • Paytm • BHIM</small>
                      <a href={upiPayUrl({ doc: { id: doc.id, type: doc.type, amount: doc.left }, lead: { name: doc.leadName } })} className="btn btn-warning fw-bold w-100">
                        Pay ₹{Number(doc.left).toLocaleString('en-IN')} via UPI App
                      </a>
                    </div>

                    <form onSubmit={submit}>
                      <div className="fw-semibold fs-13 mb-2">Already paid? Upload Payment Screenshot for AI Verification:</div>
                      <div className="mb-2">
                        <label className="d-block border rounded p-3 text-center bg-light" style={{ cursor: 'pointer', borderStyle: 'dashed' }}>
                          <div className="fw-medium text-primary mb-1">{shotData ? 'Change Payment Screenshot' : 'Click to Upload Payment Screenshot'}</div>
                          <small className="text-muted">GPay / PhonePe / Paytm / Bank screenshot (PNG, JPG)</small>
                          <input type="file" accept="image/*" hidden onChange={onFilePick} />
                        </label>
                      </div>

                      {scanning && <div className="alert alert-info py-2 small text-center mb-2">AI screenshot scan kar raha hai… please wait.</div>}

                      {shotData && !scanning && scan && scan.isPaymentReceipt && (
                        <div className="p-2 rounded border bg-white mb-2 small">
                          <div className="d-flex justify-content-between align-items-center mb-1">
                            <span className="fw-bold text-success">AI Verified Payment Receipt</span>
                            {scan.paidToUs === true && <span className="badge bg-success">Paid to StarChain UPI</span>}
                            {scan.paidToUs === false && <span className="badge bg-warning text-dark">UPI Mismatch (Admin Check)</span>}
                          </div>
                          <div className="d-flex align-items-start gap-2">
                            <img src={shotData} alt="Uploaded receipt" width={54} height={72} className="rounded border flex-shrink-0" style={{ objectFit: 'cover' }} />
                            <div className="min-width-0 flex-grow-1">
                              {scan.amount > 0 && <div>Amount: <b>₹{Number(scan.amount).toLocaleString('en-IN')}</b></div>}
                              {scan.utr && <div>UTR / Ref: <b>{scan.utr}</b></div>}
                              {(scan.payeeName || scan.payeeUpi) && <div className="text-truncate">Paid To: <b>{scan.payeeName || scan.payeeUpi}</b> {scan.payeeUpi ? `(${scan.payeeUpi})` : ''}</div>}
                              {scan.app && <div>App: <b>{scan.app}</b> {scan.txDate ? `• ${scan.txDate}` : ''}</div>}
                            </div>
                          </div>
                        </div>
                      )}

                      {err && <div className="alert alert-danger py-2 small mb-2">{err}</div>}

                      <div className="mb-2">
                        <input type="text" className="form-control form-control-sm" placeholder="Your Name" value={name} onChange={e => setName(e.target.value)} required />
                      </div>
                      <div className="mb-2">
                        <input type="email" className="form-control form-control-sm" placeholder="Your Email (for Invoice PDF)" value={email} onChange={e => setEmail(e.target.value)} required />
                      </div>
                      <button type="submit" className="btn btn-primary w-100" disabled={busy || scanning || !scan?.isPaymentReceipt}>
                        {busy ? 'Submitting…' : 'Confirm & Submit Payment'}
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
