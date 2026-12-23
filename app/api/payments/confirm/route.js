import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { db } from '@/lib/server/db';
import { geminiAnalyzeImage } from '@/lib/server/wa-brain';
import { getSetting, parseAiQrConfig } from '@/lib/server/services';
import { uploadPaymentScreenshotToDrive } from '@/lib/server/ext';
import { UPI_ID } from '@/lib/upi';
import { now, uid } from '@/lib/server/util';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const SHOT_DIR = path.resolve(process.cwd(), 'data', 'payment-screenshots');

async function getExpectedUpis() {
  const qrCfg = parseAiQrConfig(await getSetting('aiQrConfig'));
  const upis = (qrCfg.qrs || []).filter(q => q.category === 'upi' && q.upiId).map(q => q.upiId);
  return [...new Set([UPI_ID, ...upis].filter(Boolean))];
}

function parseDataUrl(dataUrl) {
  const m = String(dataUrl || '').match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/i);
  if (!m) return null;
  const mime = m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase();
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  return { mime, ext, base64: m[2], buf: Buffer.from(m[2], 'base64') };
}

export async function GET(req) {
  const id = String(new URL(req.url).searchParams.get('id') || '').trim();
  if (!id) return NextResponse.json({ error: 'Document ID required' }, { status: 400 });
  const [doc, reqRows] = await Promise.all([
    db.document.findUnique({
      where: { id },
      include: { lead: { select: { id: true, name: true, email: true } }, payments: { orderBy: { at: 'desc' } } },
    }),
    db.setting.findMany({ where: { key: { startsWith: 'payreq:' } } }),
  ]);
  if (!doc) return NextResponse.json({ error: 'Document not found' }, { status: 404 });
  const isDone = doc.status === 'Paid' || doc.status === 'Converted';
  const paid = isDone ? doc.amount : doc.payments.reduce((s, p) => s + p.amount, 0);
  const pendingReq = reqRows
    .map(r => { try { return JSON.parse(r.value); } catch { return null; } })
    .find(x => x && x.documentId === doc.id && x.status === 'Pending') || null;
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
    pendingRequest: pendingReq ? { id: pendingReq.id, status: pendingReq.status, utr: pendingReq.utr, amount: pendingReq.amount, createdAt: pendingReq.createdAt } : null,
  });
}

export async function POST(req) {
  let body = {};
  try { body = await req.json(); } catch {}
  const action = String(body.action || 'submit');
  const id = String(body.documentId || '').trim();
  if (!id) return NextResponse.json({ error: 'Document ID is required' }, { status: 400 });

  const doc = await db.document.findUnique({
    where: { id },
    include: { lead: { select: { id: true, name: true, email: true, ownerId: true } }, payments: true },
  });
  if (!doc) return NextResponse.json({ error: 'Estimate/Invoice not found' }, { status: 404 });

  const parsedImg = parseDataUrl(body.imageData);
  if (!parsedImg || parsedImg.buf.length < 200) {
    return NextResponse.json({ error: 'Please upload a valid payment screenshot image (PNG/JPG/WEBP).' }, { status: 400 });
  }
  if (parsedImg.buf.length > 6 * 1024 * 1024) {
    return NextResponse.json({ error: 'Screenshot is too large (max 6 MB).' }, { status: 400 });
  }

  const expectedUpis = await getExpectedUpis();
  const scan = await geminiAnalyzeImage({
    base64: parsedImg.base64,
    mimeType: parsedImg.mime,
    leadName: doc.lead?.name || 'Client',
    caption: `${doc.type} #${doc.id} for ₹${doc.amount}`,
    expectedUpis,
  });

  if (action === 'scan') {
    return NextResponse.json({ ok: true, scan });
  }

  if (!scan.isPaymentReceipt) {
    return NextResponse.json({
      error: `Galat screenshot: ${scan.summary || 'Ye valid successful payment screenshot nahi hai.'} Kripya successful payment receipt upload karein.`,
      scan,
    }, { status: 400 });
  }

  const payerName = String(body.payerName || '').trim().slice(0, 80) || scan.payerName || doc.lead?.name || 'Client';
  const payerEmail = String(body.email || '').trim().toLowerCase().slice(0, 120);
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payerEmail) ? payerEmail : (doc.lead?.email || '');
  const paid = doc.payments.reduce((s, p) => s + p.amount, 0);
  const left = Math.max(0, doc.amount - paid);
  const amt = scan.amount > 0 ? scan.amount : (left || doc.amount);
  const utr = scan.utr || '';

  const reqId = uid('payreq_');
  const fileName = `${doc.id}_${reqId}.${parsedImg.ext}`;
  let screenshotUrl = '';
  try {
    fs.mkdirSync(SHOT_DIR, { recursive: true });
    fs.writeFileSync(path.join(SHOT_DIR, fileName), parsedImg.buf);
    screenshotUrl = `/api/payments/screenshot/${encodeURIComponent(fileName)}`;
  } catch {}

  let driveUrl = '';
  try {
    const drv = await uploadPaymentScreenshotToDrive(parsedImg.buf, fileName, parsedImg.mime);
    driveUrl = drv?.webViewLink || '';
  } catch (e) {
    console.log('[payments/confirm] Drive upload skipped:', e.message);
  }

  const reqObj = {
    id: reqId,
    leadId: doc.leadId,
    documentId: doc.id,
    amount: amt,
    utr,
    method: 'UPI',
    payerName,
    payerEmail: validEmail,
    status: 'Pending',
    screenshotUrl,
    driveUrl,
    scan,
    createdAt: Date.now(),
  };

  await db.setting.create({ data: { key: `payreq:${reqId}`, value: JSON.stringify(reqObj) } });

  if (validEmail && !doc.lead?.email) {
    await db.lead.update({ where: { id: doc.leadId }, data: { email: validEmail, u: BigInt(now()) } }).catch(() => {});
  }

  const t = BigInt(now());
  await db.activity.create({
    data: {
      id: uid('a'),
      leadId: doc.leadId,
      type: 'payment',
      text: `Payment screenshot submitted by ${payerName} (₹${amt.toLocaleString('en-IN')}${utr ? ` • UTR: ${utr}` : ''}) — Pending Admin Approval`,
      source: 'upi_screenshot_submit',
      byName: payerName,
      u: t,
    },
  }).catch(() => {});

  const notifyUid = doc.lead?.ownerId || (await db.user.findFirst({ where: { role: 'admin', active: true }, select: { id: true } }))?.id;
  if (notifyUid) {
    await db.notification.create({
      data: {
        key: `payreq:${reqId}`,
        userId: notifyUid,
        kind: 'payment',
        leadId: doc.leadId,
        text: `Payment verification pending: ${doc.lead?.name || payerName} ₹${amt.toLocaleString('en-IN')}${utr ? ` • UTR: ${utr}` : ''}`,
      },
    }).catch(() => {});
  }

  return NextResponse.json({
    ok: true,
    pending: true,
    requestId: reqId,
    driveUrl,
    screenshotUrl,
    scan,
  });
}
