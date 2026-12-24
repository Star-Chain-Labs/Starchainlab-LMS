import { route } from '@/lib/server/auth';
import { callingFetch } from '@/lib/server/calling';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const GET = route(async ({ user }) => {
  try {
    return await callingFetch('/calling/session/status', { userId: user.id });
  } catch (e) {
    return { state: 'disconnected', connectedNumber: '', qr: '', lastError: e.message || 'Calling service offline' };
  }
});
