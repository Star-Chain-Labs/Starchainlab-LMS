import { after } from 'next/server';
import { route } from '@/lib/server/auth';
import { db } from '@/lib/server/db';
import { bad, last10, now, uid } from '@/lib/server/util';
import {
  DAILY_BC_LIMIT,
  HOURLY_BC_LIMIT,
  MAX_BC_MEMBERS,
  loadBroadcasts,
  prepareBroadcastSend,
  saveBroadcasts,
} from '@/lib/server/wa-broadcast';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = route(async ({ user }) => {
  const broadcasts = await loadBroadcasts(user.id);
  return { broadcasts };
});

const parseMembers = (rawMembers) => {
  const seen = new Set();
  const members = [];
  for (const m of Array.isArray(rawMembers) ? rawMembers : []) {
    const p = last10(m?.phone || m?.id || '');
    if (p.length !== 10 || seen.has(p)) continue;
    seen.add(p);
    members.push({ id: String(m?.id || `91${p}@c.us`), phone: p, name: String(m?.name || p).slice(0, 80) });
  }
  if (!members.length) throw bad('Select at least 1 contact');
  if (members.length > MAX_BC_MEMBERS) throw bad(`Max ${MAX_BC_MEMBERS} contacts per broadcast to prevent WhatsApp ban`);
  return members;
};

export const POST = route(async ({ user, body }) => {
  const action = String(body.action || '');
  const list = await loadBroadcasts(user.id);

  if (action === 'create') {
    const members = parseMembers(body.members);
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

  if (action === 'update') {
    const id = String(body.id || '');
    const bc = list.find((b) => b.id === id);
    if (!bc) throw bad('Broadcast not found');
    const members = parseMembers(body.members);
    bc.members = members;
    const customName = String(body.name || '').trim().slice(0, 80);
    if (customName && !/^Broadcast \(\d+\)$/.test(customName)) bc.name = customName;
    else bc.name = `Broadcast (${members.length})`;
    if (!Array.isArray(bc.messages) || !bc.messages.length) bc.last = `${members.length} recipients`;
    await saveBroadcasts(user.id, list);
    return { ok: true, broadcast: bc, broadcasts: list };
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

    if (body.scheduleAt) {
      const bc = list.find((b) => b.id === id);
      if (!bc) throw bad('Broadcast not found');
      const sendAt = new Date(body.scheduleAt).getTime();
      if (!Number.isFinite(sendAt) || sendAt <= now()) throw bad('Schedule time must be in the future');
      const key = `waweb:sched:${user.id}:${now()}_${Math.random().toString(36).slice(2, 6)}`;
      await db.setting.create({
        data: { key, value: JSON.stringify({ uid: user.id, broadcastId: id, text, media, sendAt }) },
      });
      return { ok: true, scheduled: true, sendAt };
    }

    const prep = await prepareBroadcastSend({ userId: user.id, broadcastId: id, text, media });
    if (!prep) throw bad('Broadcast not found');
    if (prep.hrUsed >= HOURLY_BC_LIMIT) throw bad(`Hourly broadcast safety limit (${HOURLY_BC_LIMIT}/hr) reached — try next hour to protect your number.`);
    if (prep.dayUsed >= DAILY_BC_LIMIT) throw bad(`Daily broadcast safety limit (${DAILY_BC_LIMIT}/day) reached — try tomorrow to protect your number.`);

    if (prep.targets.length > 2) {
      after(() => prep.deliver().catch(() => {}));
      return { ok: true, queued: prep.targets.length, skippedOptOut: prep.skippedOptOut, broadcast: prep.bc, broadcasts: prep.list };
    }
    const sent = await prep.deliver();
    return { ok: true, sent, skippedOptOut: prep.skippedOptOut, broadcast: prep.bc, broadcasts: prep.list };
  }

  throw bad('Unknown broadcast action');
});
