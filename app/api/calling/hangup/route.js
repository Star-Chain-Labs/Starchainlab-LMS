import { route } from '@/lib/server/auth';
import { callingFetch } from '@/lib/server/calling';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const POST = route(({ user, body }) => callingFetch('/calling/hangup', { method: 'POST', body: { callId: String(body?.callId || '') }, userId: user.id }));
