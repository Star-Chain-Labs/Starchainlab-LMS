import { db } from './db';
import { sessionOf, sendText, sendMedia, sendTyping } from './waha';
import { istDay, last10, uid } from './util';
import { getSetting, setSetting } from './services';

export const MAX_BC_MEMBERS = 50;
export const HOURLY_BC_LIMIT = 30;
export const DAILY_BC_LIMIT = 120;
const bcKey = (userId) => `wa:broadcasts:${userId}`;
const bcSentKey = (userId) => `wa:bc_sent:${userId}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const personalText = (tpl, name) => String(tpl || '').replace(/\{name\}/gi, String(name || 'ji').split(/\s+/)[0] || 'ji');

export async function loadBroadcastSent(userId) {
  const row = await db.setting.findUnique({ where: { key: bcSentKey(userId) }, select: { value: true } });
  try {
    const arr = JSON.parse(row?.value || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

async function recordBroadcastSent(userId, entries) {
  if (!entries.length) return;
  const prev = await loadBroadcastSent(userId);
  const next = [...prev, ...entries].slice(-600);
  await db.setting.upsert({
    where: { key: bcSentKey(userId) },
    update: { value: JSON.stringify(next) },
    create: { key: bcSentKey(userId), value: JSON.stringify(next) },
  });
}

const bodyMatches = (candidate, expected, hasMedia = false) => {
  const c = String(candidate || '').trim();
  const e = String(expected || '').trim();
  if (!e) return hasMedia && (!c || /^📎|^📷|^🎥|^🎵/.test(c));
  if (c === e) return true;
  if (c.length >= 3 && e.startsWith(c)) return true;
  if (hasMedia && /^📎|^📷|^🎥|^🎵/.test(c)) return true;
  return false;
};

/** Returns a predicate that identifies outgoing messages sent via Broadcast so personal chats stay clean. */
export async function buildBroadcastMatcher(userId) {
  const [broadcasts, sentLog] = await Promise.all([loadBroadcasts(userId), loadBroadcastSent(userId)]);
  const idSet = new Set(sentLog.map((x) => x?.id).filter(Boolean));
  const byPhone = new Map();
  const add = (p, rec) => {
    if (p.length !== 10) return;
    const arr = byPhone.get(p) || [];
    arr.push(rec);
    byPhone.set(p, arr);
  };
  for (const s of sentLog) add(last10(s?.p), { at: Number(s?.at) || 0, body: String(s?.body || ''), media: !!s?.media });
  for (const bc of broadcasts) {
    const msgs = Array.isArray(bc?.messages) ? bc.messages : [];
    for (const m of bc?.members || []) {
      const p = last10(m?.phone || m?.id);
      for (const msg of msgs) {
        add(p, {
          at: Number(msg?.at) || 0,
          body: msg?.media && !textOf(msg?.body, m?.name) ? '' : personalText(msg?.body, m?.name),
          media: !!msg?.media,
        });
      }
    }
  }
  return ({ phone10, msgId, body, at, out }) => {
    if (!out) return false;
    if (msgId && idSet.has(msgId)) return true;
    const list = byPhone.get(phone10);
    if (!list?.length) return false;
    const ts = Number(at) || 0;
    return list.some((r) => Math.abs(ts - r.at) <= 180000 && bodyMatches(body, r.body, r.media));
  };
}

const textOf = (body, name) => {
  const s = String(body || '').trim();
  return /^📎\s/.test(s) ? '' : personalText(s, name);
};

export async function loadBroadcasts(userId) {
  const row = await db.setting.findUnique({ where: { key: bcKey(userId) }, select: { value: true } });
  try {
    const arr = JSON.parse(row?.value || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export async function saveBroadcasts(userId, list) {
  await db.setting.upsert({
    where: { key: bcKey(userId) },
    update: { value: JSON.stringify(list) },
    create: { key: bcKey(userId), value: JSON.stringify(list) },
  });
}

export async function prepareBroadcastSend({ userId, broadcastId, text = '', media = null }) {
  const list = await loadBroadcasts(userId);
  const bc = list.find((b) => b.id === broadcastId);
  if (!bc) return null;

  const S = sessionOf(userId);
  const hrKey = `waweb:bc_hr:${S}:${new Date().toISOString().slice(0, 13)}`;
  const dayKey = `waweb:bc_day:${S}:${istDay()}`;
  const [hrUsed, dayUsed] = await Promise.all([
    getSetting(hrKey, '0').then(Number),
    getSetting(dayKey, '0').then(Number),
  ]);

  const phones = (bc.members || []).map((m) => last10(m.phone)).filter((p) => p.length === 10);
  const optedRows = phones.length
    ? await db.lead.findMany({ where: { phone: { in: phones }, optedOut: true }, select: { phone: true } })
    : [];
  const optedSet = new Set(optedRows.map((x) => x.phone));
  const eligible = (bc.members || []).filter((m) => !optedSet.has(last10(m.phone)));
  const skippedOptOut = (bc.members || []).length - eligible.length;
  const allowed = Math.max(0, Math.min(eligible.length, HOURLY_BC_LIMIT - hrUsed, DAILY_BC_LIMIT - dayUsed));
  const targets = eligible.slice(0, allowed);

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
  await saveBroadcasts(userId, list);

  const deliver = async () => {
    let sent = 0;
    const sentLogs = [];
    for (let i = 0; i < targets.length; i++) {
      const m = targets[i];
      const cid = m.id || `91${m.phone}@c.us`;
      const bodyTxt = personalText(text, m.name);
      try {
        await sendTyping(S, cid, true);
        await sleep(1200 + Math.random() * 1100);
        await sendTyping(S, cid, false);
        const res = media?.data ? await sendMedia(S, cid, media, bodyTxt) : await sendText(S, cid, bodyTxt);
        sentLogs.push({ p: last10(m.phone), id: res?.id || '', at: Date.now(), body: bodyTxt, media: !!media?.data });
        sent++;
      } catch {}
      if (i + 1 < targets.length) await sleep(4000 + Math.random() * 5000);
    }
    if (sent > 0) {
      await Promise.all([
        recordBroadcastSent(userId, sentLogs),
        setSetting(hrKey, String(hrUsed + sent)),
        setSetting(dayKey, String(dayUsed + sent)),
      ]).catch(() => {});
    }
    return sent;
  };

  return { bc, list, targets, skippedOptOut, hrUsed, dayUsed, deliver };
}
