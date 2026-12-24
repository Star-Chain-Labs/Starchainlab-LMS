import { route } from '@/lib/server/auth';
import { callingFetch } from '@/lib/server/calling';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const POST = route(({ user }) => callingFetch('/calling/session/start', { method: 'POST', userId: user.id }));
