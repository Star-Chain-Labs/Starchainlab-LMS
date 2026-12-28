import crypto from 'crypto';
import { db } from './db';
import { getSetting, setSetting } from './services';
import { ApiError, bad } from './util';

const env = k => (process.env[k] || '').trim();
export const gmailConfigured = () => !!(env('GOOGLE_OAUTH_CLIENT_ID') && env('GOOGLE_OAUTH_CLIENT_SECRET'));
const keyOf = uid => `gmail:${uid}`;

export function baseUrl(url) {
  const a = env('APP_URL').replace(/\/+$/, '');
  return a.startsWith('https://') && !a.includes('localhost') ? a : url.origin;
}

export function signState(payload) {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', env('AUTH_SECRET') || 'dev').update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyState(state) {
  const [data, sig] = String(state || '').split('.');
  if (!data || !sig) return null;
  const exp = crypto.createHmac('sha256', env('AUTH_SECRET') || 'dev').update(data).digest('base64url');
  if (sig.length !== exp.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(exp))) return null;
  try { return JSON.parse(Buffer.from(data, 'base64url').toString()); } catch { return null; }
}

export function oauthUrl(origin, { mode = 'connect', userId = '' }) {
  if (!gmailConfigured()) throw new ApiError(400, 'Add GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET to environment variables');
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.searchParams.set('client_id', env('GOOGLE_OAUTH_CLIENT_ID'));
  u.searchParams.set('redirect_uri', `${origin}/api/gmail/callback`);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('access_type', 'offline');
  u.searchParams.set('prompt', 'consent');
  u.searchParams.set('scope', 'openid email profile https://mail.google.com/ https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/drive');
  u.searchParams.set('state', signState({ mode, userId, ts: Date.now() }));
  return u.toString();
}

export async function exchangeCode(origin, code) {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env('GOOGLE_OAUTH_CLIENT_ID'),
      client_secret: env('GOOGLE_OAUTH_CLIENT_SECRET'),
      redirect_uri: `${origin}/api/gmail/callback`,
      grant_type: 'authorization_code',
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new ApiError(400, j.error_description || 'Google OAuth failed');
  const ur = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', { headers: { Authorization: `Bearer ${j.access_token}` } });
  const profile = await ur.json().catch(() => ({}));
  return { tokens: j, email: String(profile.email || '').toLowerCase(), name: String(profile.name || ''), pic: String(profile.picture || '') };
}

export async function saveGmailTokens(uid, { email, name, pic, tokens }) {
  const prev = await getGmailTokens(uid);
  const data = {
    email: email || prev?.email || '',
    name: name || prev?.name || '',
    pic: pic || prev?.pic || '',
    scope: tokens.scope || prev?.scope || '',
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token || prev?.refresh_token || '',
    exp: Date.now() + ((Number(tokens.expires_in) || 3500) - 60) * 1000,
  };
  await setSetting(keyOf(uid), JSON.stringify(data));
  if (String(data.scope || '').includes('calendar')) await setSetting(`cal:error:${uid}`, '').catch(() => {});
  return data;
}

export async function getGmailTokens(uid) {
  const raw = await getSetting(keyOf(uid), '');
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

export async function disconnectGmail(uid) {
  await setSetting(keyOf(uid), '');
  return { ok: true };
}

async function accessToken(uid, force = false) {
  const t = await getGmailTokens(uid);
  if (!t) throw new ApiError(400, 'Gmail not connected');
  if (!force && t.access_token && t.exp > Date.now()) return t;
  if (!t.refresh_token) throw new ApiError(400, 'Gmail session expired — please reconnect');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env('GOOGLE_OAUTH_CLIENT_ID'),
      client_secret: env('GOOGLE_OAUTH_CLIENT_SECRET'),
      refresh_token: t.refresh_token,
      grant_type: 'refresh_token',
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new ApiError(400, 'Gmail token refresh failed — please reconnect');
  return saveGmailTokens(uid, { email: t.email, tokens: j });
}

async function gfetch(uid, path, { method = 'GET', body } = {}, retried = false) {
  const t = await accessToken(uid, retried);
  const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me${path}`, {
    method,
    cache: 'no-store',
    headers: { Authorization: `Bearer ${t.access_token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 401 && !retried) return gfetch(uid, path, { method, body }, true);
  if (r.status === 204) return {};
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(502, j?.error?.message || `Gmail API error (${r.status})`);
  return j;
}

const hdr = (headers, name) => (headers || []).find(h => String(h.name || '').toLowerCase() === name.toLowerCase())?.value || '';

function decodeB64Url(s) {
  if (!s) return '';
  return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
}

function extractParts(payload, out = { html: '', text: '', files: [] }) {
  if (!payload) return out;
  const mime = String(payload.mimeType || '').toLowerCase();
  if (payload.filename && payload.body?.attachmentId) {
    out.files.push({ id: payload.body.attachmentId, name: payload.filename, mime, size: payload.body.size || 0 });
  } else if (mime === 'text/html' && payload.body?.data) {
    out.html += decodeB64Url(payload.body.data);
  } else if (mime === 'text/plain' && payload.body?.data) {
    out.text += decodeB64Url(payload.body.data);
  }
  for (const p of payload.parts || []) extractParts(p, out);
  return out;
}

export async function listMail(uid, { folder = 'INBOX', q = '', pageToken = '' } = {}) {
  const u = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages');
  u.searchParams.set('maxResults', '25');
  if (folder && folder !== 'ALL') u.searchParams.set('labelIds', folder);
  if (folder === 'TRASH' || folder === 'SPAM') u.searchParams.set('includeSpamTrash', 'true');
  if (q.trim()) u.searchParams.set('q', q.trim());
  if (pageToken) u.searchParams.set('pageToken', pageToken);
  const res = await gfetch(uid, u.pathname.replace('/gmail/v1/users/me', '') + u.search);
  const ids = (res.messages || []).map(m => m.id);
  const items = await Promise.all(ids.map(id => gfetch(uid, `/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`).catch(() => null)));
  return {
    nextPageToken: res.nextPageToken || '',
    messages: items.filter(Boolean).map(m => {
      const h = m.payload?.headers;
      const labels = m.labelIds || [];
      return {
        id: m.id,
        threadId: m.threadId,
        from: hdr(h, 'From'),
        to: hdr(h, 'To'),
        subject: hdr(h, 'Subject') || '(No subject)',
        date: hdr(h, 'Date'),
        at: Number(m.internalDate || 0),
        snippet: m.snippet || '',
        unread: labels.includes('UNREAD'),
        starred: labels.includes('STARRED'),
        labels,
      };
    }),
  };
}

export async function readMail(uid, id) {
  const m = await gfetch(uid, `/messages/${encodeURIComponent(id)}?format=full`);
  const h = m.payload?.headers;
  const parts = extractParts(m.payload);
  return {
    id: m.id,
    threadId: m.threadId,
    from: hdr(h, 'From'),
    to: hdr(h, 'To'),
    cc: hdr(h, 'Cc'),
    subject: hdr(h, 'Subject') || '(No subject)',
    date: hdr(h, 'Date'),
    messageId: hdr(h, 'Message-ID'),
    unread: (m.labelIds || []).includes('UNREAD'),
    starred: (m.labelIds || []).includes('STARRED'),
    labels: m.labelIds || [],
    html: parts.html,
    text: parts.text,
    files: parts.files,
  };
}

export async function getAttachment(uid, messageId, attachmentId) {
  const j = await gfetch(uid, `/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`);
  const b64 = String(j?.data || '').replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(b64, 'base64');
}

function cleanName(n) {
  return String(n || 'file').replace(/[\r\n"\\]/g, '_').slice(0, 120) || 'file';
}

function wrapB64(buf) {
  return Buffer.from(buf).toString('base64').replace(/.{1,76}/g, '$&\r\n').trimEnd();
}

function buildRawMime({ from = '', to, cc, bcc, subject, body, html = '', inReplyTo, attachments = [] }) {
  const subj = String(subject || '').replace(/[\r\n]+/g, ' ');
  const encSubj = /[^\x20-\x7E]/.test(subj) ? `=?UTF-8?B?${Buffer.from(subj, 'utf8').toString('base64')}?=` : subj;
  const domain = String(from || '').match(/@([^\s>]+)/)?.[1] || 'gmail.com';
  const headers = [
    from ? `From: ${from}` : '',
    from ? `Reply-To: ${from}` : '',
    `To: ${to}`,
    cc ? `Cc: ${cc}` : '',
    bcc ? `Bcc: ${bcc}` : '',
    `Subject: ${encSubj}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@${domain}>`,
    inReplyTo ? `In-Reply-To: ${inReplyTo}` : '',
    inReplyTo ? `References: ${inReplyTo}` : '',
    'MIME-Version: 1.0',
  ].filter(Boolean);

  const plain = String(body || '') || String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const hasHtml = !!String(html || '').trim();
  const atts = Array.isArray(attachments) ? attachments.filter(a => a?.data) : [];

  let bodyBlock = '';
  if (hasHtml) {
    const alt = `alt_${crypto.randomUUID().replace(/-/g, '')}`;
    const altPart = [
      `Content-Type: multipart/alternative; boundary="${alt}"`,
      '',
      `--${alt}`,
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      wrapB64(Buffer.from(plain, 'utf8')),
      `--${alt}`,
      'Content-Type: text/html; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      wrapB64(Buffer.from(String(html), 'utf8')),
      `--${alt}--`,
    ].join('\r\n');
    const inlineAtts = atts.filter(a => a.cid);
    const fileAtts = atts.filter(a => !a.cid);

    let contentBlock = altPart;
    if (inlineAtts.length) {
      const rel = `rel_${crypto.randomUUID().replace(/-/g, '')}`;
      const relParts = [
        `Content-Type: multipart/related; boundary="${rel}"`,
        '',
        `--${rel}`,
        altPart,
      ];
      for (const a of inlineAtts) {
        const nm = cleanName(a.name);
        const ct = String(a.type || 'image/png').replace(/[\r\n;]/g, '');
        relParts.push(
          `--${rel}`,
          `Content-Type: ${ct}; name="${nm}"`,
          `Content-Disposition: inline; filename="${nm}"`,
          `Content-ID: <${String(a.cid).replace(/[<>]/g, '')}>`,
          'Content-Transfer-Encoding: base64',
          '',
          String(a.data).replace(/\s+/g, '').replace(/.{1,76}/g, '$&\r\n').trimEnd()
        );
      }
      relParts.push(`--${rel}--`);
      contentBlock = relParts.join('\r\n');
    }

    if (!fileAtts.length) {
      bodyBlock = contentBlock;
    } else {
      const mix = `mix_${crypto.randomUUID().replace(/-/g, '')}`;
      const parts = [
        `Content-Type: multipart/mixed; boundary="${mix}"`,
        '',
        `--${mix}`,
        contentBlock,
      ];
      for (const a of fileAtts) {
        const nm = cleanName(a.name);
        const ct = String(a.type || 'application/octet-stream').replace(/[\r\n;]/g, '');
        parts.push(
          `--${mix}`,
          `Content-Type: ${ct}; name="${nm}"`,
          `Content-Disposition: attachment; filename="${nm}"`,
          'Content-Transfer-Encoding: base64',
          '',
          String(a.data).replace(/\s+/g, '').replace(/.{1,76}/g, '$&\r\n').trimEnd()
        );
      }
      parts.push(`--${mix}--`);
      bodyBlock = parts.join('\r\n');
    }
  } else if (atts.length) {
    const mix = `mix_${crypto.randomUUID().replace(/-/g, '')}`;
    const parts = [
      `Content-Type: multipart/mixed; boundary="${mix}"`,
      '',
      `--${mix}`,
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      wrapB64(Buffer.from(plain, 'utf8')),
    ];
    for (const a of atts) {
      const nm = cleanName(a.name);
      const ct = String(a.type || 'application/octet-stream').replace(/[\r\n;]/g, '');
      parts.push(
        `--${mix}`,
        `Content-Type: ${ct}; name="${nm}"`,
        `Content-Disposition: attachment; filename="${nm}"`,
        'Content-Transfer-Encoding: base64',
        '',
        String(a.data).replace(/\s+/g, '').replace(/.{1,76}/g, '$&\r\n').trimEnd()
      );
    }
    parts.push(`--${mix}--`);
    bodyBlock = parts.join('\r\n');
  } else {
    bodyBlock = [
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      wrapB64(Buffer.from(plain, 'utf8')),
    ].join('\r\n');
  }

  return Buffer.from(`${headers.join('\r\n')}\r\n${bodyBlock}`).toString('base64url');
}

export async function sendMail(uid, { to, cc = '', bcc = '', subject = '', body = '', html = '', attachments = [], threadId = '', inReplyTo = '', draft = false }) {
  const cleanTo = String(to || '').trim();
  if (!cleanTo && !draft) throw bad('Recipient email is required');
  if (!draft && /@starchainlab\.com$/i.test(cleanTo)) {
    throw bad('Placeholder domain @starchainlab.com cannot receive email. Update user email in Team settings.');
  }
  const tok = await getGmailTokens(uid);
  const from = tok?.email ? (tok.name ? `"${String(tok.name).replace(/"/g, '')}" <${tok.email}>` : tok.email) : '';
  const raw = buildRawMime({
    from,
    to: cleanTo,
    cc: String(cc || '').trim(),
    bcc: String(bcc || '').trim(),
    subject: String(subject || ''),
    body: String(body || ''),
    html: String(html || ''),
    attachments,
    inReplyTo,
  });
  if (draft) {
    return gfetch(uid, '/drafts', { method: 'POST', body: { message: { raw, ...(threadId ? { threadId } : {}) } } });
  }
  return gfetch(uid, '/messages/send', { method: 'POST', body: { raw, ...(threadId ? { threadId } : {}) } });
}

export async function modifyMail(uid, { ids = [], op = '', labelId = '' }) {
  if (!ids.length) throw bad('Select at least one email');
  for (const id of ids) {
    const enc = encodeURIComponent(id);
    if (op === 'trash') await gfetch(uid, `/messages/${enc}/trash`, { method: 'POST' });
    else if (op === 'untrash') await gfetch(uid, `/messages/${enc}/untrash`, { method: 'POST' });
    else if (op === 'delete') {
      try {
        await gfetch(uid, `/messages/${enc}`, { method: 'DELETE' });
      } catch (e) {
        if (/insufficient authentication scopes|insufficient permission/i.test(e?.message || '')) {
          throw new ApiError(403, 'Permanent delete requires full Gmail permission. Click your Gmail avatar -> Disconnect, then Connect Gmail again.');
        }
        throw e;
      }
    }
    else if (op === 'read') await gfetch(uid, `/messages/${enc}/modify`, { method: 'POST', body: { removeLabelIds: ['UNREAD'] } });
    else if (op === 'unread') await gfetch(uid, `/messages/${enc}/modify`, { method: 'POST', body: { addLabelIds: ['UNREAD'] } });
    else if (op === 'star') await gfetch(uid, `/messages/${enc}/modify`, { method: 'POST', body: { addLabelIds: ['STARRED'] } });
    else if (op === 'unstar') await gfetch(uid, `/messages/${enc}/modify`, { method: 'POST', body: { removeLabelIds: ['STARRED'] } });
    else if (op === 'archive') await gfetch(uid, `/messages/${enc}/modify`, { method: 'POST', body: { removeLabelIds: ['INBOX'] } });
    else if (op === 'label' && labelId) await gfetch(uid, `/messages/${enc}/modify`, { method: 'POST', body: { addLabelIds: [labelId] } });
    else if (op === 'unlabel' && labelId) await gfetch(uid, `/messages/${enc}/modify`, { method: 'POST', body: { removeLabelIds: [labelId] } });
  }
  return { ok: true };
}

export async function listLabels(uid) {
  const res = await gfetch(uid, '/labels');
  const sysIds = ['INBOX', 'STARRED', 'SENT', 'DRAFT', 'SPAM', 'TRASH'];
  const wanted = (res.labels || []).filter(l => sysIds.includes(l.id) || l.type === 'user');
  const details = await Promise.all(wanted.map(l => gfetch(uid, `/labels/${encodeURIComponent(l.id)}`).catch(() => l)));
  const counts = {};
  const userLabels = [];
  for (const d of details) {
    const unread = Number(d.messagesUnread || 0);
    const total = Number(d.messagesTotal || 0);
    counts[d.id] = (d.id === 'DRAFT' || d.id === 'SENT' || d.id === 'STARRED') ? total : (unread > 0 ? unread : total);
    if (d.type === 'user') userLabels.push({ id: d.id, name: d.name, unread, total });
  }
  return { counts, labels: userLabels.sort((a, b) => a.name.localeCompare(b.name)) };
}

export async function createLabel(uid, name) {
  const n = String(name || '').trim();
  if (!n) throw bad('Label name is required');
  return gfetch(uid, '/labels', { method: 'POST', body: { name: n, labelListVisibility: 'labelShow', messageListVisibility: 'show' } });
}

export async function getAdminGmailUser() {
  const rows = await db.setting.findMany({ where: { key: { startsWith: 'gmail:' } } });
  const admins = await db.user.findMany({ where: { active: true, role: 'admin' }, select: { id: true } });
  const adminIds = new Set(admins.map(a => a.id));
  const parsed = rows.map(r => {
    try { const j = JSON.parse(r.value || '{}'); return j?.access_token || j?.refresh_token ? { uid: r.key.slice(6), ...j } : null; } catch { return null; }
  }).filter(Boolean);
  return parsed.find(x => adminIds.has(x.uid)) || parsed[0] || null;
}

export async function sendRawGmail(uid, rawBuf) {
  return gfetch(uid, '/messages/send', { method: 'POST', body: { raw: Buffer.from(rawBuf).toString('base64url') } });
}

const GMAIL_NOTIF_MEM = new Map();
export async function syncGmailNotifications(uid) {
  const last = GMAIL_NOTIF_MEM.get(uid) || 0;
  if (Date.now() - last < 45000) return;
  GMAIL_NOTIF_MEM.set(uid, Date.now());
  const t = await getGmailTokens(uid);
  if (!t?.access_token && !t?.refresh_token) return;
  const res = await gfetch(uid, '/messages?labelIds=INBOX&q=is:unread&maxResults=5');
  const ids = (res.messages || []).map(m => m.id);
  if (!ids.length) return;
  const items = await Promise.all(ids.map(id => gfetch(uid, `/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`).catch(() => null)));
  for (const m of items.filter(Boolean)) {
    const h = m.payload?.headers;
    const from = hdr(h, 'From').replace(/<[^>]+>/g, '').replace(/"/g, '').trim() || 'Gmail';
    const subj = hdr(h, 'Subject') || '(No subject)';
    await db.notification.create({
      data: { key: `gmail_msg:${uid}:${m.id}`, userId: uid, kind: 'gmail_msg', text: `Gmail: ${from} — ${subj.slice(0, 80)}` },
    }).catch(() => {});
  }
}

export async function syncFollowupCalendar(uid, lead, note = '') {
  if (!lead?.follow || !lead?.id) return null;
  let targetUid = uid;
  let tok = targetUid ? await getGmailTokens(targetUid) : null;
  if (!tok?.access_token && !tok?.refresh_token) {
    const rows = await db.setting.findMany({ where: { key: { startsWith: 'gmail:' } } });
    for (const r of rows) {
      if (!r.value) continue;
      try {
        const p = JSON.parse(r.value);
        if (p?.access_token || p?.refresh_token) {
          targetUid = r.key.slice('gmail:'.length);
          tok = p;
          break;
        }
      } catch {}
    }
  }
  if (!targetUid || (!tok?.access_token && !tok?.refresh_token)) return null;

  const t = await accessToken(targetUid);
  const f = String(lead.follow).trim().replace(' ', 'T');
  const fm = f.match(/^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2})(?::\d{2})?)?$/);
  if (!fm) return null;
  const startDt = new Date(`${fm[1]}T${fm[2] || '10:00'}:00+05:30`);
  if (Number.isNaN(startDt.getTime())) return null;
  const endDt = new Date(startDt.getTime() + 30 * 60 * 1000);

  const eventBody = {
    summary: `Follow-up: ${lead.name || 'Lead'} (${lead.phone || ''})`,
    description: `StarChain CRM Follow-up\nLead: ${lead.name || ''}\nPhone: ${lead.phone || ''}\nStage: ${lead.stage || 'New'}\nOwner: ${lead.owner || ''}${note ? `\nNote: ${note}` : ''}`,
    start: { dateTime: startDt.toISOString(), timeZone: 'Asia/Kolkata' },
    end: { dateTime: endDt.toISOString(), timeZone: 'Asia/Kolkata' },
    reminders: {
      useDefault: false,
      overrides: [
        { method: 'popup', minutes: 15 },
        { method: 'popup', minutes: 0 },
      ],
    },
  };

  const calKey = `cal:lead:${lead.id}`;
  const rawCal = await getSetting(calKey, '');
  let existingEventId = '';
  if (rawCal) {
    try { existingEventId = JSON.parse(rawCal)?.eventId || ''; } catch { existingEventId = rawCal; }
  }
  const callCal = async (method, path, retry = false) => {
    const tk = retry ? await accessToken(targetUid, true) : t;
    const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events${path}`, {
      method,
      headers: { Authorization: `Bearer ${tk.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(eventBody),
    });
    if (r.status === 401 && !retry) return callCal(method, path, true);
    return r;
  };

  let res = existingEventId ? await callCal('PATCH', `/${encodeURIComponent(existingEventId)}`) : await callCal('POST', '');
  if (existingEventId && res.status === 404) {
    res = await callCal('POST', '');
  }
  if (!res.ok) {
    const errTxt = await res.text().catch(() => '');
    console.error('[calendar] sync failed:', res.status, errTxt.slice(0, 300));
    if (res.status === 401 || res.status === 403) {
      await setSetting(`cal:error:${targetUid}`, 'Calendar permission missing — please Reconnect Gmail in Integrations').catch(() => {});
    }
    return null;
  }
  await setSetting(`cal:error:${targetUid}`, '').catch(() => {});
  const created = await res.json().catch(() => null);
  if (created?.id) {
    const meta = { eventId: created.id, htmlLink: created.htmlLink || '', follow: f, email: t.email || '', at: Date.now() };
    await setSetting(calKey, JSON.stringify(meta)).catch(() => {});
    await db.notification.create({
      data: {
        key: `cal_rem:${targetUid}:${lead.id}:${f}:${Date.now()}`,
        userId: targetUid,
        kind: 'calendar',
        leadId: lead.id,
        text: `Calendar reminder saved: ${lead.name || 'Lead'} (${lead.phone || ''}) · ${f}`,
      },
    }).catch(() => {});
  }
  return created;
}

export async function createGoogleMeetEvent(uid, { title = '', date = '', time = '11:00', durationMin = 30, email = '', phone = '', name = '', note = '' } = {}) {
  let targetUid = uid;
  let tok = targetUid ? await getGmailTokens(targetUid) : null;
  if (!tok?.access_token && !tok?.refresh_token) {
    const rows = await db.setting.findMany({ where: { key: { startsWith: 'gmail:' } } });
    for (const r of rows) {
      if (!r.value) continue;
      try {
        const p = JSON.parse(r.value);
        if (p?.access_token || p?.refresh_token) {
          targetUid = r.key.slice('gmail:'.length);
          tok = p;
          break;
        }
      } catch {}
    }
  }
  if (!targetUid || (!tok?.access_token && !tok?.refresh_token)) {
    throw new Error('Google Calendar / Gmail is not connected. Please connect Gmail in Integrations first.');
  }

  const t = await accessToken(targetUid);
  const startDt = new Date(`${date}T${time || '11:00'}:00+05:30`);
  if (Number.isNaN(startDt.getTime())) throw new Error('Invalid meeting date or time');
  const dur = Math.max(15, Math.min(180, Number(durationMin) || 30));
  const endDt = new Date(startDt.getTime() + dur * 60 * 1000);

  const cleanEmail = String(email || '').trim();
  const eventBody = {
    summary: String(title || `Meeting with ${name || phone || 'Client'}`).slice(0, 180),
    description: [
      'StarChain Labs — Google Meet',
      name ? `Client: ${name}` : '',
      phone ? `Phone: ${phone}` : '',
      cleanEmail ? `Email: ${cleanEmail}` : '',
      note ? `Agenda: ${note}` : '',
    ].filter(Boolean).join('\n'),
    start: { dateTime: startDt.toISOString(), timeZone: 'Asia/Kolkata' },
    end: { dateTime: endDt.toISOString(), timeZone: 'Asia/Kolkata' },
    conferenceData: {
      createRequest: {
        requestId: crypto.randomUUID(),
        conferenceSolutionKey: { type: 'hangoutsMeet' },
      },
    },
    ...(cleanEmail ? { attendees: [{ email: cleanEmail, displayName: name || cleanEmail }] } : {}),
    reminders: {
      useDefault: false,
      overrides: [
        { method: 'popup', minutes: 15 },
        { method: 'email', minutes: 30 },
      ],
    },
  };

  const callCal = async (retry = false) => {
    const tk = retry ? await accessToken(targetUid, true) : t;
    const qs = `conferenceDataVersion=1${cleanEmail ? '&sendUpdates=all' : ''}`;
    const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${qs}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tk.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(eventBody),
    });
    if (r.status === 401 && !retry) return callCal(true);
    return r;
  };

  const res = await callCal(false);
  if (!res.ok) {
    const errTxt = await res.text().catch(() => '');
    if (res.status === 401 || res.status === 403) {
      await setSetting(`cal:error:${targetUid}`, 'Calendar permission missing — please Reconnect Gmail in Integrations').catch(() => {});
      throw new Error('Google Calendar permission missing — please Reconnect Gmail in Integrations.');
    }
    throw new Error(`Google Meet creation failed (${res.status}): ${errTxt.slice(0, 180)}`);
  }

  const created = await res.json().catch(() => null);
  const meetLink = created?.hangoutLink
    || created?.conferenceData?.entryPoints?.find(e => e.entryPointType === 'video')?.uri
    || '';
  if (!meetLink) throw new Error('Google Calendar did not return a Meet link. Ensure Google Meet / Calendar API is enabled.');

  return {
    eventId: created.id || '',
    htmlLink: created.htmlLink || '',
    meetLink,
    startIso: startDt.toISOString(),
    endIso: endDt.toISOString(),
    senderEmail: t.email || '',
  };
}
