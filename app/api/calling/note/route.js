import { route } from '@/lib/server/auth';
import { callingFetch } from '@/lib/server/calling';
import { updateLead } from '@/lib/server/services';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = route(async ({ user, body }) => {
  const callId = String(body?.callId || '').trim();
  const note = String(body?.note || '').trim();
  const leadId = String(body?.leadId || '').trim();
  const follow = String(body?.follow || '').trim();

  let out = { ok: true };
  if (callId && note) {
    out = await callingFetch('/calling/note', { method: 'POST', body: { callId, note } });
  }
  if (leadId && follow) {
    const res = await updateLead(user, leadId, { follow: follow.slice(0, 10) });
    if (follow.includes('T') && res?.lead) {
      import('@/lib/server/gmail').then(m => m.syncFollowupCalendar(user.id, { ...res.lead, follow }, note).catch(() => {})).catch(() => {});
    }
  }
  return out;
});
