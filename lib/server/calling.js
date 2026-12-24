import crypto from 'crypto';
import { ApiError } from './util';

const env = k => (process.env[k] || '').trim();
export const callingUrl = () => (env('CALLING_SERVICE_URL') || 'http://127.0.0.1:8090').replace(/\/+$/, '');
export const callingSecret = () => env('CALLING_SERVICE_SECRET') || crypto.createHmac('sha256', env('AUTH_SECRET') || 'dev-calling-secret').update('calling').digest('hex');
export const callingTicket = callId => crypto.createHmac('sha256', callingSecret()).update(String(callId)).digest('hex');
export const callingPublicWsUrl = () => env('CALLING_PUBLIC_WS_URL') || callingUrl().replace(/^http/, 'ws') + '/ws/calling';

export async function callingFetch(path, { method = 'GET', body, userId = '' } = {}) {
  let r;
  try {
    r = await fetch(callingUrl() + path, {
      method,
      cache: 'no-store',
      signal: AbortSignal.timeout(25000),
      headers: {
        'X-Calling-Secret': callingSecret(),
        ...(userId ? { 'X-Calling-User': String(userId) } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(502, 'Calling service is offline. Configure CALLING_SERVICE_URL for production or run npm run dev locally.');
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status >= 400 && r.status < 500 ? r.status : 502, j?.error || `Calling service error (${r.status})`);
  return j;
}
