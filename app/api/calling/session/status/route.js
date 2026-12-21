import { route } from '@/lib/server/auth';
import { callingFetch } from '@/lib/server/calling';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const GET = route(async () => {
  try {
    return await callingFetch('/calling/session/status');
  } catch (e) {
    return { state: 'disconnected', connectedNumber: '', qr: '', lastError: e.message || 'Calling service offline' };
  }
});
