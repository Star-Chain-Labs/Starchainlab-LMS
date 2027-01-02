import { NextResponse } from 'next/server';
import { route, clearSession, clearImpersonator, setSession, currentImpersonator, pubUser } from '@/lib/server/auth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = route(async ({ req }) => {
  const admin = await currentImpersonator(req);
  if (admin) {
    const res = NextResponse.json({ ok: true, restoredAdmin: true, user: pubUser(admin) });
    setSession(res, admin);
    clearImpersonator(res);
    return res;
  }
  const r = NextResponse.json({ ok: true });
  clearSession(r);
  clearImpersonator(r);
  return r;
}, { public: true });
