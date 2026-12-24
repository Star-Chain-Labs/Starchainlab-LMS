import { route } from '@/lib/server/auth';
import { callingFetch } from '@/lib/server/calling';
import { db } from '@/lib/server/db';
import { scope } from '@/lib/server/services';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = route(async ({ user, url }) => {
  const leadId = String(url.searchParams.get('leadId') || '').trim();
  if (leadId) {
    const ok = await db.lead.findFirst({ where: { id: leadId, ...scope(user) }, select: { id: true } });
    if (!ok) return { calls: [] };
  }
  try {
    return await callingFetch(`/calling/calls${leadId ? '?leadId=' + encodeURIComponent(leadId) : ''}`, { userId: user.id });
  } catch {
    const rows = await db.call.findMany({
      where: { source: 'wa_calling', ...(leadId ? { leadId } : { lead: scope(user) }) },
      orderBy: { at: 'desc' },
      take: 100,
      include: { lead: { select: { name: true } } },
    });
    return {
      calls: rows.map(c => ({
        id: c.id,
        callId: c.callyzerId.replace(/^wac_/, ''),
        leadId: c.leadId || '',
        leadName: c.lead?.name || '',
        phone: c.clientNumber,
        direction: c.direction,
        startedAt: (c.startedAt || c.at).toISOString(),
        answeredAt: c.answeredAt ? c.answeredAt.toISOString() : null,
        endedAt: c.endedAt ? c.endedAt.toISOString() : null,
        duration: c.duration,
        status: c.status,
        endReason: c.endReason,
        recordingDriveFileId: c.driveFileId,
        recordingUrl: c.recordingUrl,
      })),
    };
  }
});
