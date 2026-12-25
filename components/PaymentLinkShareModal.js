'use client';
import { useMemo, useState } from 'react';
import { toast } from '../lib/toast';
import { Modal, Field, Btn, SearchableLeadSelect } from './ui';

const fmtPaise = (p) => '₹' + (Number(p || 0) / 100).toLocaleString('en-IN', { minimumFractionDigits: Number(p || 0) % 100 ? 2 : 0, maximumFractionDigits: 2 });

export default function PaymentLinkShareModal({ link, crm, onClose }) {
  const leads = useMemo(() => crm?.leads || [], [crm]);
  const initPhone = String(link?.phone || '').replace(/\D/g, '').slice(-10);
  const initLead = useMemo(
    () => leads.find((l) => String(l.phone || '').replace(/\D/g, '').slice(-10) === initPhone) || null,
    [leads, initPhone]
  );

  const [leadId, setLeadId] = useState(initLead?.id || '');
  const [phone, setPhone] = useState(initPhone);
  const [msg, setMsg] = useState(() => {
    const nm = initLead?.name || link?.studentName || 'there';
    return [
      `Hello ${nm},`,
      '',
      `Please complete your UPI payment for *${link?.course || 'Service'}*:`,
      `💰 *Amount:* ${fmtPaise(link?.amountPaise)}`,
      `🔗 *Pay Now:* ${link?.payUrl || ''}`,
      '',
      `Thank you!`,
    ].join('\n');
  });
  const [busy, setBusy] = useState(false);

  if (!link) return null;

  const onPickLead = (id) => {
    setLeadId(id);
    const l = leads.find((x) => x.id === id);
    if (l) {
      const p10 = String(l.phone || '').replace(/\D/g, '').slice(-10);
      setPhone(p10);
      setMsg([
        `Hello ${l.name || 'there'},`,
        '',
        `Please complete your UPI payment for *${link.course || 'Service'}*:`,
        `💰 *Amount:* ${fmtPaise(link.amountPaise)}`,
        `🔗 *Pay Now:* ${link.payUrl || ''}`,
        '',
        `Thank you!`,
      ].join('\n'));
    }
  };

  const sendDirect = async () => {
    const p10 = phone.replace(/\D/g, '').slice(-10);
    if (p10.length !== 10) return toast.error('Enter a valid 10-digit WhatsApp number');
    if (!msg.trim()) return toast.error('Message cannot be empty');
    setBusy(true);
    try {
      await crm.api('/wa-web/messages', {
        method: 'POST',
        body: { chatId: `91${p10}@c.us`, text: msg.trim() },
      });
      toast.success(`Payment link sent on WhatsApp to +91 ${p10}`);
      onClose?.();
    } catch (e) {
      toast.error(e?.msg || 'WhatsApp Web send failed — use Open WhatsApp App below');
    }
    setBusy(false);
  };

  const openWaApp = () => {
    const p10 = phone.replace(/\D/g, '').slice(-10);
    const url = `https://wa.me/${p10.length === 10 ? '91' + p10 : ''}?text=${encodeURIComponent(msg)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(link.payUrl || '');
      toast.success('Payment link copied');
    } catch {
      toast.error('Unable to copy link');
    }
  };

  return (
    <Modal title="Send Payment Link on WhatsApp" onClose={() => !busy && onClose?.()}>
      <div className="rounded-2 p-3 mb-3 d-flex align-items-center justify-content-between gap-2 flex-wrap" style={{ background: '#f8fafc', border: '1px solid #e2e8f0' }}>
        <div className="min-width-0">
          <div className="fw-semibold text-dark text-truncate">{link.course || 'Payment Link'}</div>
          <small className="text-muted text-truncate d-block">{link.payUrl}</small>
        </div>
        <div className="d-flex align-items-center gap-2 flex-shrink-0">
          <span className="fw-bold text-success fs-16">{fmtPaise(link.amountPaise)}</span>
          <button type="button" className="btn btn-sm btn-outline-light shadow-sm" onClick={copyUrl}>
            <i className="ti ti-copy me-1" />Copy
          </button>
        </div>
      </div>

      <Field l="Select Lead (Optional)">
        <SearchableLeadSelect leads={leads} value={leadId} onChange={onPickLead} />
      </Field>

      <Field l="Recipient WhatsApp Number (10-digit) *">
        <input
          className="form-control"
          inputMode="tel"
          placeholder="e.g. 9876543210"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
      </Field>

      <Field l="Message">
        <textarea
          className="form-control"
          rows={5}
          value={msg}
          onChange={(e) => setMsg(e.target.value)}
        />
      </Field>

      <div className="d-flex align-items-center justify-content-between flex-wrap gap-2">
        <button type="button" className="btn btn-outline-success" onClick={openWaApp}>
          <i className="ti ti-message-circle-2 me-1" />Open WhatsApp App
        </button>
        <div className="d-flex align-items-center gap-2">
          <Btn onClick={() => !busy && onClose?.()}>Close</Btn>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={sendDirect}>
            <i className="ti ti-send me-1" />{busy ? 'Sending…' : 'Send Directly'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
