import nodemailer from 'nodemailer';
import QRCode from 'qrcode';
import { ApiError } from './util';
import { db } from './db';
import { docPdfBuffer } from '../pdf';
import { UPI_ID, upiPayUrl } from '../upi';
import { createRazorpayUpiQr, razorpayReady } from './razorpay';
import { getAdminGmailUser, getGmailTokens, sendMail as sendGmailApi } from './gmail';

const env = k => (process.env[k] || '').trim();

export function mailMissing() {
  const miss = [];
  if (!env('SMTP_USER')) miss.push('SMTP_USER');
  if (!env('SMTP_PASS')) miss.push('SMTP_PASS');
  if (!env('SMTP_HOST') && !/@gmail\.com$/i.test(env('SMTP_USER'))) miss.push('SMTP_HOST');
  return miss;
}

function getTransport() {
  const miss = mailMissing();
  if (miss.length) throw new ApiError(503, 'Email not configured: Missing ' + miss.join(', ') + ' in .env');
  const host = env('SMTP_HOST');
  const user = env('SMTP_USER');
  const pass = env('SMTP_PASS');
  if (!host) return nodemailer.createTransport({ service: 'gmail', auth: { user, pass } });
  const port = Number(env('SMTP_PORT') || 587);
  return nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass } });
}

export async function testMail() {
  const gm = await getAdminGmailUser().catch(() => null);
  if (gm) return { ok: true, detail: `Connected via Gmail (${gm.email})` };
  const miss = mailMissing();
  if (miss.length) return { ok: false, error: 'Not connected: Connect Gmail or set ' + miss.join(', ') };
  try {
    const tx = getTransport();
    await tx.verify();
    return { ok: true, detail: `${env('SMTP_HOST') || 'gmail'} (${env('SMTP_USER')})` };
  } catch (e) {
    return { ok: false, error: e?.message || 'SMTP verification failed' };
  }
}

export async function sendInvoiceMail({ to, doc, lead, owner, senderUid }) {
  const recipient = String(to || '').trim();
  if (!recipient || !recipient.includes('@')) throw new ApiError(400, 'Valid recipient email is required');
  const selfGm = senderUid ? await getGmailTokens(senderUid).catch(() => null) : null;
  const gm = (selfGm?.access_token || selfGm?.refresh_token) ? { uid: senderUid, ...selfGm } : await getAdminGmailUser().catch(() => null);
  const displayStatus = doc.status === 'Draft' ? 'Sent' : (doc.status || 'Sent');
  const effectiveDoc = { ...doc, status: displayStatus };
  const isEst = effectiveDoc.type === 'Estimate';
  const payments = effectiveDoc.leadId
    ? await db.payment.findMany({ where: { leadId: effectiveDoc.leadId }, orderBy: { at: 'desc' } })
    : (effectiveDoc.id ? await db.payment.findMany({ where: { documentId: effectiveDoc.id }, orderBy: { at: 'desc' } }) : []);
  const paid = payments.reduce((s, p) => s + Number(p.amount || 0), 0);
  const totalAmt = Number(effectiveDoc.amount || 0);
  const due = Math.max(0, totalAmt - paid);
  const isPaid = displayStatus === 'Paid' && due === 0;
  const amt = '₹' + totalAmt.toLocaleString('en-IN');
  const dueFmt = '₹' + due.toLocaleString('en-IN');
  const paidFmt = '₹' + paid.toLocaleString('en-IN');
  const from = env('SMTP_FROM') || env('SMTP_USER');
  const subject = isPaid
    ? `Payment Receipt & ${effectiveDoc.type} ${amt} — ${lead?.name || 'Client'} (Paid)`
    : (paid > 0 && due > 0
      ? `Balance Due ${dueFmt} (${effectiveDoc.type} Updated) — ${lead?.name || 'Client'}`
      : `${effectiveDoc.type} ${amt} — ${lead?.name || 'Client'} (${displayStatus})`);
  const safe = String(lead?.name || effectiveDoc.id || 'document').replace(/[^a-z0-9_-]+/gi, '_');
  const showQr = (isEst || due > 0) && !isPaid;
  let rzpQr = null;
  if (showQr && razorpayReady()) {
    try { rzpQr = await createRazorpayUpiQr({ doc: { ...effectiveDoc, amount: due || totalAmt }, lead }); } catch {}
  }
  const qrBuf = showQr ? (rzpQr?.qrBuffer || await QRCode.toBuffer(upiPayUrl({ doc: effectiveDoc, lead, amount: due || totalAmt }), { width: 220, margin: 1, errorCorrectionLevel: 'M' }).catch(() => null)) : null;
  const pdfBuf = await docPdfBuffer({ doc: effectiveDoc, lead, ownerName: owner?.name, payments, qrData: rzpQr?.qrDataUrl || '' });

  const intro = isPaid
    ? 'Thank you for your payment! We have received your full payment and attached your official Paid Invoice & Receipt PDF below.'
    : (paid > 0 && due > 0
      ? `Your ${effectiveDoc.type} has been updated to ${amt}. After deducting your previous payment of ${paidFmt}, the remaining balance due is ${dueFmt}. Please scan the UPI QR below to pay the due amount.`
      : (isEst
        ? 'Thank you for connecting with StarChain Labs! Please find your Estimate summary below and the official PDF attached. You can scan the UPI QR code below to complete your payment.'
        : 'Please find your Invoice summary below and the official PDF attached.'));

  const text = [
    `Hello ${lead?.name || owner?.name || 'Client'},`,
    '',
    intro,
    '',
    `${effectiveDoc.type} Ref: ${effectiveDoc.id || '-'}`,
    `Client: ${lead?.name || '-'} (${lead?.phone || '-'})`,
    `Amount: ${amt}`,
    `Status: ${displayStatus}`,
    `Date: ${new Date(effectiveDoc.at || Date.now()).toLocaleString('en-IN')}`,
    ...(isEst ? ['', `UPI ID: ${UPI_ID}`, `Payment & Details Page: ${((env('APP_URL') || 'https://starchainlabs.com').replace(/\/+$/, ''))}/pay/${encodeURIComponent(effectiveDoc.id || '')}`] : []),
    ...(payments.length ? ['', 'Payment Details:', ...payments.map(p => `- ₹${Number(p.amount).toLocaleString('en-IN')} via ${p.method}${p.note ? ` (${p.note})` : ''} on ${new Date(p.at).toLocaleString('en-IN')}`)] : []),
    '',
    'Please find the attached PDF.',
    '',
    'Warm regards,',
    'StarChain Labs • +91 84190 73042 • starchainlabs.com',
  ].join('\n');

  const payRowsHtml = payments.length
    ? `<div style="margin-top:16px;padding:12px 14px;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:8px">
        <div style="font-size:12px;font-weight:700;color:#065f46;margin-bottom:6px">PAYMENT RECEIPT DETAILS</div>
        ${payments.map(p => `<div style="font-size:12px;color:#1f2937;padding:4px 0;border-top:1px dashed #a7f3d0"><b>₹${Number(p.amount).toLocaleString('en-IN')}</b> via ${p.method}${p.note ? ` — ${p.note}` : ''}<div style="color:#6b7280;font-size:11px">${new Date(p.at).toLocaleString('en-IN')}</div></div>`).join('')}
      </div>`
    : '';

  const payPageUrl = `${(env('APP_URL') || 'http://localhost:3000').replace(/\/+$/, '')}/pay/${encodeURIComponent(effectiveDoc.id || '')}`;
  const qrHtml = showQr && qrBuf
    ? `<div style="margin-top:18px;padding:16px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;text-align:center">
        <div style="font-size:12px;font-weight:700;color:#111827;margin-bottom:8px">UPI Payment Details (${dueFmt})</div>
        <table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:0 auto 10px"><tr><td align="center" style="background:#ffffff;border:1px solid #e5e7eb;border-radius:8px;padding:6px">
          <img src="cid:upi-qr" alt="UPI QR Code" width="160" height="160" style="display:block;margin:0 auto"/>
        </td></tr></table>
        <div style="font-size:13px;font-weight:700;color:#111827">UPI ID: ${UPI_ID}</div>
        <div style="font-size:11px;color:#6b7280;margin:4px 0 10px">Scan the QR code with any UPI app (GPay, PhonePe, Paytm, BHIM)</div>
        <a href="${payPageUrl}" style="display:inline-block;background:#2b2d30;color:#ffffff;text-decoration:none;font-weight:600;font-size:12px;padding:8px 16px;border-radius:6px">View &amp; Confirm Payment</a>
      </div>`
    : '';

  const statusBadge = isPaid
    ? 'background:#dcfce7;color:#166534'
    : 'background:#fef3c7;color:#92400e';

  const html = `<div style="font-family:'Segoe UI',Arial,sans-serif;max-width:560px;margin:auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden">
    <div style="background:#2b2d30;color:#ffffff;padding:18px 22px;border-bottom:4px solid #f5b935;display:flex;justify-content:space-between;align-items:center">
      <div>
        <div style="font-size:18px;font-weight:800;letter-spacing:0.3px">StarChain Labs</div>
        <div style="font-size:11px;color:#d1d5db;margin-top:2px">Official ${effectiveDoc.type}</div>
      </div>
      <div style="text-align:right;font-size:11px;color:#d1d5db">
        <div>+91 84190 73042</div>
        <div>starchainlabs.com</div>
      </div>
    </div>
    <div style="padding:22px">
      <p style="margin:0 0 10px;font-size:15px;color:#111827">Hello <b>${lead?.name || owner?.name || 'Client'}</b>,</p>
      <p style="margin:0 0 16px;font-size:13.5px;line-height:1.55;color:#4b5563">${intro}</p>
      <table style="width:100%;border-collapse:collapse;font-size:13px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px">
        <tr><td style="padding:9px 12px;color:#6b7280;border-bottom:1px solid #e5e7eb">Reference No.</td><td style="padding:9px 12px;font-weight:600;color:#111827;text-align:right;border-bottom:1px solid #e5e7eb">${effectiveDoc.id || '-'}</td></tr>
        <tr><td style="padding:9px 12px;color:#6b7280;border-bottom:1px solid #e5e7eb">Client</td><td style="padding:9px 12px;font-weight:600;color:#111827;text-align:right;border-bottom:1px solid #e5e7eb">${lead?.name || '-'} (${lead?.phone || '-'})</td></tr>
        <tr><td style="padding:9px 12px;color:#6b7280;border-bottom:1px solid #e5e7eb">Status</td><td style="padding:9px 12px;text-align:right;border-bottom:1px solid #e5e7eb"><span style="display:inline-block;padding:2px 10px;border-radius:999px;font-size:11px;font-weight:700;${statusBadge}">${displayStatus}</span></td></tr>
        <tr><td style="padding:9px 12px;color:#6b7280;border-bottom:1px solid #e5e7eb">Date</td><td style="padding:9px 12px;color:#111827;text-align:right;border-bottom:1px solid #e5e7eb">${new Date(effectiveDoc.at || Date.now()).toLocaleString('en-IN')}</td></tr>
        <tr><td style="padding:10px 12px;font-weight:700;color:#111827;border-bottom:1px solid #e5e7eb">Total Amount</td><td style="padding:10px 12px;font-size:15px;font-weight:700;color:#111827;text-align:right;border-bottom:1px solid #e5e7eb">${amt}</td></tr>
        ${paid > 0 ? `<tr><td style="padding:9px 12px;color:#065f46;border-bottom:1px solid #e5e7eb">Already Paid</td><td style="padding:9px 12px;font-weight:700;color:#065f46;text-align:right;border-bottom:1px solid #e5e7eb">-${paidFmt}</td></tr>` : ''}
        <tr><td style="padding:10px 12px;font-weight:800;color:#111827">${isPaid ? 'Balance Due' : 'Amount Due'}</td><td style="padding:10px 12px;font-size:16px;font-weight:800;color:${isPaid ? '#166534' : '#e41f07'};text-align:right">${dueFmt}</td></tr>
      </table>
      ${qrHtml}
      ${payRowsHtml}
      <p style="margin:16px 0 0;font-size:12px;color:#6b7280">Attached PDF: <b>${effectiveDoc.type}_${safe}.pdf</b></p>
    </div>
    <div style="background:#f9fafb;padding:12px 22px;border-top:1px solid #e5e7eb;font-size:11px;color:#6b7280;text-align:center">
      Thank you for your business! • StarChain Labs • starchainlabs.com
    </div>
  </div>`;

  const attachments = [
    { filename: `${effectiveDoc.type || 'Document'}_${safe}.pdf`, content: pdfBuf, contentType: 'application/pdf' },
    ...(qrBuf ? [{ filename: 'upi-qr.png', content: qrBuf, cid: 'upi-qr', contentType: 'image/png' }] : []),
  ];

  if (gm) {
    try {
      await sendGmailApi(gm.uid, {
        to: recipient,
        subject,
        body: text,
        html,
        attachments: attachments.map(a => ({
          name: a.filename,
          type: a.contentType,
          data: Buffer.from(a.content).toString('base64'),
          ...(a.cid ? { cid: a.cid } : {}),
        })),
      });
      return { ok: true, to: recipient };
    } catch (e) {
      if (mailMissing().length) throw e;
      await getTransport().sendMail({ from, to: recipient, subject, text, html, attachments });
      return { ok: true, to: recipient };
    }
  }
  await getTransport().sendMail({ from, to: recipient, subject, text, html, attachments });
  return { ok: true, to: recipient };
}

export async function sendCustomPdfMail({ to, cc = '', bcc = '', subject, text, html, filename, pdfBuf, senderId }) {
  const recipient = String(to || '').trim();
  if (!recipient || !recipient.includes('@')) throw new ApiError(400, 'Valid client email is required');
  const gm = senderId && (await getGmailTokens(senderId).catch(() => null))
    ? { uid: senderId }
    : await getAdminGmailUser().catch(() => null);
  const attachments = [{ filename: filename || 'Quotation.pdf', content: pdfBuf, contentType: 'application/pdf' }];
  if (gm) {
    try {
      await sendGmailApi(gm.uid, {
        to: recipient, cc, bcc, subject, body: text, html,
        attachments: [{ name: attachments[0].filename, type: 'application/pdf', data: Buffer.from(pdfBuf).toString('base64') }],
      });
      return { ok: true, to: recipient };
    } catch (e) {
      if (mailMissing().length) throw e;
    }
  }
  if (mailMissing().length) throw new ApiError(503, 'Connect Gmail or configure SMTP to send email');
  const from = env('SMTP_FROM') || env('SMTP_USER');
  await getTransport().sendMail({ from, to: recipient, ...(cc ? { cc } : {}), ...(bcc ? { bcc } : {}), subject, text, html, attachments });
  return { ok: true, to: recipient };
}

export async function autoEmailPaidInvoice(documentId) {
  try {
    const gm = await getAdminGmailUser().catch(() => null);
    if (!documentId || (!gm && mailMissing().length)) return { emailed: false, reason: 'Email not configured' };
    const d = await db.document.findUnique({ where: { id: documentId }, include: { lead: { include: { owner: { select: { name: true } } } } } });
    if (!d || d.type !== 'Invoice') return { emailed: false, reason: 'Not an Invoice' };
    const to = String(d.lead?.email || '').trim();
    if (!to || !to.includes('@')) return { emailed: false, reason: 'Client email missing' };
    await sendInvoiceMail({ to, doc: d, lead: d.lead, owner: d.lead?.owner });
    return { emailed: true, to };
  } catch (e) {
    return { emailed: false, reason: e?.message || 'Failed to send email' };
  }
}
