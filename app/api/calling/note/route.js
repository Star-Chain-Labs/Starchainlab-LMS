import { route } from '@/lib/server/auth';
import { callingFetch } from '@/lib/server/calling';
import { createLead, updateLead } from '@/lib/server/services';
import { db } from '@/lib/server/db';
import { last10 } from '@/lib/server/util';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = route(async ({ user, body }) => {
  const callId = String(body?.callId || '').trim();
  const note = String(body?.note || '').trim();
  let leadId = String(body?.leadId || '').trim();
  const phone = last10(body?.phone || '');
  const name = String(body?.name || '').trim();
  const follow = String(body?.follow || '').trim();

  let out = { ok: true };
  if (callId && note) {
    out = await callingFetch('/calling/note', { method: 'POST', body: { callId, note } });
  }
  if (follow) {
    const fDate = follow.slice(0, 10);
    if (!leadId && phone.length === 10) {
      const existing = await db.lead.findUnique({ where: { phone }, select: { id: true } });
      if (existing) {
        leadId = existing.id;
      } else {
        const created = await createLead(user, { name: name || phone, phone, source: 'WhatsApp', follow: fDate });
        leadId = created?.lead?.id || '';
      }
    }
    if (leadId) {
      const res = await updateLead(user, leadId, { follow: fDate });
      if (follow.includes('T') && res?.lead) {
        import('@/lib/server/gmail').then(m => m.syncFollowupCalendar(user.id, { ...res.lead, follow }, note).catch(() => {})).catch(() => {});
      }
    }
  }
  return out;
});
