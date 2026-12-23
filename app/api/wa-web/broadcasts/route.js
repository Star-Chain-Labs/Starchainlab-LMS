import { route } from '@/lib/server/auth';
import { db } from '@/lib/server/db';
import { sessionOf, sendText, sendMedia } from '@/lib/server/waha';
import { bad, last10, uid } from '@/lib/server/util';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const bcKey = (userId) => `wa:broadcasts:${userId}`;

async function loadBroadcasts(userId) {
  const row = await db.setting.findUnique({ where: { key: bcKey(userId) }, select: { value: true } });
  try {
    const arr = JSON.parse(row?.value || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

async function saveBroadcasts(userId, list) {
  await db.setting.upsert({
    where: { key: bcKey(userId) },
    update: { value: JSON.stringify(list) },
    create: { key: bcKey(userId), value: JSON.stringify(list) },
  });
}

export const GET = route(async ({ user }) => {
  const broadcasts = await loadBroadcasts(user.id);
  return { broadcasts };
});

export const POST = route(async ({ user, body }) => {
  const action = String(body.action || '');
  const list = await loadBroadcasts(user.id);

  if (action === 'create') {
    const rawMembers = Array.isArray(body.members) ? body.members : [];
    const seen = new Set();
    const members = [];
    for (const m of rawMembers) {
      const p = last10(m?.phone || m?.id || '');
      if (p.length !== 10 || seen.has(p)) continue;
      seen.add(p);
      members.push({
        id: String(m?.id || `91${p}@c.us`),
        phone: p,
        name: String(m?.name || p).slice(0, 80),
      });
    }
    if (!members.length) throw bad('Select at least 1 contact');
    const name = String(body.name || '').trim().slice(0, 80) || `Broadcast (${members.length})`;
    const bc = {
      id: uid('bc_'),
      name,
      isBroadcast: true,
      members,
      messages: [],
      last: `${members.length} recipients`,
      at: Date.now(),
    };
    const next = [bc, ...list];
    await saveBroadcasts(user.id, next);
    return { ok: true, broadcast: bc, broadcasts: next };
  }

  if (action === 'delete') {
    const id = String(body.id || '');
    const next = list.filter((b) => b.id !== id);
    await saveBroadcasts(user.id, next);
    return { ok: true, broadcasts: next };
  }

  if (action === 'send') {
    const id = String(body.broadcastId || '');
    const text = String(body.text || '').trim();
    const media = body.media?.data ? body.media : null;
    if (!id || (!text && !media)) throw bad('Broadcast ID and message are required');
    const bc = list.find((b) => b.id === id);
    if (!bc) throw bad('Broadcast not found');

    const msgObj = {
      id: uid('bcm_'),
      body: text || (media?.name ? `📎 ${media.name}` : '📎 Media'),
      out: true,
      ack: 1,
      at: Date.now(),
      media: media ? { path: '', mime: String(media.mime || ''), name: String(media.name || 'file') } : null,
    };
    bc.messages = [...(Array.isArray(bc.messages) ? bc.messages : []), msgObj].slice(-100);
    bc.last = msgObj.body;
    bc.at = msgObj.at;
    await saveBroadcasts(user.id, list);

    const S = sessionOf(user.id);
    let sent = 0, failed = 0;
    for (let i = 0; i < (bc.members || []).length; i++) {
      const m = bc.members[i];
      const cid = m.id || `91${m.phone}@c.us`;
      try {
        if (media) await sendMedia(S, cid, media, text);
        else await sendText(S, cid, text);
        sent++;
      } catch {
        failed++;
      }
      if (i + 1 < bc.members.length) await new Promise((r) => setTimeout(r, 300));
    }
    return { ok: true, sent, failed, broadcast: bc, broadcasts: list };
  }

  throw bad('Unknown broadcast action');
});
