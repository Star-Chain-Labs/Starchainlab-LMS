import { db } from './db';
import { ApiError, bad, now, istDay, last10, text, clientId } from './util';
import { scope, serLead } from './services';
import { parsePayload } from './wa-parse';

const env = k => (process.env[k] || '').trim();
export const waMissing = () => ['META_APP_SECRET', 'META_VERIFY_TOKEN', 'META_ACCESS_TOKEN'].filter(k => !env(k));
const GRAPH = () => `https://graph.facebook.com/${env('META_GRAPH_VERSION') || 'v25.0'}`;
const DAY = 864e5;

// .env ki WHATSAPP_PHONE_NUMBER_IDS (comma list) ko order se Number 1,2,3.. se jodta hai (aur missing rows auto-create karta hai)
async function mapEnvNumbers() {
  const ids = env('WHATSAPP_PHONE_NUMBER_IDS').split(',').map(s => s.trim()).filter(Boolean); if (!ids.length) return;
  const nums = await db.waNumber.findMany({ orderBy: { idx: 'asc' } });
  let nextIdx = nums.length ? Math.max(...nums.map(x => x.idx)) + 1 : 0;
  for (const [i, id] of ids.entries()) {
    if (nums.some(n => n.phoneNumberId === id)) continue;
    const n = nums.find(x => x.idx === i && !x.phoneNumberId) || nums.find(x => !x.phoneNumberId);
    if (n) {
      await db.waNumber.update({ where: { id: n.id }, data: { phoneNumberId: id } });
      n.phoneNumberId = id;
    } else {
      const idx = nums.some(x => x.idx === i) ? nextIdx++ : i;
      try {
        const created = await db.waNumber.create({
          data: { idx, label: `WhatsApp ${idx + 1}`, display: `WhatsApp #${idx + 1}`, phoneNumberId: id, active: true },
        });
        nums.push(created);
      } catch {}
    }
  }
}
async function pickOwner(num, adId = '') {
  if (adId) {
    const ad = await db.metaAd.findUnique({ where: { adId }, select: { adsetName: true, name: true, campaignName: true } }).catch(() => null);
    const hay = `${ad?.adsetName || ''} ${ad?.name || ''} ${ad?.campaignName || ''}`.toLowerCase();
    if (hay.trim()) {
      const users = await db.user.findMany({ where: { active: true }, orderBy: { createdAt: 'asc' } });
      const matched = users.find(u => {
        const first = String(u.name || '').trim().toLowerCase().split(/\s+/)[0];
        return first.length >= 3 && hay.includes(first);
      });
      if (matched) return matched;
    }
  }
  if (num.owner?.active) return num.owner;
  return (await db.user.findFirst({ where: { active: true, role: 'sales' }, orderBy: { createdAt: 'asc' } })) || (await db.user.findFirst({ where: { active: true, role: 'admin' } }));
}

export async function processWebhook(body) {
  const { events, statuses } = parsePayload(body), r = { saved: 0, duplicate: 0, ignored: 0, leadsCreated: 0, statuses: 0 };
  if (events.length) await mapEnvNumbers();
  const allowed = env('WHATSAPP_PHONE_NUMBER_IDS').split(',').map(s => s.trim()).filter(Boolean);
  const nums = events.length ? await db.waNumber.findMany({ include: { owner: true } }) : [];
  for (const ev of events) {
    const num = nums.find(n => n.phoneNumberId && n.phoneNumberId === ev.phoneNumberId);
    if (!num || (allowed.length && !allowed.includes(ev.phoneNumberId))) { r.ignored++; continue; }
    if (await db.waMessage.findUnique({ where: { waMessageId: ev.id } })) { r.duplicate++; continue; }
    const phone = last10(ev.wa); if (phone.length !== 10) { r.ignored++; continue; }
    let lead = await db.lead.findUnique({ where: { phone } });
    if (!lead) {
      const owner = await pickOwner(num, ev.ad?.adId || ''); if (!owner) { r.ignored++; continue; }
      const adMeta = ev.ad?.adId ? await db.metaAd.findUnique({ where: { adId: ev.ad.adId }, select: { adsetName: true, name: true, campaignName: true } }).catch(() => null) : null;
      const adLabel = adMeta ? [adMeta.campaignName, adMeta.adsetName, adMeta.name].filter(Boolean).join(' > ') : (ev.ad?.adId || '');
      const id = clientId('', 'l');
      try {
        lead = await db.$transaction(async tx => {
          const l = await tx.lead.create({ data: { id, name: (ev.name || phone).slice(0, 120), phone, ownerId: owner.id, stage: 'New', value: 0, follow: istDay(1), source: ev.ad ? 'Meta Ad' : 'WhatsApp', adId: ev.ad?.adId || '', waNumberIndex: num.idx, u: BigInt(now()) } });
          await tx.activity.create({ data: { id: clientId('', 'a'), leadId: id, type: 'note', text: `Lead generated (${ev.ad ? 'Meta Ad' : 'WhatsApp'}) · Assigned to ${owner.name}${adLabel ? ` · ${adLabel}` : ''}`, source: 'whatsapp', byId: null, byName: 'WhatsApp', at: new Date(), u: BigInt(now()) } });
          return l;
        });
        r.leadsCreated++;
      } catch (e) { if (e?.code !== 'P2002') throw e; lead = await db.lead.findUnique({ where: { phone } }); if (!lead) throw e; }
    } else if (ev.ad?.adId && !lead.adId) await db.lead.update({ where: { id: lead.id }, data: { adId: ev.ad.adId, u: BigInt(now()) } });
    try {
      await db.waMessage.create({ data: { waMessageId: ev.id, leadId: lead.id, numberIdx: num.idx, phoneNumberId: ev.phoneNumberId, customerWa: ev.wa, direction: ev.direction, echo: ev.echo, kind: ev.type, body: ev.body.slice(0, 4000), adId: ev.ad?.adId || '', status: ev.direction === 'in' ? 'received' : 'sent', at: ev.at, u: BigInt(now()) } });
      await db.activity.create({ data: { id: clientId('', 'a'), leadId: lead.id, type: 'chat', text: `WhatsApp (${ev.direction === 'in' ? 'Customer' : 'Echo'}): ${ev.body.slice(0, 500)}`, source: 'whatsapp', byId: null, byName: ev.direction === 'in' ? (ev.name || lead.name) : 'WhatsApp', at: ev.at, u: BigInt(now()) } }).catch(() => {});
      r.saved++;
    } catch (e) { if (e?.code === 'P2002') r.duplicate++; else throw e; }
  }
  for (const s of statuses) { const x = await db.waMessage.updateMany({ where: { waMessageId: s.id }, data: { status: s.status } }); r.statuses += x.count; }
  return r;
}

// ---------- Inbox ----------
const windowOpen = d => !!d && now() - d.getTime() < DAY; // customer ke last message ke 24 ghante
const serMsg = m => ({ id: m.id, direction: m.direction, echo: m.echo, kind: m.kind, body: m.body, status: m.status, at: m.at.toISOString() });
export async function listChats(user, q = {}) {
  await mapEnvNumbers().catch(() => {});
  const hasFilter = q.number !== undefined && q.number !== '';
  const lineNum = hasFilter ? Number(q.number) || 0 : null;
  const w = { lead: scope(user), ...(hasFilter ? { numberIdx: lineNum } : {}) };
  const [msgs, leads, nums] = await Promise.all([
    db.waMessage.findMany({ where: w, orderBy: { at: 'desc' }, take: 1500 }),
    db.lead.findMany({
      where: { ...scope(user), ...(hasFilter ? { waNumberIndex: lineNum } : {}) },
      include: { owner: { select: { name: true } } },
      orderBy: { updatedAt: 'desc' },
      take: 300,
    }),
    db.waNumber.findMany({ where: { active: true }, orderBy: { idx: 'asc' }, select: { idx: true, label: true, display: true, phoneNumberId: true } }),
  ]);
  const by = new Map();
  for (const m of msgs) { const c = by.get(m.leadId) || { last: m, lastIn: null }; if (!c.lastIn && m.direction === 'in') c.lastIn = m.at; by.set(m.leadId, c); }
  const leadIds = new Set(leads.map(l => l.id));
  const extraIds = [...by.keys()].filter(id => !leadIds.has(id));
  const extraLeads = extraIds.length ? await db.lead.findMany({ where: { id: { in: extraIds } }, include: { owner: { select: { name: true } } } }) : [];
  const allLeads = [...leads, ...extraLeads];
  const chats = allLeads.map(l => {
    const c = by.get(l.id);
    return {
      leadId: l.id,
      name: l.name,
      phone: l.phone,
      line: c ? c.last.numberIdx : l.waNumberIndex,
      owner: l.owner?.name || '',
      last: c ? serMsg(c.last) : null,
      windowOpen: c ? windowOpen(c.lastIn) : false,
    };
  }).sort((a, b) => {
    if (a.last && b.last) return a.last.at < b.last.at ? 1 : -1;
    if (a.last) return -1;
    if (b.last) return 1;
    return 0;
  });
  const hasWaNum = nums.some(n => !!n.phoneNumberId);
  return { chats, numbers: nums, connected: waMissing().length === 0 && hasWaNum };
}
async function chatLead(user, leadId) { const l = await db.lead.findFirst({ where: { id: String(leadId || ''), ...scope(user) } }); if (!l) throw new ApiError(404, 'Chat not found (or you do not have access to this lead)'); return l; }
export async function chatMessages(user, leadId) {
  const l = await chatLead(user, leadId);
  const ms = await db.waMessage.findMany({ where: { leadId: l.id }, orderBy: { at: 'asc' }, take: 500 }), lastIn = [...ms].reverse().find(m => m.direction === 'in');
  return { lead: serLead({ ...l, owner: null }), messages: ms.map(serMsg), windowOpen: windowOpen(lastIn?.at) };
}
async function graph(path, body, method = 'POST') {
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(GRAPH() + path, { method, signal: ctl.signal, headers: { Authorization: 'Bearer ' + env('META_ACCESS_TOKEN'), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new ApiError(502, 'WhatsApp (Meta) error: ' + (j?.error?.message || r.status));
    return j;
  } catch (e) { if (e instanceof ApiError) throw e; throw new ApiError(502, 'Unable to connect to Meta'); } finally { clearTimeout(tm); }
}
export async function sendMessage(user, b) {
  const l = await chatLead(user, b.leadId);
  if (!env('META_ACCESS_TOKEN')) throw new ApiError(503, 'Not connected: Add META_ACCESS_TOKEN to .env');
  const num = await db.waNumber.findUnique({ where: { idx: l.waNumberIndex } });
  if (!num?.phoneNumberId) throw new ApiError(503, 'Not connected: Phone Number ID is not configured for this number');
  const last = await db.waMessage.findFirst({ where: { leadId: l.id }, orderBy: { at: 'desc' } });
  const lastIn = await db.waMessage.findFirst({ where: { leadId: l.id, direction: 'in' }, orderBy: { at: 'desc' } });
  const to = lastIn?.customerWa || last?.customerWa || (env('WHATSAPP_DEFAULT_COUNTRY_CODE') || '91') + l.phone;
  let payload, shown;
  if (b.template) {
    const name = String(b.template.name || '').trim(), lang = String(b.template.language || 'en').trim();
    if (!/^[a-z0-9_]{1,200}$/.test(name)) throw bad('Invalid template name (lowercase letters, numbers, and _ only)');
    if (!/^[a-z]{2,3}(_[A-Z]{2})?$/.test(lang)) throw bad('Invalid template language (e.g. en, hi, en_US)');
    payload = { messaging_product: 'whatsapp', to, type: 'template', template: { name, language: { code: lang } } }; shown = `[template] ${name}`;
  } else {
    if (!windowOpen(lastIn?.at)) throw new ApiError(409, '24-hour window is closed. You can only send an approved template until the customer replies.', { windowClosed: true });
    const t = text(b.text, 'Message', { max: 4000 }); payload = { messaging_product: 'whatsapp', to, type: 'text', text: { body: t } }; shown = t;
  }
  const j = await graph(`/${num.phoneNumberId}/messages`, payload), id = j?.messages?.[0]?.id;
  if (!id) throw new ApiError(502, 'Meta did not return a message ID');
  const m = await db.waMessage.create({ data: { waMessageId: id, leadId: l.id, numberIdx: num.idx, phoneNumberId: num.phoneNumberId, customerWa: to, direction: 'out', echo: false, kind: payload.type, body: shown, status: 'sent', at: new Date(), u: BigInt(now()) } });
  return { message: serMsg(m) };
}
export async function testWhatsApp() {
  const miss = waMissing(); if (miss.length) return { ok: false, error: 'Not connected: Missing ' + miss.join(', ') };
  await mapEnvNumbers();
  const n = await db.waNumber.findFirst({ where: { NOT: { phoneNumberId: '' } }, orderBy: { idx: 'asc' } }); if (!n) return { ok: false, error: 'No Phone Number ID configured (WHATSAPP_PHONE_NUMBER_IDS)' };
  try { const j = await graph(`/${n.phoneNumberId}?fields=display_phone_number,verified_name`, null, 'GET'); return { ok: true, detail: `${j.verified_name || ''} ${j.display_phone_number || ''}`.trim() }; } catch (e) { return { ok: false, error: e.message }; }
}
