import { route } from '@/lib/server/auth';
import { db } from '@/lib/server/db';
import { scope } from '@/lib/server/services';
import { createBookingLink } from '@/lib/server/meeting-scheduler';
import { ApiError, last10 } from '@/lib/server/util';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = route(async ({ user, body }) => {
  const leadId = String(body?.leadId || '').trim();
  let lead = null;
  if (leadId) {
    lead = await db.lead.findFirst({ where: { id: leadId, ...scope(user) } });
    if (!lead) throw new ApiError(404, 'Lead not found');
  }
  const res = await createBookingLink({
    leadId: lead?.id || '',
    ownerId: lead?.ownerId || user.id,
    name: String(body?.name || lead?.name || '').trim(),
    phone: last10(body?.phone || lead?.phone || ''),
    email: String(body?.email || lead?.email || '').trim(),
    topic: String(body?.topic || 'Project Demo & Discussion').trim(),
  });
  return { ok: true, token: res.token, url: res.url };
});
