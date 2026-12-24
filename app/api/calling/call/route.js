import { route } from '@/lib/server/auth';
import { callingFetch, callingPublicWsUrl, callingTicket } from '@/lib/server/calling';
import { db } from '@/lib/server/db';
import { scope } from '@/lib/server/services';
import { ApiError, last10 } from '@/lib/server/util';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = route(async ({ user, body }) => {
  const leadId = String(body?.leadId || '').trim();
  let phone = last10(body?.phone || '');
  if (leadId) {
    const lead = await db.lead.findFirst({ where: { id: leadId, ...scope(user) }, select: { id: true, phone: true } });
    if (!lead) throw new ApiError(404, 'Lead not found');
    if (!phone) phone = last10(lead.phone);
  }
  if (phone.length !== 10) throw new ApiError(400, 'Valid 10-digit phone number is required');
  const res = await callingFetch('/calling/call', { method: 'POST', body: { leadId, phone }, userId: user.id });
  const wsUrl = `${callingPublicWsUrl()}?callId=${encodeURIComponent(res.callId)}&userId=${encodeURIComponent(user.id)}&token=${callingTicket(res.callId)}`;
  return { ...res, wsUrl };
});
