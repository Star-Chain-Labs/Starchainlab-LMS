import { route } from '@/lib/server/auth';
import { ApiError } from '@/lib/server/util';
import { db } from '@/lib/server/db';
import { sendInvoiceMail } from '@/lib/server/mail';
import { scope } from '@/lib/server/services';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = route(async ({ user, params, body }) => {
  const doc = await db.document.findFirst({
    where: { id: String(params.id || ''), lead: scope(user) },
    include: { lead: { include: { owner: { select: { name: true, email: true } } } } },
  });
  if (!doc) throw new ApiError(404, 'Document not found');
  const bodyTo = String(body?.to || '').trim();
  const to = bodyTo || doc.lead?.email || doc.lead?.owner?.email || user.email;
  if (bodyTo && doc.lead && !doc.lead.email) {
    try { await db.lead.update({ where: { id: doc.lead.id }, data: { email: bodyTo } }); } catch {}
  }
  const sendDoc = doc.status === 'Draft'
    ? await db.document.update({ where: { id: doc.id }, data: { status: 'Sent', u: BigInt(Date.now()) } })
    : doc;
  return sendInvoiceMail({ to, doc: sendDoc, lead: doc.lead, owner: doc.lead?.owner, senderUid: user.id });
});
