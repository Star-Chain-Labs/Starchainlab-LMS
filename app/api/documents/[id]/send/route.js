import QRCode from 'qrcode';
import { route } from '@/lib/server/auth';
import { ApiError, last10 } from '@/lib/server/util';
import { db } from '@/lib/server/db';
import { sendInvoiceMail } from '@/lib/server/mail';
import { scope } from '@/lib/server/services';
import { docPdfBuffer } from '@/lib/pdf';
import { UPI_ID, upiPayUrl } from '@/lib/upi';
import { findChat, sendMedia, sessionOf, wahaReady } from '@/lib/server/waha';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

async function sendDocViaWaWeb({ userId, doc, lead, payments = [], baseUrl = '' }) {
  const p = last10(lead?.phone);
  if (p.length !== 10) throw new ApiError(400, 'Lead phone number must be 10 digits');
  if (!wahaReady()) throw new ApiError(400, 'WhatsApp Web (WAHA) is not configured');

  const isEst = doc.type === 'Estimate';
  const paid = payments.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const due = Math.max(0, (Number(doc.amount) || 0) - paid);
  let qrData = '';
  if ((isEst || due > 0) && doc.status !== 'Paid') {
    qrData = await QRCode.toDataURL(upiPayUrl({ doc, lead, amount: due || doc.amount }), { width: 220, margin: 1 }).catch(() => '');
  }
  const pdfBuf = await docPdfBuffer({ doc, lead, ownerName: lead?.owner?.name || '', qrData, payments });
  const safe = String(lead?.name || 'Client').replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'Client';
  const filename = `${doc.type || 'Document'}_${safe}.pdf`;

  const amt = '₹' + Number(doc.amount || 0).toLocaleString('en-IN');
  const payLink = baseUrl && doc?.id ? `${baseUrl.replace(/\/+$/, '')}/pay/${encodeURIComponent(doc.id)}` : '';
  const status = doc.status === 'Draft' ? 'Sent' : (doc.status || 'Sent');
  const caption = isEst
    ? [
        `Hello *${lead?.name || 'there'}*, 👋`,
        `Here is your official *Estimate PDF* from *StarChain Labs* (*${amt}*).`,
        `📄 *Ref:* ${doc.id}`,
        `💳 *Pay via UPI:* \`${UPI_ID}\``,
        ...(payLink ? [`🔗 *Pay & Confirm Online:* ${payLink}`] : []),
      ].join('\n')
    : [
        `Hello *${lead?.name || 'there'}*, 👋`,
        `Here is your official *Invoice PDF* from *StarChain Labs* (*${amt}* · *${status}*).`,
        `🧾 *Invoice No:* ${doc.id}`,
        ...(due > 0 && payLink ? [`🔗 *Pay & Confirm Online:* ${payLink}`] : []),
      ].join('\n');

  const S = sessionOf(userId);
  const chatId = (await findChat(S, `91${p}`).catch(() => '')) || `91${p}@c.us`;
  await sendMedia(S, chatId, { data: pdfBuf.toString('base64'), mime: 'application/pdf', name: filename }, caption);
  return { ok: true, filename, chatId };
}

export const POST = route(async ({ user, params, body, url }) => {
  const doc = await db.document.findFirst({
    where: { id: String(params.id || ''), lead: scope(user) },
    include: {
      lead: { include: { owner: { select: { name: true, email: true } } } },
      payments: { orderBy: { at: 'desc' } },
    },
  });
  if (!doc) throw new ApiError(404, 'Document not found');

  const channel = String(body?.channel || 'email').toLowerCase();
  const bodyTo = String(body?.to || '').trim();
  const paymentId = String(body?.paymentId || '').trim();
  const refPayments = paymentId
    ? await db.payment.findMany({ where: { id: paymentId, leadId: doc.leadId } })
    : (doc.payments || []);
  const to = bodyTo || doc.lead?.email || doc.lead?.owner?.email || user.email;
  if (bodyTo && doc.lead && !doc.lead.email) {
    try { await db.lead.update({ where: { id: doc.lead.id }, data: { email: bodyTo } }); } catch {}
  }

  const sendDoc = doc.status === 'Draft'
    ? await db.document.update({ where: { id: doc.id }, data: { status: 'Sent', u: BigInt(Date.now()) } })
    : doc;
  if (doc.type === 'Estimate' && doc.leadId) {
    const { autoAdvanceStage } = await import('@/lib/server/pipeline-auto');
    await autoAdvanceStage(db, {
      leadId: doc.leadId,
      targetStage: 'Proposal',
      reason: `Estimate #${doc.id} sent`,
      userId: user.id,
      byName: user.name || user.email || 'Auto Pipeline',
    }).catch(() => {});
  }

  const baseUrl = (process.env.APP_URL || '').trim() || url?.origin || '';
  const out = { ok: true };
  const tasks = [];

  if (channel === 'email' || channel === 'both') {
    tasks.push(
      sendInvoiceMail({ to, doc: sendDoc, lead: doc.lead, owner: doc.lead?.owner, senderUid: user.id })
        .then((mailRes) => Object.assign(out, mailRes))
    );
  }
  if (channel === 'whatsapp' || channel === 'both') {
    tasks.push(
      sendDocViaWaWeb({ userId: user.id, doc: sendDoc, lead: doc.lead, payments: refPayments, baseUrl })
        .then((waRes) => {
          out.waSent = true;
          out.waFile = waRes.filename;
        })
        .catch((e) => {
          if (channel === 'whatsapp') throw e;
          out.waSent = false;
          out.waError = e?.message || 'WhatsApp Web send failed';
        })
    );
  }
  await Promise.all(tasks);
  return out;
});
