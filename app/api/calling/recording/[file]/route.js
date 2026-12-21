import { callingSecret, callingUrl } from '@/lib/server/calling';
import { currentUser } from '@/lib/server/auth';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req, ctx) {
  const user = await currentUser(req);
  if (!user) return new Response('Unauthorized', { status: 401 });
  const { file } = await ctx.params;
  const r = await fetch(`${callingUrl()}/calling/recording/${encodeURIComponent(file || '')}`, {
    headers: { 'X-Calling-Secret': callingSecret() },
    cache: 'no-store',
  }).catch(() => null);
  if (!r || !r.ok) return new Response('Recording not found', { status: r?.status || 404 });
  return new Response(r.body, {
    status: 200,
    headers: {
      'Content-Type': r.headers.get('content-type') || 'audio/mpeg',
      'Cache-Control': 'private, max-age=3600',
    },
  });
}
