import { route } from '@/lib/server/auth';
import { db } from '@/lib/server/db';
import { scope } from '@/lib/server/services';
import { quotationPdfBuffer } from '@/lib/quotation-pdf';
import { sendCustomPdfMail } from '@/lib/server/mail';
import { findChat, sendMedia, sessionOf, wahaReady } from '@/lib/server/waha';
import { ApiError, bad, last10, now, uid } from '@/lib/server/util';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = route(async ({ user, url }) => {
  const leadIdFilter = String(url.searchParams.get('leadId') || '').trim();
  const [rows, scopedLeads] = await Promise.all([
    db.setting.findMany({ where: { key: { startsWith: 'quot:' } } }),
    db.lead.findMany({ where: scope(user), select: { id: true, name: true, phone: true, email: true } }),
  ]);
  const leadMap = new Map(scopedLeads.map(l => [l.id, l]));
  const quotations = rows
    .map(r => { try { return JSON.parse(r.value); } catch { return null; } })
    .filter(x => x && (!x.leadId || leadMap.has(x.leadId)) && (!leadIdFilter || x.leadId === leadIdFilter))
    .map(x => ({ ...x, lead: x.leadId ? (leadMap.get(x.leadId) || null) : null }))
    .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
  return { quotations };
});

export const POST = route(async ({ user, body }) => {
  const action = String(body.action || 'save');

  if (action === 'delete') {
    const id = String(body.id || '').trim();
    if (!id) throw bad('Quotation ID is required');
    await db.setting.deleteMany({ where: { key: `quot:${id}` } });
    return { ok: true };
  }

  const id = String(body.id || '').trim() || uid('qt_');
  const key = `quot:${id}`;
  const prevRow = await db.setting.findUnique({ where: { key } });
  let prev = null;
  try { prev = prevRow ? JSON.parse(prevRow.value) : null; } catch {}

  const leadId = String(body.leadId || prev?.leadId || '').trim();
  const lead = leadId ? await db.lead.findFirst({ where: { id: leadId, ...scope(user) } }) : null;
  if (leadId && !lead) throw new ApiError(404, 'Lead not found');

  const title = String(body.title || prev?.title || 'Software Development Quotation').trim().slice(0, 140);
  const amount = Math.max(0, Math.round(Number(body.amount ?? prev?.amount ?? 0) || 0));
  const html = String(body.html ?? prev?.html ?? '').slice(0, 120000);
  const plainText = String(body.plainText ?? prev?.plainText ?? '').slice(0, 60000);
  if (!html.trim() && !plainText.trim()) throw bad('Quotation content cannot be empty');

  const qObj = {
    id,
    leadId,
    leadName: lead?.name || prev?.leadName || '',
    title,
    amount,
    html,
    plainText,
    status: prev?.status || 'Draft',
    sentVia: prev?.sentVia || [],
    sentAt: prev?.sentAt || null,
    createdById: prev?.createdById || user.id,
    createdByName: prev?.createdByName || user.name || user.email,
    createdAt: prev?.createdAt || Date.now(),
    updatedAt: Date.now(),
  };

  await db.setting.upsert({
    where: { key },
    update: { value: JSON.stringify(qObj) },
    create: { key, value: JSON.stringify(qObj) },
  });

  if (action === 'save') {
    return { ok: true, quotation: { ...qObj, lead } };
  }

  if (action === 'send') {
    if (!lead) throw bad('Select a Lead before sending Quotation');
    const channel = String(body.channel || 'whatsapp'); // 'whatsapp' | 'email' | 'both'
    const pdfBuf = quotationPdfBuffer({ title, amount, leadName: lead.name, html, plainText });
    const slug = title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40) || 'Quotation';
    const fileName = `${slug}.pdf`;

    let waSent = false, emailed = false, emailedTo = '';
    const errors = [];

    if (channel === 'whatsapp' || channel === 'both') {
      try {
        if (!wahaReady()) throw new Error('WhatsApp Web server not configured');
        const p10 = last10(lead.phone);
        if (p10.length !== 10) throw new Error('Lead has no valid 10-digit WhatsApp number');
        const S = sessionOf(user.id);
        const chatId = await findChat(S, p10).catch(() => '') || `91${p10}@c.us`;
        const caption = [
          `Hello *${lead.name || 'ji'}*,`,
          `Please find attached our quotation: *${title}*${amount > 0 ? `\n*Quotation Value:* ₹${amount.toLocaleString('en-IN')}` : ''}`,
          'Please review and let us know if you have any questions. — *StarChain Labs*',
        ].join('\n');
        await sendMedia(S, chatId, { data: pdfBuf.toString('base64'), mime: 'application/pdf', name: fileName }, caption);
        waSent = true;
      } catch (e) {
        errors.push(`WhatsApp: ${e?.message || 'failed'}`);
        if (channel === 'whatsapp') throw new ApiError(400, e?.message || 'WhatsApp send failed');
      }
    }

    if (channel === 'email' || channel === 'both') {
      const to = String(body.to || lead.email || '').trim();
      try {
        const res = await sendCustomPdfMail({
          to,
          subject: `${title} — StarChain Labs`,
          text: `Hello ${lead.name || 'ji'},\n\nPlease find attached our quotation "${title}"${amount > 0 ? ` (Value: INR ${amount.toLocaleString('en-IN')})` : ''}.\n\nRegards,\nStarChain Labs`,
          html: `<div style="font-family:Arial,sans-serif;max-width:540px"><p>Hello <b>${lead.name || 'ji'}</b>,</p><p>Please find attached our quotation: <b>${title}</b>${amount > 0 ? ` (Quotation Value: <b>₹${amount.toLocaleString('en-IN')}</b>)` : ''}.</p><p>Regards,<br/><b>StarChain Labs</b></p></div>`,
          filename: fileName,
          pdfBuf,
          senderId: user.id,
        });
        emailed = true;
        emailedTo = res.to;
      } catch (e) {
        errors.push(`Email: ${e?.message || 'failed'}`);
        if (channel === 'email') throw e;
      }
    }

    if (!waSent && !emailed) throw new ApiError(400, errors.join(' | ') || 'Failed to send quotation');

    const via = [...new Set([...(qObj.sentVia || []), ...(waSent ? ['WhatsApp'] : []), ...(emailed ? ['Email'] : [])])];
    qObj.status = 'Sent';
    qObj.sentVia = via;
    qObj.sentAt = Date.now();
    await db.setting.update({ where: { key }, data: { value: JSON.stringify(qObj) } });

    await db.activity.create({
      data: {
        id: uid('a'),
        leadId: lead.id,
        type: 'note',
        text: `Quotation "${title}"${amount > 0 ? ` (₹${amount.toLocaleString('en-IN')})` : ''} sent via ${[waSent ? 'WhatsApp' : '', emailed ? `Email (${emailedTo})` : ''].filter(Boolean).join(' & ')}`,
        source: 'quotation_sent',
        byId: user.id,
        byName: user.name || user.email,
        u: BigInt(now()),
      },
    }).catch(() => {});

    return { ok: true, quotation: { ...qObj, lead }, waSent, emailed, emailedTo, warnings: errors };
  }

  throw bad('Unknown quotation action');
});
