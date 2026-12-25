// In-memory sliding-window rate limiter (per Node.js instance).
// Note: If the app runs across multiple instances, each instance tracks its own
// counters; use a shared store (Redis/MongoDB) for cross-instance limits.
const buckets = new Map();

export function clientIp(req) {
  const xff = req?.headers?.get?.('x-forwarded-for') || '';
  if (xff) return xff.split(',')[0].trim();
  const realIp = req?.headers?.get?.('x-real-ip') || '';
  if (realIp) return realIp.trim();
  return 'unknown';
}

export function checkRateLimit(key, { limit = 30, windowMs = 60_000, now = Date.now() } = {}) {
  const k = String(key || 'global');
  const cutoff = now - windowMs;
  const arr = (buckets.get(k) || []).filter((ts) => ts > cutoff);
  if (arr.length >= limit) {
    buckets.set(k, arr);
    const retryAfterSec = Math.max(1, Math.ceil((arr[0] + windowMs - now) / 1000));
    return { allowed: false, remaining: 0, retryAfterSec };
  }
  arr.push(now);
  buckets.set(k, arr);
  if (buckets.size > 5000) {
    for (const [bk, bArr] of buckets) {
      if (!bArr.length || bArr[bArr.length - 1] <= cutoff) buckets.delete(bk);
    }
  }
  return { allowed: true, remaining: Math.max(0, limit - arr.length), retryAfterSec: 0 };
}

export function resetRateLimits() {
  buckets.clear();
}
