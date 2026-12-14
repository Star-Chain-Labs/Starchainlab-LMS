import crypto from 'crypto';
// Pure helpers (test ho sakte hain)
const last10 = s => String(s || '').replace(/\D/g, '').slice(-10);
const OFFSET = () => (process.env.CALLYZER_UTC_OFFSET || '+05:30').trim(); // Callyzer call_date/call_time account timezone me hote hain (default IST)
// Callyzer row (docs: id, client_number, call_type, call_date yyyy-mm-dd, call_time HH:mm:ss, duration sec, note, call_recording_url)
export function mapCallRow(r) {
  if (!r || !r.id) return null;
  const phone = last10(r.client_number), d = String(r.call_date || ''), t = String(r.call_time || '');
  if (phone.length !== 10 || !/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^\d{2}:\d{2}:\d{2}$/.test(t)) return null;
  const at = new Date(`${d}T${t}${OFFSET()}`); if (isNaN(at)) return null;
  const rec = String(r.call_recording_url || '').trim();
  return { callyzerId: String(r.id), clientNumber: phone, empNumber: last10(r.emp_number), direction: String(r.call_type || ''), duration: Math.max(0, Math.round(+r.duration || 0)), at, recordingUrl: /^https?:\/\//i.test(rec) ? rec.slice(0, 500) : '', note: String(r.note || '').slice(0, 1000) };
}
export const rowsOf = j => Array.isArray(j?.result) ? j.result : Array.isArray(j?.result?.call_logs) ? j.result.call_logs : [];
const pad = n => String(n).padStart(2, '0');
// Drive recording file name se (phone, time) nikalo. Time na mile to file ka createdTime.
export function parseFile(name, createdTime) {
  const n = String(name || '').replace(/\.[a-z0-9]{2,4}$/i, '');
  let phone = '', at = null;
  let m = n.match(/(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})[ T_.-]+(\d{2})[-_.:]?(\d{2})[-_.:]?(\d{2})/);
  if (m) { const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${OFFSET()}`); if (!isNaN(d)) at = d; }
  const rest = n.replace(m ? m[0] : '', ' ');
  for (const tok of rest.match(/\+?\d[\d\s-]{8,16}\d/g) || []) { const dg = tok.replace(/\D/g, ''); if (dg.length >= 10 && dg.length <= 13) { phone = dg.slice(-10); break; } }
  if (!at && createdTime) { const d = new Date(createdTime); if (!isNaN(d)) at = d; }
  return { phone, at };
}
// Call ke liye sabse nazdeeki recording file (number same, time call ke aas-paas)
export function matchRecording(call, files, usedIds = new Set()) {
  const start = call.at.getTime(), end = start + (call.duration || 0) * 1000, slack = 15 * 60 * 1000; let best = null;
  for (const f of files) {
    if (usedIds.has(f.id)) continue; const p = parseFile(f.name, f.createdTime);
    if (p.phone !== call.clientNumber || !p.at) continue;
    const t = p.at.getTime(); if (t < start - slack || t > end + slack) continue;
    const dist = Math.abs(t - start); if (!best || dist < best.dist) best = { id: f.id, name: f.name, dist };
  }
  return best;
}
export const b64u = b => Buffer.from(b).toString('base64url');
export function buildJwt(sa, scope, now = Math.floor(Date.now() / 1000)) {
  const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' })), claim = b64u(JSON.stringify({ iss: sa.client_email, scope, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const sig = crypto.createSign('RSA-SHA256').update(head + '.' + claim).sign(sa.private_key).toString('base64url');
  return `${head}.${claim}.${sig}`;
}
export function summaryPrompt({ leadName, direction, duration, transcript }) {
  return `You are a sales CRM assistant. Below is the transcript of a ${direction || ''} call (lead: ${leadName || 'customer'}, ${duration || 0} sec). Write a concise summary in the exact same language as the transcript (for example: Hindi if spoken in Hindi, Hinglish if in Hinglish, English if in English):\n- What the customer requested / requirements\n- Objections or questions\n- Key conversation points as Person 1 (Agent) and Person 2 (Customer)\n- Next action and any mentioned date\nInclude only facts stated in the transcript; do not speculate. Max 8 bullets.\n\nTRANSCRIPT:\n${String(transcript || '').slice(0, 30000)}`;
}
