import { route } from '@/lib/server/auth';
import { db } from '@/lib/server/db';
import { ApiError } from '@/lib/server/util';
import { checkRateLimit, clientIp } from '@/lib/server/rate-limit';
import { buildPublicLinkState, createAttemptAndOrder, isUpiLinkToken, verifyAndFinalizeAttempt } from '@/lib/server/upipay';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = route(async ({ req, params, url }) => {
  const token = String(params?.token || '').trim();
  if (!isUpiLinkToken(token)) throw new ApiError(404, 'Invalid payment link');

  const rl = checkRateLimit(`upi_get:${clientIp(req)}:${token}`, { limit: 60, windowMs: 60_000 });
  if (!rl.allowed) throw new ApiError(429, `Too many requests. Retry after ${rl.retryAfterSec}s.`);

  const link = await db.upiPaymentLink.findUnique({
    where: { token },
    include: { attempts: { orderBy: { createdAt: 'desc' }, take: 5 } },
  });
  if (!link) throw new ApiError(404, 'Payment link not found');

  const qOrderId = String(url.searchParams.get('orderId') || '').trim();
  let targetAttempt = qOrderId
    ? await db.upiPaymentAttempt.findFirst({ where: { orderId: qOrderId, linkId: link.id } })
    : (link.attempts[0] || null);

  if (targetAttempt && targetAttempt.status === 'PENDING') {
    await verifyAndFinalizeAttempt(targetAttempt.orderId).catch(() => {});
    const freshLink = await db.upiPaymentLink.findUnique({ where: { id: link.id } });
    const freshAttempt = await db.upiPaymentAttempt.findUnique({ where: { id: targetAttempt.id } });
    return buildPublicLinkState(freshLink || link, freshAttempt || targetAttempt);
  }

  return buildPublicLinkState(link, targetAttempt);
}, { public: true });

export const POST = route(async ({ req, params }) => {
  const token = String(params?.token || '').trim();
  if (!isUpiLinkToken(token)) throw new ApiError(404, 'Invalid payment link');

  const rl = checkRateLimit(`upi_post:${clientIp(req)}:${token}`, { limit: 10, windowMs: 60_000 });
  if (!rl.allowed) throw new ApiError(429, `Too many payment attempts. Retry after ${rl.retryAfterSec}s.`);

  // Never read or trust amount from request body — amountPaise is read strictly from server DB.
  return createAttemptAndOrder({ token });
}, { public: true });
