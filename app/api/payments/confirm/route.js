import { NextResponse } from 'next/server';
import { db } from '@/lib/server/db';
import { autoEmailPaidInvoice } from '@/lib/server/mail';
import { now, uid } from '@/lib/server/util';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req) {
  const id = String(new URL(req.url).searchParams.get('id') || '').trim();
  if (!id) return NextResponse.json({ error: 'Document ID required' }, { status: 400 });
  const doc = await db.document.findUnique({
    where: { id },
    include: { lead: { select: { id: true, name: true, email: true } }, payments: { orderBy: { at: 'desc' } } },
  });
  if (!doc) return NextResponse.json({ error: 'Document not found' }, { status: 404 });
  const isDone = doc.status === 'Paid' || doc.status === 'Converted';
  const paid = isDone ? doc.amount : doc.payments.reduce((s, p) => s + p.amount, 0);
  return NextResponse.json({
    id: doc.id,
    type: doc.type,
    amount: doc.amount,
    paid,
    left: isDone ? 0 : Math.max(0, doc.amount - paid),
    status: doc.status,
    at: doc.at.toISOString(),
    leadName: doc.lead?.name || 'Client',
    leadEmail: doc.lead?.email || '',
  });
}

export async function POST(req) {
  let body = {};
  try { body = await req.json(); } catch {}
  const id = String(body.documentId || '').trim();
  const utr = String(body.utr || '').replace(/\s+/g, '').trim();
  const payerName = String(body.payerName || '').trim().slice(0, 80);
  const payerEmail = String(body.email || '').trim().toLowerCase().slice(0, 120);
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payerEmail) ? payerEmail : '';
  const amountIn = Math.round(Number(body.amount || 0));

  if (!id) return NextResponse.json({ error: 'Document ID is required' }, { status: 400 });
  if (!/^[a-zA-Z0-9]{8,24}$/.test(utr)) {
    return NextResponse.json({ error: 'Enter a valid 12-digit UPI UTR / Transaction Ref No.' }, { status: 400 });
  }

  const result = await db.$transaction(async (tx) => {
    const existing = await tx.payment.findUnique({ where: { id: `p_utr_${utr}` } });
    if (existing) return { ok: true, duplicate: true, documentId: existing.documentId, amount: existing.amount };

    const doc = await tx.document.findUnique({
      where: { id },
      include: { lead: { select: { id: true, name: true, ownerId: true } }, payments: true },
    });
    if (!doc) return { ok: false, status: 404, error: 'Estimate/Invoice not found' };
    if (doc.status === 'Converted') return { ok: false, status: 400, error: 'Already converted to Invoice' };

    const paid = doc.payments.reduce((s, p) => s + p.amount, 0);
    const left = Math.max(0, doc.amount - paid);
    if (left === 0 || doc.status === 'Paid') return { ok: true, duplicate: true, documentId: doc.id, amount: 0 };

    const applyAmt = amountIn > 0 ? Math.min(amountIn, left) : left;
    const who = payerName || doc.lead?.name || 'Client';
    const note = `Paid by ${who} • UTR: ${utr}`.slice(0, 300);
    const t = BigInt(now());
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
      await tx.lead.update({ where: { id: doc.leadId }, data: { stage: 'Won', follow: '', ...(validEmail ? { email: validEmail } : {}), u: t } });
    } else if (validEmail) {
      await tx.lead.update({ where: { id: doc.leadId }, data: { email: validEmail, u: t } });
    }

    const payment = await tx.payment.create({
      data: { id: `p_utr_${utr}`, leadId: doc.leadId, documentId: targetDocId, amount: applyAmt, method: 'UPI', note, u: t },
    });

    await tx.activity.create({
      data: {
        id: uid('a'),
        leadId: doc.leadId,
        type: 'note',
        text: `UPI Payment ₹${applyAmt.toLocaleString('en-IN')} confirmed by ${who} (UTR: ${utr}) — ${fullyPaid ? 'Invoice Generated & Paid' : `₹${left - applyAmt} remaining`}`,
        source: 'manual',
        byName: 'UPI Self-Confirm',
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
        text: `UPI Payment ₹${applyAmt.toLocaleString('en-IN')} received from ${who} for ${doc.lead?.name || 'Lead'} (UTR: ${utr})`,
      },
    })));

    return { ok: true, paymentId: payment.id, documentId: targetDocId, amount: applyAmt, paid: fullyPaid };
  });

  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status || 400 });
  const mail = !result.duplicate ? await autoEmailPaidInvoice(result.documentId) : { emailed: false };
  return NextResponse.json({ ...result, emailed: mail.emailed, emailedTo: mail.to || '' });
}
