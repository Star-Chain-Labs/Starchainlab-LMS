import { route } from '@/lib/server/auth';
import { db } from '@/lib/server/db';
import { scope, incL, serLead, serAct, serDoc } from '@/lib/server/services';
import { createDataNode, buildComparisonResult } from '@/lib/dash-nodes';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = route(async ({ user, body }) => {
  const sc = scope(user);
  const rawNode = body?.node || {};
  const node = createDataNode(rawNode);

  if (node.source === 'ads' && user.role !== 'admin') {
    return {
      ok: false,
      restricted: true,
      reason: 'Meta Ads data is restricted to Admin users.',
    };
  }

  const [leads, acts, inv, payments] = await Promise.all([
    db.lead.findMany({ where: sc, include: incL, orderBy: { createdAt: 'desc' } }),
    db.activity.findMany({ where: { lead: sc }, orderBy: { at: 'desc' }, take: 2000 }),
    db.document.findMany({ where: { lead: sc }, orderBy: { at: 'desc' }, take: 1000 }),
    db.payment.findMany({ where: { lead: sc }, include: { by: { select: { name: true } } }, orderBy: { at: 'desc' }, take: 1000 }),
  ]);

  const data = {
    leads: leads.map(serLead),
    acts: acts.map(serAct),
    inv: inv.map(serDoc),
    payments: payments.map((p) => ({
      id: p.id,
      leadId: p.leadId,
      amount: p.amount,
      method: p.method,
      by: p.by?.name || '',
      at: p.at ? p.at.toISOString() : '',
    })),
  };

  return { ok: true, ...buildComparisonResult(node, data) };
});
