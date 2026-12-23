import { after } from 'next/server';
import { route } from '@/lib/server/auth';
import { db } from '@/lib/server/db';
import { sessionOf, sendText, sendMedia, sendTyping } from '@/lib/server/waha';
import { bad, istDay, last10, uid } from '@/lib/server/util';
import { getSetting, setSetting } from '@/lib/server/services';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_BC_MEMBERS = 50;
const HOURLY_BC_LIMIT = 30;
const DAILY_BC_LIMIT = 120;
const bcKey = (userId) => `wa:broadcasts:${userId}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const personalText = (tpl, name) => String(tpl || '').replace(/\{name\}/gi, String(name || 'ji').split(/\s+/)[0] || 'ji');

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
    if (members.length > MAX_BC_MEMBERS) throw bad(`Max ${MAX_BC_MEMBERS} contacts per broadcast to prevent WhatsApp ban`);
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
    const hrKey = `waweb:bc_hr:${S}:${new Date().toISOString().slice(0, 13)}`;
    const dayKey = `waweb:bc_day:${S}:${istDay()}`;
    const [hrUsed, dayUsed] = await Promise.all([
      getSetting(hrKey, '0').then(Number),
      getSetting(dayKey, '0').then(Number),
    ]);
    if (hrUsed >= HOURLY_BC_LIMIT) throw bad(`Hourly broadcast safety limit (${HOURLY_BC_LIMIT}/hr) reached — try next hour to protect your number.`);
    if (dayUsed >= DAILY_BC_LIMIT) throw bad(`Daily broadcast safety limit (${DAILY_BC_LIMIT}/day) reached — try tomorrow to protect your number.`);

    const phones = (bc.members || []).map((m) => last10(m.phone)).filter((p) => p.length === 10);
    const optedRows = phones.length
      ? await db.lead.findMany({ where: { phone: { in: phones }, optedOut: true }, select: { phone: true } })
      : [];
    const optedSet = new Set(optedRows.map((x) => x.phone));
    const eligible = (bc.members || []).filter((m) => !optedSet.has(last10(m.phone)));
    const skippedOptOut = (bc.members || []).length - eligible.length;
    const allowed = Math.max(0, Math.min(eligible.length, HOURLY_BC_LIMIT - hrUsed, DAILY_BC_LIMIT - dayUsed));
    const targets = eligible.slice(0, allowed);

    const deliver = async () => {
      let sent = 0;
      for (let i = 0; i < targets.length; i++) {
        const m = targets[i];
        const cid = m.id || `91${m.phone}@c.us`;
        const bodyTxt = personalText(text, m.name);
        try {
          await sendTyping(S, cid, true);
          await sleep(1200 + Math.random() * 1100);
          await sendTyping(S, cid, false);
          if (media) await sendMedia(S, cid, media, bodyTxt);
          else await sendText(S, cid, bodyTxt);
          sent++;
        } catch {}
        if (i + 1 < targets.length) await sleep(4000 + Math.random() * 5000);
      }
      if (sent > 0) {
        await Promise.all([
          setSetting(hrKey, String(hrUsed + sent)),
          setSetting(dayKey, String(dayUsed + sent)),
        ]).catch(() => {});
      }
      return sent;
    };

    if (targets.length > 2) {
      after(() => deliver().catch(() => {}));
      return { ok: true, queued: targets.length, skippedOptOut, broadcast: bc, broadcasts: list };
    }
    const sent = await deliver();
    return { ok: true, sent, skippedOptOut, broadcast: bc, broadcasts: list };
  }

  throw bad('Unknown broadcast action');
});
