import { currentUser } from '@/lib/server/auth';
import { callingUrl, callingSecret } from '@/lib/server/calling';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req) {
  const user = await currentUser(req).catch(() => null);
  if (!user) return new Response('Unauthorized', { status: 401 });
  let upstream;
  try {
    upstream = await fetch(`${callingUrl()}/calling/session/qr/stream?userId=${encodeURIComponent(user.id)}`, {
      cache: 'no-store',
      headers: { 'X-Calling-Secret': callingSecret(), 'X-Calling-User': String(user.id) },
      signal: req.signal,
    });
  } catch {
    return new Response(`data: ${JSON.stringify({ state: 'disconnected', lastError: 'Calling service offline' })}\n\n`, {
      headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' },
    });
  }
  return new Response(upstream.body, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
