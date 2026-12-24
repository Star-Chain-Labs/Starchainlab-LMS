import { route } from '@/lib/server/auth';
import { db } from '@/lib/server/db';
import { scope } from '@/lib/server/services';
import { autoEmailPaidInvoice } from '@/lib/server/mail';
import { bad, now, uid } from '@/lib/server/util';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = route(async ({ user, url }) => {
  const leadIdFilter = String(url.searchParams.get('leadId') || '').trim();
  const [rows, scopedLeads] = await Promise.all([
    db.setting.findMany({ where: { key: { startsWith: 'payreq:' } } }),
    db.lead.findMany({ where: scope(user), select: { id: true, name: true, phone: true, email: true } }),
  ]);
  const leadMap = new Map(scopedLeads.map(l => [l.id, l]));
  const parsed = rows
    .map(r => { try { return JSON.parse(r.value); } catch { return null; } })
    .filter(x => x && leadMap.has(x.leadId) && (!leadIdFilter || x.leadId === leadIdFilter));

  const docIds = [...new Set(parsed.map(x => x.documentId).filter(Boolean))];
  const docs = docIds.length
    ? await db.document.findMany({ where: { id: { in: docIds } }, select: { id: true, type: true, amount: true, status: true } })
    : [];
  const docMap = new Map(docs.map(d => [d.id, d]));

  const requests = parsed
    .map(x => ({
      ...x,
      lead: leadMap.get(x.leadId) || null,
      document: docMap.get(x.documentId) || null,
    }))
    .sort((a, b) => {
      if (a.status === 'Pending' && b.status !== 'Pending') return -1;
      if (a.status !== 'Pending' && b.status === 'Pending') return 1;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });

  return { requests };
});

export const POST = route(async ({ user, body }) => {
  const action = String(body.action || '');
  const id = String(body.id || '').trim();
  if (!id) throw bad('Request ID is required');
  const key = `payreq:${id}`;
  const row = await db.setting.findUnique({ where: { key } });
  if (!row) throw bad('Payment request not found');
  let reqObj;
  try { reqObj = JSON.parse(row.value); } catch { throw bad('Invalid payment request data'); }

  if (action === 'reject') {
    if (reqObj.status !== 'Pending') throw bad(`Already ${reqObj.status}`);
    const reason = String(body.reason || 'Payment could not be verified').trim().slice(0, 200);
    reqObj.status = 'Rejected';
    reqObj.rejectReason = reason;
    reqObj.reviewedAt = Date.now();
    reqObj.reviewedBy = user.name || user.email;
    await db.setting.update({ where: { key }, data: { value: JSON.stringify(reqObj) } });
    await db.activity.create({
      data: {
        id: uid('a'),
        leadId: reqObj.leadId,
        type: 'payment',
        text: `Payment verification rejected (${reqObj.utr ? `UTR: ${reqObj.utr} • ` : ''}${reason})`,
        source: 'payment_rejected',
        byId: user.id,
        byName: user.name || user.email,
        u: BigInt(now()),
      },
    }).catch(() => {});
    return { ok: true, request: reqObj };
  }

  if (action === 'approve') {
    if (reqObj.status === 'Approved') return { ok: true, request: reqObj, duplicate: true };
    const overrideAmt = Math.round(Number(body.amount || reqObj.amount || 0));
    const t = BigInt(now());

    const txRes = await db.$transaction(async (tx) => {
      const doc = await tx.document.findUnique({
        where: { id: reqObj.documentId },
        include: { lead: { select: { id: true, name: true, email: true } }, payments: true },
      });
      if (!doc) throw bad('Estimate/Invoice not found');

      const paid = doc.payments.reduce((s, p) => s + p.amount, 0);
      const left = Math.max(0, doc.amount - paid);
      const applyAmt = left > 0 ? Math.min(overrideAmt || left, left) : (overrideAmt || doc.amount);
      let targetDocId = doc.id;
      const fullyPaid = left === 0 || applyAmt >= left;

      if (doc.type === 'Estimate' && fullyPaid && doc.status !== 'Converted') {
        await tx.document.update({ where: { id: doc.id }, data: { status: 'Converted', u: t } });
        const inv = await tx.document.create({
          data: { id: uid('d'), leadId: doc.leadId, type: 'Invoice', amount: doc.amount, status: 'Paid', paidAt: new Date(), u: t },
        });
        targetDocId = inv.id;
        await tx.payment.updateMany({ where: { documentId: doc.id }, data: { documentId: inv.id, u: t } });
      } else if (doc.type === 'Invoice' && fullyPaid && doc.status !== 'Paid') {
        await tx.document.update({ where: { id: doc.id }, data: { status: 'Paid', paidAt: new Date(), u: t } });
      }

      if (reqObj.payerEmail && !doc.lead?.email) {
        await tx.lead.update({
          where: { id: doc.leadId },
          data: { email: reqObj.payerEmail, u: t },
        });
      }
      const { autoAdvanceStage } = await import('@/lib/server/pipeline-auto');
      await autoAdvanceStage(tx, {
        leadId: doc.leadId,
        targetStage: 'Won',
        reason: `Payment ₹${applyAmt.toLocaleString('en-IN')} approved${reqObj.utr ? ` (UTR: ${reqObj.utr})` : ''}`,
        userId: user.id,
        byName: user.name || 'Admin',
      });

      const utrTag = reqObj.utr ? ` • UTR: ${reqObj.utr}` : '';
      const note = `Approved by ${user.name || 'Admin'} (${reqObj.payerName || 'Client'}${utrTag})`.slice(0, 300);
      const payId = reqObj.utr ? `p_utr_${reqObj.utr}_${reqObj.id.slice(-4)}` : uid('p');
      await tx.payment.create({
        data: {
          id: payId,
          leadId: doc.leadId,
          documentId: targetDocId,
          amount: applyAmt,
          method: reqObj.method || 'UPI',
          note,
          byId: user.id,
          u: t,
        },
      });

      await tx.activity.create({
        data: {
          id: uid('a'),
          leadId: doc.leadId,
          type: 'payment',
          text: `Payment ₹${applyAmt.toLocaleString('en-IN')} approved${utrTag} — Invoice Paid`,
          source: 'payment_approved',
          byId: user.id,
          byName: user.name || user.email,
          u: t,
        },
      });

      return { targetDocId };
    });

    const mail = await autoEmailPaidInvoice(txRes.targetDocId).catch(() => ({ emailed: false }));
    reqObj.status = 'Approved';
    reqObj.approvedDocId = txRes.targetDocId;
    reqObj.reviewedAt = Date.now();
    reqObj.reviewedBy = user.name || user.email;
    reqObj.emailed = !!mail?.emailed;
    reqObj.emailedTo = mail?.to || '';
    await db.setting.update({ where: { key }, data: { value: JSON.stringify(reqObj) } });

    return { ok: true, request: reqObj, emailed: !!mail?.emailed, emailedTo: mail?.to || '' };
  }

  throw bad('Unknown action');
}, { role: 'admin' });
