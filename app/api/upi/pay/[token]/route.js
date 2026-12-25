import { route } from '@/lib/server/auth';
import { ApiError } from '@/lib/server/util';
import { checkRateLimit, clientIp } from '@/lib/server/rate-limit';
import { createAttemptAndOrder, isUpiLinkToken, resolvePublicPayStatus } from '@/lib/server/upipay';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = route(async ({ req, params, url }) => {
  const token = String(params?.token || '').trim();
  if (!isUpiLinkToken(token)) throw new ApiError(404, 'Invalid payment link');

  const rl = checkRateLimit(`upi_get:${clientIp(req)}:${token}`, { limit: 60, windowMs: 60_000 });
  if (!rl.allowed) throw new ApiError(429, `Too many requests. Retry after ${rl.retryAfterSec}s.`);

  const qOrderId = String(url.searchParams.get('orderId') || '').trim();
  return resolvePublicPayStatus({ token, orderId: qOrderId });
}, { public: true });

export const POST = route(async ({ req, params }) => {
  const token = String(params?.token || '').trim();
  if (!isUpiLinkToken(token)) throw new ApiError(404, 'Invalid payment link');

  const rl = checkRateLimit(`upi_post:${clientIp(req)}:${token}`, { limit: 10, windowMs: 60_000 });
  if (!rl.allowed) throw new ApiError(429, `Too many payment attempts. Retry after ${rl.retryAfterSec}s.`);

  // Never read or trust amount from request body — amountPaise is read strictly from server DB.
  return createAttemptAndOrder({ token });
}, { public: true });
