import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';
import { db } from './db';
import { ApiError, bad } from './util';
export const COOKIE = 'scl_session';
export const IMP_COOKIE = 'scl_impersonator';
const DAYS = 7;
function secret() {
  const s = process.env.AUTH_SECRET || process.env.SESSION_SECRET;
  if (s && s.length >= 32) return s;
  if (process.env.NODE_ENV === 'production') throw new Error('AUTH_SECRET (at least 32 characters) must be set');
  return 'dev-only-secret-dev-only-secret-12345';
}
const mac = b => crypto.createHmac('sha256', secret()).update(b).digest('base64url');
const pv = h => crypto.createHash('sha256').update(h).digest('hex').slice(0, 10); // password badle to purane session band
export const hashPw = p => bcrypt.hash(p, 10);
export const checkPw = (p, h) => bcrypt.compare(p, h);
export function makeToken(u) {
  const b = Buffer.from(JSON.stringify({ uid: u.id, exp: Date.now() + DAYS * 864e5, pv: pv(u.passwordHash) })).toString('base64url');
  return b + '.' + mac(b);
}
export function setSession(res, u) {
  res.cookies.set(COOKIE, makeToken(u), { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: DAYS * 86400 });
}
export const clearSession = res => res.cookies.set(COOKIE, '', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 0 });
export function setImpersonator(res, u) {
  res.cookies.set(IMP_COOKIE, makeToken(u), { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: DAYS * 86400 });
}
export const clearImpersonator = res => res.cookies.set(IMP_COOKIE, '', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 0 });
async function verifyToken(t) {
  if (!t) return null;
  const [b, m] = t.split('.'); if (!b || !m) return null;
  const ok = mac(b); if (m.length !== ok.length || !crypto.timingSafeEqual(Buffer.from(m), Buffer.from(ok))) return null;
  let p; try { p = JSON.parse(Buffer.from(b, 'base64url').toString()); } catch { return null; }
  if (!p.uid || p.exp < Date.now()) return null;
  const u = await db.user.findUnique({ where: { id: p.uid } });
  if (!u || !u.active || pv(u.passwordHash) !== p.pv) return null;
  return u;
}
export const currentUser = req => verifyToken(req.cookies.get(COOKIE)?.value);
export async function currentImpersonator(req) {
  const u = await verifyToken(req.cookies.get(IMP_COOKIE)?.value);
  return u && u.role === 'admin' ? u : null;
}
export const pubUser = u => ({ id: u.id, name: u.name, email: u.email, role: u.role, active: u.active });
function sameOrigin(req) {
  const o = req.headers.get('origin'); if (!o) return true;
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  try { if (new URL(o).host === host) return true; } catch { return false; }
  const list = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  return list.includes('*') || list.includes(o);
}
// Har API route is wrapper se: login check, role check, CSRF origin check, saaf error
export function route(fn, { role, public: pub } = {}) {
  return async (req, ctx) => {
    try {
      const reqHost = (req.headers.get('x-forwarded-host') || req.headers.get('host') || '').split(',')[0].trim();
      if (reqHost && !/^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/i.test(reqHost)) {
        const reqProto = (req.headers.get('x-forwarded-proto') || new URL(req.url).protocol.replace(':', '') || 'https').split(',')[0].trim();
        globalThis.__scl_public_origin = `${reqProto}://${reqHost}`;
      }
      const mut = !['GET', 'HEAD'].includes(req.method);
      if (mut && !sameOrigin(req)) throw new ApiError(403, 'Request origin is not allowed');
      let user = null;
      if (!pub) { user = await currentUser(req); if (!user) throw new ApiError(401, 'Authentication required. Please log in again.'); if (role === 'admin' && user.role !== 'admin') throw new ApiError(403, 'This action is restricted to admins'); }
      let body = {};
      const ct = req.headers.get('content-type') || '';
      if (mut && !ct.includes('multipart/form-data')) { try { body = await req.json(); } catch { body = {}; } if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('Request body must be a JSON object'); }
      const params = (ctx?.params && typeof ctx.params.then === 'function') ? await ctx.params : (ctx?.params || {});
      const out = await fn({ req, user, body, params, url: new URL(req.url) });
      const res = out instanceof Response ? out : NextResponse.json(out);
      res.headers.set('Cache-Control', 'no-store');
      return res;
    } catch (e) {
      if (e instanceof ApiError) return NextResponse.json({ error: e.message, ...(e.extra || {}) }, { status: e.status });
      if (e?.code === 'P2002') return NextResponse.json({ error: 'This record already exists (duplicate)' }, { status: 409 });
      console.error('API error:', e);
      return NextResponse.json({ error: 'Internal server error. Please try again later.' }, { status: 500 });
    }
  };
}
