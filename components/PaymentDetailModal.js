'use client';
import { inr } from '../lib/store';
import { Btn, Modal, fmtPhone } from './ui';

export function buildShotSrc(req) {
  const driveId = req?.driveUrl?.match(/\/d\/([a-zA-Z0-9_-]+)/)?.[1] || '';
  const raw = req?.screenshotUrl || '';
  if (raw && driveId) return `${raw}${raw.includes('?') ? '&' : '?'}driveId=${encodeURIComponent(driveId)}`;
  if (raw) return raw;
  return driveId ? `/api/payments/screenshot/shot.jpg?driveId=${encodeURIComponent(driveId)}` : '';
}

export default function PaymentDetailModal({ detail, onClose, onOpenLead }) {
  if (!detail) return null;
  const { lead, req, lp0, status, utr, amount } = detail;
  const s = req?.scan || {};
  const stCls = status === 'Approved' ? 'success' : status === 'Rejected' ? 'danger' : 'warning';
  const paidWhen = req?.createdAt || lp0?.at;
  const paidBy = s.payerName || req?.payerName || req?.payerEmail || lp0?.note || '-';
  const txId = s.txId || s.transactionId || '';
  const driveId = req?.driveUrl?.match(/\/d\/([a-zA-Z0-9_-]+)/)?.[1] || '';
  const shotSrc = buildShotSrc(req);
  const driveThumb = driveId ? `https://drive.google.com/thumbnail?id=${driveId}&sz=w1000` : '';

  const row = (label, val) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, paddingBottom: 4, borderBottom: '1px solid #e2e8f0', flexWrap: 'wrap' }}>
      <span className="text-muted" style={{ flexShrink: 0 }}>{label}</span>
      <span className="text-end" style={{ wordBreak: 'break-word', maxWidth: '100%' }}>{val}</span>
    </div>
  );

  return (
    <Modal title={`Payment Details — ${lead?.name || 'Client'}`} wide onClose={onClose}>
      <div className="row g-2 align-items-stretch">
        <div className="col-12 col-md-7">
          <div className="p-2 p-sm-3 rounded bg-light border h-100">
            <div className="d-flex align-items-center justify-content-between mb-2 pb-2 border-bottom">
              <div>
                <div className="fw-bold">{lead?.name || '-'}</div>
                {lead?.phone && <small className="text-muted">{fmtPhone(lead.phone)}</small>}
              </div>
              <div className="text-end">
                <div className="fw-bold text-success fs-15">{inr(amount)}</div>
                <span className={`badge badge-soft-${stCls}`}>{status || 'Pending'}</span>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12 }}>
              {row('UTR No.', <b>{utr || '-'}</b>)}
              {txId && txId !== utr && row('Transaction ID', <b>{txId}</b>)}
              {row('Paid By (Client)', <b>{paidBy}{s.payerUpi ? ` (${s.payerUpi})` : ''}</b>)}
              {req?.payerEmail && row('Email', <b>{req.payerEmail}</b>)}
              {row('Method / App', <b>{s.app || lp0?.method || 'UPI'}</b>)}
              {s.payeeUpi && row('Paid To UPI (Admin)', <b>{s.payeeUpi}</b>)}
              {s.paidToUs === true && row('AI Check', <span className="badge badge-soft-success">Our UPI Verified</span>)}
              {s.paidToUs === false && row('AI Check', <span className="badge badge-soft-danger">UPI Mismatch</span>)}
              {row('Date & Time', <b>{paidWhen ? new Date(paidWhen).toLocaleString('en-IN') : '-'}</b>)}
              {req?.reviewedBy && row('Reviewed By', <b>{req.reviewedBy}{req?.reviewedAt ? ` · ${new Date(req.reviewedAt).toLocaleString('en-IN')}` : ''}</b>)}
              {(req?.rejectReason || req?.reason) && row('Rejection Reason', <b className="text-danger">{req.rejectReason || req.reason}</b>)}
              {s.summary && <div className="text-muted pt-1" style={{ fontSize: 11.5 }}><i>{s.summary}</i></div>}
            </div>
          </div>
        </div>
        <div className="col-12 col-md-5 text-center" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          {shotSrc ? (
            <div className="p-2 rounded border bg-white h-100 d-flex flex-column align-items-center justify-content-center">
              <img
                src={shotSrc}
                alt="Payment Screenshot"
                className="img-fluid rounded"
                style={{ maxHeight: 280, width: '100%', objectFit: 'contain' }}
                onError={(e) => {
                  if (driveThumb && e.currentTarget.dataset.fb !== '1') {
                    e.currentTarget.dataset.fb = '1';
                    e.currentTarget.src = driveThumb;
                  } else {
                    e.currentTarget.style.display = 'none';
                  }
                }}
              />
            </div>
          ) : (
            <div className="p-3 border rounded text-muted h-100 d-flex align-items-center justify-content-center small">
              No screenshot attached.
            </div>
          )}
          {req?.driveUrl && (
            <div className="mt-2">
              <a href={req.driveUrl} target="_blank" rel="noopener noreferrer" className="btn btn-sm btn-outline-primary w-100">
                <i className="ti ti-external-link me-1" />Open in Google Drive
              </a>
            </div>
          )}
        </div>
        <div className="col-12 d-flex justify-content-end gap-2 pt-2 border-top">
          {onOpenLead && lead?.id && (
            <Btn onClick={() => { const id = lead.id; onClose(); onOpenLead(id); }}>Open Lead Detail</Btn>
          )}
          <Btn onClick={onClose}>Close</Btn>
        </div>
      </div>
    </Modal>
  );
}
