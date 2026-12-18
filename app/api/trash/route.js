import { route } from '@/lib/server/auth';
import { db } from '@/lib/server/db';
import { sessionOf, deleteChat } from '@/lib/server/waha';
import { now, bad } from '@/lib/server/util';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = route(async ({ user }) => {
  const [leadRows, waRows] = await Promise.all([
    db.setting.findMany({ where: { key: { startsWith: 'trash:lead:' } } }),
    db.setting.findMany({ where: { key: { startsWith: `trash:wa:${user.id}:` } } }),
  ]);
  const leads = leadRows.map(r => { try { return JSON.parse(r.value); } catch { return null; } })
    .filter(x => x && (user.role === 'admin' || x.ownerId === user.id || x.deletedBy === user.id))
    .sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));
  const whatsapp = waRows.map(r => { try { return JSON.parse(r.value); } catch { return null; } })
    .filter(Boolean)
    .sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));
  return { leads, whatsapp };
});

export const POST = route(async ({ user, body }) => {
  const { type, id, action } = body || {};
  if (!id || !['restore', 'permanent'].includes(action)) throw bad('Invalid request');

  if (type === 'wa') {
    const key = `trash:wa:${user.id}:${id}`;
    if (action === 'permanent') await deleteChat(sessionOf(user.id), id).catch(() => {});
    await db.setting.deleteMany({ where: { key } });
    return { ok: true };
  }

  if (type === 'lead') {
    const key = `trash:lead:${id}`;
    const row = await db.setting.findUnique({ where: { key } });
    if (!row) throw bad('Deleted lead not found');
    const s = JSON.parse(row.value);
    if (user.role !== 'admin' && s.ownerId !== user.id && s.deletedBy !== user.id) throw bad('Not allowed');
    if (action === 'restore') {
      const exists = await db.lead.findUnique({ where: { phone: s.phone } });
      if (exists) throw bad(`A lead with phone ${s.phone} already exists`);
      await db.$transaction(async tx => {
        await tx.lead.create({
          data: { id: s.id, name: s.name, phone: s.phone, email: s.email || '', line: s.line || 0, ownerId: s.ownerId, stage: s.stage || 'New', value: s.value || 0, follow: s.follow || '', source: s.source || 'Manual', adId: s.adId || '', waNumberIndex: s.waNumberIndex ?? null, u: BigInt(now()) },
        });
        for (const a of s.acts || []) {
          await tx.activity.create({ data: { id: a.id, leadId: s.id, type: a.type, text: a.text, rec: a.rec || '', source: a.source || 'crm', byId: a.byId || null, byName: a.byName || '', at: new Date(a.at), u: BigInt(now()) } }).catch(() => {});
        }
        for (const d of s.docs || []) {
          await tx.document.create({ data: { id: d.id, leadId: s.id, type: d.type, amount: d.amount, status: d.status, at: new Date(d.at), paidAt: d.paidAt ? new Date(d.paidAt) : null, u: BigInt(now()) } }).catch(() => {});
        }
        for (const p of s.payments || []) {
          await tx.payment.create({ data: { id: p.id, leadId: s.id, documentId: p.documentId, amount: p.amount, method: p.method || 'Other', note: p.note || '', byId: p.byId || null, byName: p.byName || '', at: new Date(p.at), u: BigInt(now()) } }).catch(() => {});
        }
        await tx.setting.delete({ where: { key } });
        await tx.setting.deleteMany({ where: { key: { in: [`tombstone:lead:${s.id}`, `tombstone:phone:${s.phone}`] } } });
      });
      return { ok: true };
    }
    await db.setting.delete({ where: { key } });
    return { ok: true };
  }
  throw bad('Unknown type');
});
