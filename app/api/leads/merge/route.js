import { route } from '@/lib/server/auth';
import { db } from '@/lib/server/db';
import { scope, incL, serLead } from '@/lib/server/services';
import { ApiError, now, uid } from '@/lib/server/util';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = route(async ({ user, body }) => {
  const primaryId = String(body?.primaryId || '').trim();
  const secondaryId = String(body?.secondaryId || '').trim();
  if (!primaryId || !secondaryId || primaryId === secondaryId) {
    throw new ApiError(400, 'Two distinct leads are required to merge');
  }

  const out = await db.$transaction(async (tx) => {
    const [p, s] = await Promise.all([
      tx.lead.findFirst({ where: { id: primaryId, ...scope(user) }, include: incL }),
      tx.lead.findFirst({ where: { id: secondaryId, ...scope(user) }, include: incL }),
    ]);
    if (!p || !s) throw new ApiError(404, 'One or both leads not found or access denied');

    const t = BigInt(now());
    await tx.activity.updateMany({ where: { leadId: s.id }, data: { leadId: p.id, u: t } });
    await tx.document.updateMany({ where: { leadId: s.id }, data: { leadId: p.id, u: t } });
    await tx.payment.updateMany({ where: { leadId: s.id }, data: { leadId: p.id, u: t } });
    await tx.call.updateMany({ where: { leadId: s.id }, data: { leadId: p.id, u: t } });
    await tx.waMessage.updateMany({ where: { leadId: s.id }, data: { leadId: p.id, u: t } });

    const merged = await tx.lead.update({
      where: { id: p.id },
      data: {
        email: p.email || s.email || '',
        value: Math.max(Number(p.value) || 0, Number(s.value) || 0),
        follow: p.follow || s.follow || '',
        u: t,
      },
      include: incL,
    });

    await tx.activity.create({
      data: {
        id: uid('a'),
        leadId: p.id,
        type: 'note',
        text: `Merged lead "${s.name}" (${s.phone}) into "${p.name}"`,
        source: 'merge',
        byId: user.id,
        byName: user.name || user.email,
        at: new Date(),
        u: t,
      },
    });

    await tx.lead.delete({ where: { id: s.id } });
    return serLead(merged);
  });

  return { ok: true, lead: out };
});
