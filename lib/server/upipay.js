import crypto from 'crypto';
import { UPIPay } from 'upipay';
import { db } from './db.js';
import { ApiError, last10 } from './util.js';

export const UPI_TOKEN_PREFIX = 'up_';

export function isUpiLinkToken(val) {
  return typeof val === 'string' && /^up_[A-Za-z0-9_-]{16,}$/.test(val.trim());
}

export function generateUpiLinkToken() {
  return UPI_TOKEN_PREFIX + crypto.randomBytes(24).toString('base64url');
}

export function generateOrderId() {
  return `ORD_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
}

export function rupeesToPaiseInt(rupees) {
  const n = Number(rupees);
  if (!Number.isFinite(n) || n <= 0) throw new ApiError(400, 'Amount must be greater than 0');
  const paise = Math.round(n * 100);
  if (paise < 100) throw new ApiError(400, 'Minimum payment amount is ₹1');
  return paise;
}

export function getPublicBaseUrl() {
  const raw = String(process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
  if (!raw || !/^https?:\/\//i.test(raw)) {
    throw new ApiError(500, 'PUBLIC_BASE_URL must be configured in .env (e.g. https://yourdomain.com)');
  }
  return raw;
}

export function getPhonePeConfig() {
  const clientId = String(process.env.PHONEPE_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.PHONEPE_CLIENT_SECRET || '').trim();
  const clientVersion = String(process.env.PHONEPE_CLIENT_VERSION || '1').trim() || '1';
  const webhookUsername = String(process.env.PHONEPE_WEBHOOK_USERNAME || '').trim();
  const webhookPassword = String(process.env.PHONEPE_WEBHOOK_PASSWORD || '').trim();
  const environment = String(process.env.PHONEPE_ENV || 'sandbox').trim().toLowerCase() === 'production'
    ? 'production'
    : 'sandbox';
  return { clientId, clientSecret, clientVersion, webhookUsername, webhookPassword, environment };
}

let cachedClient = null;
let cachedKey = '';

export function getUpipayClient() {
  const cfg = getPhonePeConfig();
  if (!cfg.clientId || !cfg.clientSecret) {
    throw new ApiError(500, 'PhonePe V2 credentials (PHONEPE_CLIENT_ID, PHONEPE_CLIENT_SECRET) are not configured');
  }
  const key = `${cfg.environment}:${cfg.clientId}:${cfg.clientSecret}:${cfg.clientVersion}:${cfg.webhookUsername}:${cfg.webhookPassword}`;
  if (cachedClient && cachedKey === key) return cachedClient;
  cachedClient = new UPIPay({
    provider: 'phonepe-v2',
    environment: cfg.environment,
    credentials: {
      clientId: cfg.clientId,
      clientSecret: cfg.clientSecret,
      clientVersion: cfg.clientVersion,
      ...(cfg.webhookUsername ? { webhookUsername: cfg.webhookUsername } : {}),
      ...(cfg.webhookPassword ? { webhookPassword: cfg.webhookPassword } : {}),
    },
  });
  cachedKey = key;
  return cachedClient;
}

async function notifyAdmins(tx, { key, leadId = null, text }) {
  try {
    const admins = await tx.user.findMany({ where: { role: 'admin', active: true }, select: { id: true } });
    await Promise.all(
      admins.map((a) =>
        tx.notification.upsert({
          where: { key: `${key}:${a.id}` },
          update: {},
          create: { key: `${key}:${a.id}`, userId: a.id, kind: 'payment', leadId, text },
        })
      )
    );
  } catch {}
}

export async function createAttemptAndOrder({ token, dbClient = db, upiClient = null } = {}) {
  const link = await dbClient.upiPaymentLink.findUnique({ where: { token: String(token || '').trim() } });
  if (!link) throw new ApiError(404, 'Payment link not found');
  if (link.status === 'PAID') throw new ApiError(409, 'This payment link has already been paid');

  const baseUrl = getPublicBaseUrl();
  const orderId = generateOrderId();
  const redirectUrl = `${baseUrl}/pay/${encodeURIComponent(link.token)}?orderId=${encodeURIComponent(orderId)}`;
  const callbackUrl = `${baseUrl}/api/upi/webhook`;

  const attempt = await dbClient.upiPaymentAttempt.create({
    data: {
      orderId,
      linkId: link.id,
      amountPaise: link.amountPaise,
      status: 'PENDING',
    },
  });

  const client = upiClient || getUpipayClient();
  try {
    const res = await client.createPayment({
      amount: link.amountPaise,
      orderId,
      customerPhone: last10(link.phone) || '9999999999',
      customerName: link.studentName,
      callbackUrl,
      redirectUrl,
      idempotencyKey: orderId,
      metadata: { linkId: link.id, course: link.course },
    });
    if (!res?.paymentUrl) throw new ApiError(502, 'PhonePe did not return a checkout URL');
    await dbClient.upiPaymentAttempt.update({
      where: { id: attempt.id },
      data: { transactionId: String(res.providerTransactionId || ''), providerState: 'CREATED' },
    });
    return { orderId, paymentUrl: res.paymentUrl };
  } catch (err) {
    await dbClient.upiPaymentAttempt.update({
      where: { id: attempt.id },
      data: { status: 'FAILED', providerState: String(err?.message || 'CREATE_FAILED').slice(0, 120), checkedAt: new Date() },
    }).catch(() => {});
    throw err instanceof ApiError ? err : new ApiError(502, err?.message || 'Failed to initiate PhonePe payment');
  }
}

export async function verifyAndFinalizeAttempt(orderId, { dbClient = db, upiClient = null } = {}) {
  const cleanOrderId = String(orderId || '').trim();
  if (!cleanOrderId) throw new ApiError(400, 'orderId is required');

  const attempt = await dbClient.upiPaymentAttempt.findUnique({
    where: { orderId: cleanOrderId },
    include: { link: true },
  });
  if (!attempt || !attempt.link) return { ok: false, notFound: true };

  if (attempt.status !== 'PENDING') {
    return {
      ok: true,
      orderId: attempt.orderId,
      status: attempt.status,
      linkStatus: attempt.link.status,
      transactionId: attempt.transactionId || '',
      paidAt: attempt.paidAt || attempt.link.paidAt || null,
      duplicatePayment: !!attempt.duplicatePayment,
      amountMismatch: !!attempt.amountMismatch,
    };
  }

  const client = upiClient || getUpipayClient();
  const expectedAmount = attempt.link.amountPaise;
  const now = new Date();

  let statusRes;
  let mismatchDetected = false;
  let receivedAmt = null;
  try {
    statusRes = await client.checkStatus(cleanOrderId, { expectedAmount });
    if (typeof statusRes?.amount === 'number' && statusRes.amount !== expectedAmount) {
      mismatchDetected = true;
      receivedAmt = statusRes.amount;
    }
  } catch (err) {
    const msg = String(err?.message || '');
    if (err?.code === 'AMOUNT_MISMATCH' || /amount\s*mismatch|expected\s*amount/i.test(msg)) {
      mismatchDetected = true;
      if (typeof err?.actualAmount === 'number') receivedAmt = err.actualAmount;
      else if (typeof err?.receivedAmount === 'number') receivedAmt = err.receivedAmount;
    } else {
      throw err;
    }
  }

  if (mismatchDetected) {
    await dbClient.$transaction(async (tx) => {
      const res = await tx.upiPaymentAttempt.updateMany({
        where: { id: attempt.id, status: 'PENDING' },
        data: {
          status: 'AMOUNT_MISMATCH',
          amountMismatch: true,
          receivedAmountPaise: typeof receivedAmt === 'number' ? receivedAmt : null,
          providerState: 'AMOUNT_MISMATCH',
          checkedAt: now,
        },
      });
      if (res.count === 1) {
        await tx.upiPaymentLink.update({
          where: { id: attempt.linkId },
          data: { amountMismatchFlag: true },
        });
        await notifyAdmins(tx, {
          key: `upi_mismatch:${attempt.orderId}`,
          text: `Amount mismatch on UPI payment for ${attempt.link.studentName} (${attempt.link.course}) — expected ₹${(expectedAmount / 100).toLocaleString('en-IN')}. Access NOT granted.`,
        });
      }
    });
    return {
      ok: true,
      orderId: attempt.orderId,
      status: 'AMOUNT_MISMATCH',
      linkStatus: attempt.link.status,
      transactionId: '',
      paidAt: null,
      duplicatePayment: false,
      amountMismatch: true,
    };
  }

  const normStatus = String(statusRes?.status || 'PENDING').toUpperCase();
  const txId = String(statusRes?.transactionId || '');
  const providerState = String(statusRes?.rawResponse?.state || normStatus);

  if (normStatus === 'SUCCESS') {
    const outcome = await dbClient.$transaction(async (tx) => {
      const attRes = await tx.upiPaymentAttempt.updateMany({
        where: { id: attempt.id, status: 'PENDING' },
        data: {
          status: 'SUCCESS',
          transactionId: txId,
          providerState,
          checkedAt: now,
          paidAt: now,
        },
      });

      if (attRes.count === 0) {
        const latest = await tx.upiPaymentAttempt.findUnique({ where: { id: attempt.id }, include: { link: true } });
        return {
          status: latest?.status || 'SUCCESS',
          linkStatus: latest?.link?.status || 'PAID',
          transactionId: latest?.transactionId || txId,
          paidAt: latest?.paidAt || now,
          duplicatePayment: !!latest?.duplicatePayment,
        };
      }

      const linkRes = await tx.upiPaymentLink.updateMany({
        where: { id: attempt.linkId, status: 'PENDING' },
        data: {
          status: 'PAID',
          paidAttemptId: attempt.id,
          paidAt: now,
          accessGrantedAt: now,
        },
      });

      if (linkRes.count === 1) {
        await tx.courseAccess.create({
          data: {
            linkId: attempt.linkId,
            phone: attempt.link.phone,
            course: attempt.link.course,
            orderId: attempt.orderId,
            transactionId: txId,
            grantedAt: now,
          },
        });
        await notifyAdmins(tx, {
          key: `upi_paid:${attempt.linkId}`,
          text: `UPI Payment Received: ₹${(expectedAmount / 100).toLocaleString('en-IN')} from ${attempt.link.studentName} for ${attempt.link.course}. Course access granted.`,
        });
        return { status: 'SUCCESS', linkStatus: 'PAID', transactionId: txId, paidAt: now, duplicatePayment: false };
      }

      // Another attempt for this same link already succeeded — flag for admin refund!
      await tx.upiPaymentAttempt.update({
        where: { id: attempt.id },
        data: { duplicatePayment: true },
      });
      await tx.upiPaymentLink.update({
        where: { id: attempt.linkId },
        data: { needsRefundReview: true, duplicatePaymentCount: { increment: 1 } },
      });
      await notifyAdmins(tx, {
        key: `upi_dup:${attempt.orderId}`,
        text: `DUPLICATE PAYMENT (Refund Needed): ${attempt.link.studentName} (${attempt.link.course}) paid ₹${(expectedAmount / 100).toLocaleString('en-IN')} again on order ${attempt.orderId}.`,
      });
      return { status: 'SUCCESS', linkStatus: 'PAID', transactionId: txId, paidAt: now, duplicatePayment: true };
    });

    return { ok: true, orderId: attempt.orderId, amountMismatch: false, ...outcome };
  }

  if (normStatus === 'FAILED') {
    await dbClient.upiPaymentAttempt.updateMany({
      where: { id: attempt.id, status: 'PENDING' },
      data: {
        status: 'FAILED',
        transactionId: txId,
        providerState,
        checkedAt: now,
      },
    });
    return {
      ok: true,
      orderId: attempt.orderId,
      status: 'FAILED',
      linkStatus: attempt.link.status,
      transactionId: txId,
      paidAt: null,
      duplicatePayment: false,
      amountMismatch: false,
    };
  }

  await dbClient.upiPaymentAttempt.updateMany({
    where: { id: attempt.id, status: 'PENDING' },
    data: { checkedAt: now, providerState },
  });
  return {
    ok: true,
    orderId: attempt.orderId,
    status: 'PENDING',
    linkStatus: attempt.link.status,
    transactionId: txId,
    paidAt: null,
    duplicatePayment: false,
    amountMismatch: false,
  };
}

export async function recheckPendingUpiAttempts({ dbClient = db, upiClient = null, limit = 25 } = {}) {
  const minAge = new Date(Date.now() - 10_000);
  const pending = await dbClient.upiPaymentAttempt.findMany({
    where: { status: 'PENDING', createdAt: { lt: minAge } },
    orderBy: { createdAt: 'asc' },
    take: limit,
    select: { orderId: true },
  });
  const results = [];
  for (const row of pending) {
    try {
      const r = await verifyAndFinalizeAttempt(row.orderId, { dbClient, upiClient });
      results.push({ orderId: row.orderId, status: r.status });
    } catch (e) {
      results.push({ orderId: row.orderId, error: e?.message || 'check failed' });
    }
  }
  return { checked: pending.length, results };
}

export function buildPublicLinkState(link, latestAttempt = null) {
  // Privacy rule: never expose phone, email, or personal identifiers on public endpoints.
  const effStatus = link.status === 'PAID'
    ? (latestAttempt?.status === 'AMOUNT_MISMATCH' ? 'PAID' : 'SUCCESS')
    : (latestAttempt?.status || 'READY');
  return {
    course: link.course,
    amountPaise: link.amountPaise,
    linkStatus: link.status,
    status: effStatus,
    orderId: latestAttempt?.orderId || '',
    transactionId: latestAttempt?.transactionId || '',
    paidAt: link.paidAt ? new Date(link.paidAt).toISOString() : null,
    duplicatePayment: !!latestAttempt?.duplicatePayment,
    amountMismatch: !!latestAttempt?.amountMismatch,
  };
}
