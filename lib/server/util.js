import crypto from 'crypto';
export class ApiError extends Error { constructor(status, msg, extra) { super(msg); this.status = status; this.extra = extra; } }
export const bad = m => new ApiError(400, m);
export const STAGES = ['New', 'Not Connected', 'Contacted', 'Interested', 'Proposal', 'Won', 'Lost'];
export const PRIORITIES = ['Cold', 'Warm', 'Hot', 'Very Hot'];
export const SOURCES = ['Meta Ad', 'WhatsApp', 'Call', 'Referral', 'Website', 'Walk-in', 'Manual', 'Other'];
export const PAY_METHODS = ['Cash', 'UPI', 'Bank', 'Card', 'Cheque', 'Other'];
export const isOpenStage = s => s !== 'Won' && s !== 'Lost';
export const now = () => Date.now();
// India (IST) ke hisaab se aaj ki date
export const istDay = (off = 0) => new Date(Date.now() + 19800000 + off * 864e5).toISOString().slice(0, 10);
export const last10 = s => String(s || '').replace(/\D/g, '').slice(-10);
const CTRL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
// Input saaf: control chars hatao, trim, length limit. (HTML escape render par React karta hai; DB me raw text rehta hai, double-escape nahi.)
export function text(v, label, { max = 2000, required = true } = {}) {
  const s = String(v ?? '').replace(CTRL, '').trim();
  if (required && !s) throw bad(`${label} is required`);
  if (s.length > max) throw bad(`${label} is too long (max ${max} characters)`);
  return s;
}
export function link(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  if (s.length > 500) throw bad('Recording link is too long');
  let u; try { u = new URL(s); } catch { throw bad('Invalid recording link; provide an http(s) URL'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw bad('Recording link must use http or https');
  return u.toString();
}
export function date(v, label = 'Follow-up date') {
  const s = String(v ?? '').trim().replace(' ', 'T');
  if (!s) throw bad(`${label} is required`);
  const m = s.match(/^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2})(?::\d{2})?)?$/);
  if (!m) throw bad(`Invalid ${label} (expected YYYY-MM-DD or YYYY-MM-DDTHH:mm)`);
  const d = m[1], tm = m[2] || '';
  if (isNaN(new Date(d + 'T00:00:00Z')) || new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) !== d) throw bad(`Invalid ${label}`);
  if (tm) {
    const [hh, mm] = tm.split(':').map(Number);
    if (hh > 23 || mm > 59) throw bad(`Invalid ${label} time`);
  }
  return tm ? `${d}T${tm}` : d;
}
export function stage(v) { if (!STAGES.includes(v)) throw bad(`Invalid stage. Choose from: ${STAGES.join(', ')}`); return v; }
export function priority(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  const hit = PRIORITIES.find(p => p.toLowerCase() === s.toLowerCase());
  if (!hit) throw bad(`Invalid priority. Choose from: ${PRIORITIES.join(', ')}`);
  return hit;
}
export function money(v, label = 'Amount', { allowZero = false } = {}) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 0 || n > 1e9 || (!allowZero && n === 0)) throw bad(`Enter a valid ${label} (${allowZero ? '0' : '1'} to 1,00,00,00,000)`);
  return n;
}
export function phone10(v) { const p = last10(v); if (p.length !== 10) throw bad('Phone number must be 10 digits'); return p; }
export function lineIdx(v) { const n = Number(v ?? 0); if (!Number.isInteger(n) || n < 0) throw bad('Invalid WhatsApp number index'); return n; }
export function source(v) { const s = String(v || '').trim(); if (!s) return 'Manual'; const m = SOURCES.find(x => x.toLowerCase() === s.toLowerCase()); if (!m) throw bad(`Invalid source. Choose from: ${SOURCES.join(', ')}`); return m; }
export function clientId(v, prefix) { const s = String(v || ''); return new RegExp(`^${prefix}[a-z0-9]{4,24}$`).test(s) ? s : prefix + crypto.randomBytes(6).toString('hex'); }
export const uid = (prefix = '') => clientId('', prefix);
export const csvCell = v => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
