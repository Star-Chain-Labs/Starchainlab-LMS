import crypto from 'crypto';
// Pure functions (DB ke bina) => test ho sakte hain.
export function verifySig(raw, header, secret) {
  if (!secret || !header || !String(header).startsWith('sha256=')) return false;
  const exp = crypto.createHmac('sha256', secret).update(raw).digest('hex'), got = String(header).slice(7);
  return got.length === exp.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(exp));
}
const ts = t => { const n = Number(t); return n > 0 ? new Date(n * 1000) : new Date(); };
function bodyOf(m) {
  const t = m.type;
  if (t === 'text') return m.text?.body || '';
  if (t === 'button') return m.button?.text || '[button]';
  if (t === 'interactive') return m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || '[interactive]';
  if (t === 'location') return '[location]';
  const x = m[t]; return (x && x.caption) ? `[${t}] ${x.caption}` : `[${t || 'message'}]`;
}
const refOf = r => (r && (r.source_id || r.source_type === 'ad')) ? { adId: String(r.source_id || ''), type: r.source_type || '', headline: r.headline || '' } : null;
export function parsePayload(body) {
  const events = [], statuses = [];
  for (const e of body?.entry || []) for (const c of e.changes || []) {
    const v = c.value || {}, pnid = String(v.metadata?.phone_number_id || '');
    if (c.field === 'messages') {
      const names = new Map((v.contacts || []).map(x => [x.wa_id, x.profile?.name || '']));
      for (const m of v.messages || []) events.push({ id: m.id, phoneNumberId: pnid, direction: 'in', echo: false, wa: m.from, name: names.get(m.from) || '', type: m.type || 'text', body: bodyOf(m), at: ts(m.timestamp), ad: refOf(m.referral) });
      for (const s of v.statuses || []) statuses.push({ id: s.id, status: s.status });
    } else if (c.field === 'smb_message_echoes') {
      for (const m of v.message_echoes || []) events.push({ id: m.id, phoneNumberId: pnid, direction: 'out', echo: true, wa: m.to, name: '', type: m.type || 'text', body: bodyOf(m), at: ts(m.timestamp), ad: null });
    }
  }
  return { events: events.filter(x => x.id && x.wa), statuses: statuses.filter(x => x.id) };
}
