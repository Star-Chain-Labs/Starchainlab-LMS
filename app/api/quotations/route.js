import { route } from '@/lib/server/auth';
import { db } from '@/lib/server/db';
import { scope } from '@/lib/server/services';
import { quotationPdfBuffer } from '@/lib/quotation-pdf';
import { sendCustomPdfMail } from '@/lib/server/mail';
import { uploadFileToDriveSubfolder } from '@/lib/server/ext';
import { brainReady, brainReply } from '@/lib/server/wa-brain';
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

  if (action === 'ai_format') {
    if (!brainReady()) throw bad('AI key not configured');
    const rawText = String(body.plainText || body.html || '').trim().slice(0, 20000);
    if (!rawText) throw bad('Paste some quotation text first');
    const system = [
      'You are a document formatting assistant.',
      'Convert the user pasted quotation into clean, semantic HTML for an A4 PDF quotation.',
      'Use ONLY <h1>, <h2>, <h3>, <p>, <ul>, <ol>, <li>, <table>, <tr>, <th>, <td>, <b>.',
      'Keep ALL original text, numbers, prices, modules, and bullet points intact — do NOT summarize or remove details.',
      'Ensure clean paragraphs and bullet points so lines never break awkwardly. Return ONLY raw HTML (no markdown code fences).',
    ].join('\n');
    const formatted = await brainReply({ system, history: [], user: rawText, temperature: 0.1, maxTokens: 3500 });
    const cleanHtml = String(formatted || '').replace(/^```(?:html)?\s*/i, '').replace(/\s*```$/i, '').trim();
    return { ok: true, html: cleanHtml };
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

  const safeLead = lead ? { id: lead.id, name: lead.name, phone: lead.phone, email: lead.email } : null;

  if (action === 'save') {
    return { ok: true, quotation: { ...qObj, lead: safeLead } };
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
          `Hello *${lead.name || 'ji'}*, 👋`,
          '',
          'Greetings from *StarChain Labs*! 🚀',
          `Please find attached your official quotation: *${title}*`,
          amount > 0 ? `💰 *Quotation Value:* ₹${amount.toLocaleString('en-IN')}` : '',
          '',
          'Kindly review the proposal & let us know if you would like to schedule a quick discussion.',
          '',
          'Warm regards,',
          '*StarChain Labs* | www.starchainlabs.com',
        ].filter((v, i, a) => v !== '' || (i > 0 && a[i - 1] !== '')).join('\n');
        await sendMedia(S, chatId, { data: pdfBuf.toString('base64'), mime: 'application/pdf', name: fileName }, caption);
        waSent = true;
      } catch (e) {
        errors.push(`WhatsApp: ${e?.message || 'failed'}`);
        if (channel === 'whatsapp') throw new ApiError(400, e?.message || 'WhatsApp send failed');
      }
    }

    if (channel === 'email' || channel === 'both') {
      const to = String(body.to || lead.email || '').trim();
      const cc = String(body.cc || '').trim();
      const bcc = String(body.bcc || '').trim();
      const subject = String(body.subject || `${title} — StarChain Labs`).trim();
      const customText = String(body.emailBody || '').trim() || [
        `Hello ${lead.name || 'ji'},`,
        '',
        'Greetings from StarChain Labs!',
        `Please find attached our official quotation for "${title}"${amount > 0 ? ` (Quotation Value: INR ${amount.toLocaleString('en-IN')})` : ''}.`,
        '',
        'Kindly review the proposal and let us know if you have any questions or would like to proceed.',
        '',
        'Warm regards,',
        'StarChain Labs',
        'www.starchainlabs.com | +91 7974653513',
      ].join('\n');
      const htmlBody = `<div style="font-family:'Segoe UI',Arial,sans-serif;max-width:580px;line-height:1.6;color:#1e293b">${customText.split('\n').map(l => l ? `<p style="margin:0 0 8px">${l.replace(/</g, '&lt;')}</p>` : '<br/>').join('')}</div>`;
      try {
        const res = await sendCustomPdfMail({
          to, cc, bcc, subject, text: customText, html: htmlBody,
          filename: fileName, pdfBuf, senderId: user.id,
        });
        emailed = true;
        emailedTo = res.to;
      } catch (e) {
        errors.push(`Email: ${e?.message || 'failed'}`);
        if (channel === 'email') throw e;
      }
    }

    if (!waSent && !emailed) throw new ApiError(400, errors.join(' | ') || 'Failed to send quotation');

    // Sync to Billing (Estimate Document) + Lead (email & value) so record stays consistent everywhere
    const t = BigInt(now());
    let docId = prev?.documentId || '';
    if (amount > 0) {
      if (docId) {
        await db.document.updateMany({ where: { id: docId, status: { in: ['Draft', 'Sent'] } }, data: { amount, status: 'Sent', u: t } }).catch(() => {});
      } else {
        const createdDoc = await db.document.create({
          data: { id: uid('d'), leadId: lead.id, type: 'Estimate', amount, status: 'Sent', createdById: user.id, u: t },
        }).catch(() => null);
        if (createdDoc?.id) docId = createdDoc.id;
      }
    }
    const leadPatch = { u: t };
    if (emailedTo && !lead.email) leadPatch.email = emailedTo.toLowerCase();
    if (amount > 0) leadPatch.value = amount;
    await db.lead.update({ where: { id: lead.id }, data: leadPatch }).catch(() => {});
    const { autoAdvanceStage } = await import('@/lib/server/pipeline-auto');
    await autoAdvanceStage(db, {
      leadId: lead.id,
      targetStage: 'Proposal',
      reason: `Quotation "${title}" sent`,
      userId: user.id,
      byName: user.name || user.email || 'Auto Pipeline',
    }).catch(() => {});

    const via = [...new Set([...(qObj.sentVia || []), ...(waSent ? ['WhatsApp'] : []), ...(emailed ? ['Email'] : [])])];
    qObj.status = 'Sent';
    qObj.sentVia = via;
    qObj.sentAt = Date.now();
    if (docId) qObj.documentId = docId;
    try {
      const drv = await uploadFileToDriveSubfolder(pdfBuf, `${id}_${fileName}`, 'application/pdf', 'quotation');
      if (drv?.webViewLink) qObj.driveUrl = drv.webViewLink;
    } catch (e) {
      console.log('[quotations] Drive upload skipped:', e.message);
    }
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

    return { ok: true, quotation: { ...qObj, lead: safeLead }, waSent, emailed, emailedTo, warnings: errors };
  }

  throw bad('Unknown quotation action');
});
