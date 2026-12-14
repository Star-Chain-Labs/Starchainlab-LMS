import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { db } from '@/lib/server/db';
import { parseUpiAlert } from '@/lib/upi';
import { autoEmailPaidInvoice } from '@/lib/server/mail';
import { now, uid } from '@/lib/server/util';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function checkSecret(req, body, rawBody) {
  const rzpSig = (req.headers.get('x-razorpay-signature') || '').trim();
  const rzpSecret = (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
  if (rzpSig && rzpSecret && rawBody) {
    const exp = crypto.createHmac('sha256', rzpSecret).update(rawBody).digest('hex');
    if (rzpSig.length === exp.length && crypto.timingSafeEqual(Buffer.from(rzpSig), Buffer.from(exp))) return true;
  }
  const expected = (process.env.UPI_WEBHOOK_SECRET || process.env.CRON_SECRET || '').trim();
  if (!expected) return false;
  const h = (req.headers.get('x-webhook-secret') || '').trim();
  const auth = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  const q = (new URL(req.url).searchParams.get('secret') || '').trim();
  const b = String(body?.secret || '').trim();
  return [h, auth, q, b].some(v => v && v === expected);
}

export async function POST(req) {
  let rawBody = '';
  let body = {};
  try { rawBody = await req.text(); body = JSON.parse(rawBody); } catch {
    if (rawBody) body = { text: rawBody };
  }

  if (!checkSecret(req, body, rawBody)) {
    return NextResponse.json({ error: 'Invalid or missing webhook secret' }, { status: 401 });
  }

  // Support Razorpay payment.captured / qr_code.credited payloads as well as SMS/JSON
  const rzpPay = body?.payload?.payment?.entity;
  const parsed = (body.text || body.message || body.sms) ? parseUpiAlert(body.text || body.message || body.sms) : null;
  const amount = Math.round(Number(rzpPay ? rzpPay.amount / 100 : (body.amount || parsed?.amount || 0)));
  const utr = String(rzpPay?.acquirer_data?.upi_transaction_id || rzpPay?.acquirer_data?.rrn || rzpPay?.id || body.utr || body.ref || body.rrn || parsed?.utr || '').trim();
  const payerName = String(rzpPay?.notes?.payerName || body.payerName || body.payer || body.from || parsed?.payerName || '').trim();
  const payerVpa = String(rzpPay?.vpa || body.payerVpa || body.vpa || parsed?.payerVpa || '').trim();
  const docIdHint = String(rzpPay?.notes?.documentId || body?.payload?.qr_code?.entity?.notes?.documentId || body.documentId || body.tr || body.invoiceId || parsed?.documentId || '').trim();

  if (!(amount > 0)) {
    return NextResponse.json({ error: 'Valid payment amount not found in payload' }, { status: 400 });
  }

  const result = await db.$transaction(async (tx) => {
    // Deduplicate by UTR if provided
    if (utr) {
      const existingById = await tx.payment.findUnique({ where: { id: `p_utr_${utr}` } });
      if (existingById) return { ok: true, duplicate: true, paymentId: existingById.id, documentId: existingById.documentId };
    }

    let doc = null;
    if (docIdHint) {
      doc = await tx.document.findUnique({ where: { id: docIdHint }, include: { lead: true, payments: true } });
    }

    // Fallback: match unique Sent Invoice or Sent Estimate whose remaining balance equals amount
    if (!doc) {
      const openDocs = await tx.document.findMany({
        where: { type: { in: ['Invoice', 'Estimate'] }, status: 'Sent' },
        include: { lead: true, payments: true },
        orderBy: { at: 'desc' },
      });
      const exact = openDocs.filter(d => {
        const paid = d.payments.reduce((s, p) => s + p.amount, 0);
        return (d.amount - paid) === amount;
      });
      if (exact.length === 1) doc = exact[0];
    }

    if (!doc) {
      return { ok: false, status: 404, error: 'No matching open Invoice or Estimate found for this payment' };
    }
    if (doc.status === 'Converted') {
      return { ok: false, status: 400, error: 'Estimate is already converted to an Invoice' };
    }

    const paid = (doc.payments || []).reduce((s, p) => s + p.amount, 0);
    const left = Math.max(0, doc.amount - paid);
    if (left === 0 || doc.status === 'Paid') {
      return { ok: true, duplicate: true, documentId: doc.id, note: 'Document already paid' };
    }

    const applyAmt = Math.min(amount, left);
    const who = payerName || payerVpa || 'UPI Payer';
    const noteParts = [`Paid by ${who}`];
    if (payerVpa && payerVpa !== who) noteParts.push(payerVpa);
    if (utr) noteParts.push(`UTR: ${utr}`);
    const note = noteParts.join(' • ').slice(0, 300);

    const t = BigInt(now());
    const payId = utr ? `p_utr_${utr}` : uid('p');
    const fullyPaid = applyAmt >= left;
    let targetDocId = doc.id;

    if (doc.type === 'Estimate' && fullyPaid) {
      await tx.document.update({ where: { id: doc.id }, data: { status: 'Converted', u: t } });
      const inv = await tx.document.create({
        data: { id: uid('d'), leadId: doc.leadId, type: 'Invoice', amount: doc.amount, status: 'Paid', paidAt: new Date(), u: t },
      });
      targetDocId = inv.id;
      await tx.payment.updateMany({ where: { documentId: doc.id }, data: { documentId: inv.id, u: t } });
    } else if (doc.type === 'Invoice' && fullyPaid) {
      await tx.document.update({ where: { id: doc.id }, data: { status: 'Paid', paidAt: new Date(), u: t } });
    }
    if (fullyPaid) {
      await tx.lead.update({ where: { id: doc.leadId }, data: { stage: 'Won', follow: '', u: t } });
    }

    const payment = await tx.payment.create({
      data: { id: payId, leadId: doc.leadId, documentId: targetDocId, amount: applyAmt, method: 'UPI', note, u: t },
    });

    await tx.activity.create({
      data: {
        id: uid('a'),
        leadId: doc.leadId,
        type: 'note',
        text: `UPI Payment ₹${applyAmt.toLocaleString('en-IN')} auto-received from ${who}${utr ? ` (UTR: ${utr})` : ''} — ${fullyPaid ? 'Invoice Generated & Paid' : `₹${left - applyAmt} remaining`}`,
        source: 'manual',
        byName: 'UPI Auto-Sync',
        u: t,
      },
    });

    const admins = await tx.user.findMany({ where: { active: true, role: 'admin' }, select: { id: true } });
    const notifyUsers = [...new Set([doc.lead?.ownerId, ...admins.map(a => a.id)].filter(Boolean))];
    await Promise.all(notifyUsers.map(uidKey => tx.notification.upsert({
      where: { key: `pay_${payment.id}_${uidKey}` },
      update: {},
      create: {
        key: `pay_${payment.id}_${uidKey}`,
        userId: uidKey,
        kind: 'payment',
        leadId: doc.leadId,
        text: `UPI Payment ₹${applyAmt.toLocaleString('en-IN')} received from ${who} for ${doc.lead?.name || 'Lead'}${utr ? ` (UTR: ${utr})` : ''}`,
      },
    })));

    return { ok: true, paymentId: payment.id, documentId: targetDocId, leadId: doc.leadId, amount: applyAmt, paid: fullyPaid };
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status || 400 });
  }
  const mail = !result.duplicate ? await autoEmailPaidInvoice(result.documentId) : { emailed: false };
  return NextResponse.json({ ...result, emailed: mail.emailed, emailedTo: mail.to || '' });
}
