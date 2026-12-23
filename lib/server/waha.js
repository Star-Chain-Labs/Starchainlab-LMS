// WhatsApp Web (QR login) ke liye WAHA server ka client. Cloud API wale inbox se bilkul alag.
import crypto from 'crypto';
import { ApiError, bad } from './util';

const env = k => (process.env[k] || '').trim();
// Har CRM user ka apna session
export const sessionOf = uid => `u_${uid}`;
export const hookToken = () => crypto.createHmac('sha256', env('WAHA_API_KEY')).update('waweb-hook').digest('hex');
export const wahaReady = () => !!(env('WAHA_URL') && env('WAHA_API_KEY'));

async function waha(path, { method = 'GET', body, binary, allow = [], timeoutMs = 15000 } = {}, attempt = 0) {
  if (!wahaReady()) throw new ApiError(400, 'Set WAHA_URL and WAHA_API_KEY in the environment variables');
  let r;
  try {
    r = await fetch(env('WAHA_URL').replace(/\/+$/, '') + path, {
      method, cache: 'no-store', signal: AbortSignal.timeout(timeoutMs),
      headers: { 'X-Api-Key': env('WAHA_API_KEY'), Accept: binary ? 'image/png' : 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    if (attempt < 2 && method === 'GET') { await new Promise(x => setTimeout(x, 800 * (attempt + 1))); return waha(path, { method, body, binary, allow, timeoutMs }, attempt + 1); }
    throw new ApiError(502, 'WAHA server is not reachable');
  }
  if (allow.includes(r.status)) return null;
  if (attempt < 2 && method === 'GET' && [500, 502, 503, 504].includes(r.status)) {
    await new Promise(x => setTimeout(x, 800 * (attempt + 1)));
    return waha(path, { method, body, binary, allow, timeoutMs }, attempt + 1);
  }
  // WAHA ka 401 aage 401 nahi bhejna, warna CRM user logout ho jayega
  if (!r.ok) {
    const j = await r.json().catch(() => null);
    throw new ApiError(500, r.status === 401 ? 'WAHA_API_KEY is wrong' : (j?.message || `WAHA request failed (${r.status})`));
  }
  if (binary) return Buffer.from(await r.arrayBuffer());
  return r.json().catch(() => ({}));
}

export async function sessionState(S) {
  if (!wahaReady()) return { configured: false };
  let s = await waha(`/api/sessions/${S}`, { allow: [404] });
  // Har poll par restart karne se session baar-baar toot'ta hai, isliye 90s cooldown
  const restarts = (globalThis.__wahaRestarts ||= new Map());
  if (s && (s.status === 'STOPPED' || s.status === 'FAILED') && Date.now() - (restarts.get(S) || 0) > 90000) {
    restarts.set(S, Date.now());
    await waha(`/api/sessions/${S}/${s.status === 'FAILED' ? 'restart' : 'start'}`, { method: 'POST', allow: [404, 422] }).catch(() => {});
    s = await waha(`/api/sessions/${S}`, { allow: [404] }).catch(() => s);
  }
  const status = s?.status || 'STOPPED';
  let qr = '';
  if (status === 'SCAN_QR_CODE') {
    const png = await waha(`/api/${S}/auth/qr`, { binary: true, allow: [404, 422] });
    if (png) qr = 'data:image/png;base64,' + png.toString('base64');
  }
  let me = s?.me ? { id: s.me.id, name: s.me.pushName || '', phone: String(s.me.id || '').split('@')[0], pic: '', about: '' } : null;
  if (status === 'WORKING' && me?.id) {
    const cid = encodeURIComponent(me.id);
    const [pic, about] = await Promise.all([
      waha(`/api/contacts/profile-picture?contactId=${cid}&session=${S}`, { allow: [404, 422] }).catch(() => null),
      waha(`/api/contacts/about?contactId=${cid}&session=${S}`, { allow: [404, 422] }).catch(() => null),
    ]);
    me = { ...me, pic: pic?.profilePictureURL || '', about: about?.about || '' };
  }
  return { configured: true, status, qr, me };
}

export async function updateMyProfile(S, { name, status, picture } = {}) {
  const jobs = [];
  if (typeof name === 'string' && name.trim()) jobs.push(waha(`/api/${S}/profile/name`, { method: 'PUT', body: { name: name.trim() } }));
  if (typeof status === 'string') jobs.push(waha(`/api/${S}/profile/status`, { method: 'PUT', body: { status: status.trim() } }));
  if (picture?.data) jobs.push(waha(`/api/${S}/profile/picture`, { method: 'PUT', body: { file: { mimetype: picture.mime || 'image/jpeg', data: picture.data } } }));
  if (jobs.length) await Promise.all(jobs);
  return { ok: true };
}

// base = CRM ka public URL; WAHA naye messages wahin bhejta hai
export async function startSession(S, base) {
  const config = {
    noweb: { store: { enabled: true, fullSync: false } },
    webhooks: [{ url: `${base}/api/wa-web/hook`, events: ['message.any'], customHeaders: [{ name: 'X-Hook-Token', value: hookToken() }] }],
  };
  const s = await waha(`/api/sessions/${S}`, { allow: [404] });
  if (!s) await waha('/api/sessions', { method: 'POST', body: { name: S, start: true, config } });
  else {
    // Config PUT se session restart hota hai. localhost wala CRM live https webhook ko overwrite na kare.
    const cur = s.config?.webhooks?.[0]?.url || '', next = config.webhooks[0].url;
    const isPublic = u => u.startsWith('https://') && !/localhost|127\.0\.0\.1/.test(u);
    if (cur !== next && (!cur || isPublic(next))) await waha(`/api/sessions/${S}`, { method: 'PUT', body: { name: S, config: { ...s.config, ...config } } });
    if (s.status === 'FAILED') await waha(`/api/sessions/${S}/restart`, { method: 'POST' });
    else if (s.status === 'STOPPED') await waha(`/api/sessions/${S}/start`, { method: 'POST' });
  }
  return { ok: true };
}

export async function logoutSession(S) {
  await waha(`/api/sessions/${S}/logout`, { method: 'POST' });
  return { ok: true };
}

// Phone number WhatsApp par hai to uska chatId, warna ''
export async function findChat(S, phone) {
  const r = await waha(`/api/contacts/check-exists?phone=${encodeURIComponent(phone)}&session=${S}`);
  return r?.numberExists ? idStr(r.chatId) : '';
}

// @lid wali chat id se asli phone number
export async function phoneOf(S, id) {
  if (!id.endsWith('@lid')) return id.split('@')[0];
  const r = await waha(`/api/${S}/lids/${encodeURIComponent(id)}`, { allow: [404] });
  return String(r?.pn || '').split('@')[0];
}

const idStr = v => String(v?._serialized || v || '');
const preview = m => !m ? '' : m.body || (m.hasMedia ? '📎 Media' : '');
export function chatId(v) {
  const s = String(v || '');
  if (!/^[\w.\-:]+@(c\.us|g\.us|lid|s\.whatsapp\.net)$/.test(s)) throw bad('Invalid chat id');
  return s;
}

export async function listChats(S) {
  const list = await waha(`/api/${S}/chats/overview?limit=200&offset=0`);
  return {
    chats: (Array.isArray(list) ? list : []).map(c => {
      const rawU = Number(c.unreadCount ?? c.unread ?? c._chat?.unreadCount ?? 0) || 0;
      return {
        id: idStr(c.id),
        name: c.name || idStr(c.id).split('@')[0],
        last: preview(c.lastMessage),
        at: (c.lastMessage?.timestamp || 0) * 1000,
        lastFromMe: !!c.lastMessage?.fromMe,
        unread: rawU === -1 ? 1 : Math.max(0, rawU),
        pic: String(c.picture || c._chat?.picture || ''),
      };
    }),
  };
}

const WA_LABEL_HEX = ['#ff9485', '#64c4ff', '#ffd429', '#dfaef0', '#99b6c1', '#55ccb3', '#ff9dff', '#d3a91d', '#6d7cce', '#d7e752', '#00d0e2', '#ffc5c7', '#93ceac', '#f74848', '#00a0f2', '#83e422', '#ffaf04', '#b5ebff', '#9ba6ff', '#9368cf'];

export async function listLabels(S) {
  const raw = await waha(`/api/${S}/labels`, { allow: [400, 404, 422, 501] }).catch(() => null);
  if (!Array.isArray(raw) || !raw.length) return [];
  const rows = await Promise.all(raw.map(async lb => {
    const id = String(lb?.id ?? '').trim();
    const name = String(lb?.name || '').trim();
    if (!id || !name) return null;
    const colorHex = /^#[0-9a-fA-F]{6}$/.test(String(lb?.colorHex || ''))
      ? lb.colorHex
      : (typeof lb?.color === 'number' && WA_LABEL_HEX[lb.color]) ? WA_LABEL_HEX[lb.color] : '#64748b';
    const chatList = await waha(`/api/${S}/labels/${encodeURIComponent(id)}/chats`, { allow: [400, 404, 422, 501] }).catch(() => null);
    const arr = Array.isArray(chatList) ? chatList : (Array.isArray(chatList?.chats) ? chatList.chats : []);
    const chatIds = arr.map(c => idStr(c?.id || c)).filter(Boolean);
    return { id, name, color: colorHex, chatIds };
  }));
  return rows.filter(Boolean);
}

export async function listContacts(S) {
  const list = await waha(`/api/contacts/all?session=${S}&limit=5000&offset=0`, { timeoutMs: 25000 });
  return { contacts: (Array.isArray(list) ? list : []).map(c => ({ id: idStr(c.id), name: c.name || c.pushname || c.pushName || '', pic: String(c.picture || c.profilePictureUrl || '') }))
    .filter(c => /@(c\.us|s\.whatsapp\.net)$/.test(c.id))
    .map(c => ({ ...c, name: c.name || c.id.split('@')[0] }))
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))) };
}

const mediaPath = u => {
  const s = String(u || '').trim();
  const idx = s.indexOf('/api/files/');
  return idx >= 0 ? s.slice(idx) : '';
};

export async function listMessages(S, id, limit = 20) {
  const qId = encodeURIComponent(chatId(id));
  // Media yahan download nahi hota (isi se chat slow khulti thi); file khulne par /media se aati hai
  const list = await waha(`/api/${S}/chats/${qId}/messages?limit=${limit}&downloadMedia=false&sortBy=timestamp&sortOrder=desc`, { timeoutMs: 12000 });
  return {
    messages: (Array.isArray(list) ? list : []).map(m => {
      const mp = m.hasMedia ? `id:${id}|${idStr(m.id)}` : '';
      const ack = m.ack != null ? Number(m.ack) : (m.ackName === 'READ' || m.ackName === 'PLAYED' ? 3 : m.ackName === 'DEVICE' ? 2 : m.fromMe ? 1 : 0);
      return {
        id: idStr(m.id),
        body: String(m.body || ''),
        out: !!m.fromMe,
        ack,
        at: (m.timestamp || 0) * 1000,
        media: m.hasMedia ? { path: mp, mime: String(m.media?.mimetype || m._data?.mimetype || ''), name: String(m.media?.filename || m._data?.filename || ''), size: Number(m._data?.size || m.media?.size || 0) } : null,
      };
    }).sort((a, b) => a.at - b.at),
  };
}

export async function contactProfile(S, id) {
  const cid = encodeURIComponent(chatId(id));
  const [info, about, pic] = await Promise.all([
    waha(`/api/contacts?contactId=${cid}&session=${S}`, { allow: [404, 422] }).catch(() => null),
    waha(`/api/contacts/about?contactId=${cid}&session=${S}`, { allow: [404, 422] }).catch(() => null),
    waha(`/api/contacts/profile-picture?contactId=${cid}&session=${S}`, { allow: [404, 422] }).catch(() => null),
  ]);
  return {
    name: info?.name || info?.pushname || info?.pushName || '',
    about: about?.about || info?.status || '',
    pic: pic?.profilePictureURL || info?.picture || '',
  };
}

export async function sendTyping(S, id, on = true) {
  await waha(on ? '/api/startTyping' : '/api/stopTyping', { method: 'POST', body: { session: S, chatId: chatId(id) }, allow: [400, 404, 422, 501] }).catch(() => {});
}

export async function sendSeen(S, id) {
  await waha('/api/sendSeen', { method: 'POST', body: { session: S, chatId: chatId(id) }, allow: [400, 404, 422, 501] }).catch(() => {});
}

export async function sendText(S, id, message, replyTo = '') {
  const res = await waha('/api/sendText', { method: 'POST', body: { session: S, chatId: chatId(id), text: message, ...(replyTo ? { reply_to: replyTo } : {}) } });
  return { ok: true, id: idStr(res?.id || res?._data?.id || res?.key?.id) };
}

export async function sendMedia(S, id, { data, mime, name }, caption = '', replyTo = '') {
  const m = String(mime || 'application/octet-stream');
  const ep = m.startsWith('image/') ? '/api/sendImage' : m.startsWith('video/') ? '/api/sendVideo' : m.startsWith('audio/') ? '/api/sendVoice' : '/api/sendFile';
  const payload = { session: S, chatId: chatId(id), file: { mimetype: m, filename: String(name || 'file'), data: String(data || '') }, ...(caption ? { caption } : {}), ...(replyTo ? { reply_to: replyTo } : {}) };
  let res;
  try {
    res = await waha(ep, { method: 'POST', body: payload });
  } catch (e) {
    if (ep === '/api/sendVoice') res = await waha('/api/sendFile', { method: 'POST', body: payload });
    else throw e;
  }
  return { ok: true, id: idStr(res?.id || res?._data?.id || res?.key?.id) };
}

export async function deleteChat(S, id) {
  await waha(`/api/${S}/chats/${encodeURIComponent(chatId(id))}`, { method: 'DELETE', allow: [404] });
  return { ok: true };
}

export async function createGroup(S, name, participants = []) {
  const gName = String(name || '').trim();
  if (!gName) throw bad('Group name is required');
  const list = (Array.isArray(participants) ? participants : [])
    .map(p => String(p || '').replace(/\D/g, '').slice(-10))
    .filter(p => p.length === 10)
    .map(p => ({ id: `91${p}@c.us` }));
  if (!list.length) throw bad('Select at least 1 participant');
  const res = await waha(`/api/${S}/groups`, { method: 'POST', body: { name: gName, participants: list } });
  return { ok: true, id: idStr(res?.id || res?.gid), name: gName };
}

export async function deleteMessage(S, id, messageId, everyone = false) {
  const mid = encodeURIComponent(String(messageId || ''));
  await waha(`/api/${S}/chats/${encodeURIComponent(chatId(id))}/messages/${mid}?everyone=${everyone ? 'true' : 'false'}`, { method: 'DELETE', allow: [404] });
  return { ok: true };
}

export async function reactMessage(S, messageId, reaction) {
  await waha('/api/reaction', { method: 'PUT', body: { session: S, messageId: String(messageId || ''), reaction: String(reaction || '') } });
  return { ok: true };
}

export async function fetchMedia(S, path) {
  const [cid, mid] = String(path || '').replace(/^id:/, '').split('|');
  if (!String(path).startsWith('id:') || !mid) throw bad('Invalid media path');
  const base = `/api/${S}/chats/${encodeURIComponent(chatId(cid))}/messages`;
  let m = await waha(`${base}/${encodeURIComponent(mid)}?downloadMedia=true`, { allow: [400, 404, 422, 501], timeoutMs: 25000 });
  if (!m?.media?.url) {
    const list = await waha(`${base}?limit=40&downloadMedia=true&sortBy=timestamp&sortOrder=desc`, { timeoutMs: 30000 });
    m = (Array.isArray(list) ? list : []).find(x => idStr(x.id) === mid);
  }
  const p = mediaPath(m?.media?.url || m?.mediaUrl);
  if (!p || p.includes('..')) throw new ApiError(404, 'Media not available');
  const r = await fetch(env('WAHA_URL').replace(/\/+$/, '') + p, { cache: 'no-store', signal: AbortSignal.timeout(20000), headers: { 'X-Api-Key': env('WAHA_API_KEY') } });
  if (!r.ok) throw new ApiError(r.status === 404 ? 404 : 502, 'Media fetch failed');
  return { buf: Buffer.from(await r.arrayBuffer()), type: r.headers.get('content-type') || 'application/octet-stream' };
}
