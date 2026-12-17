import { NextResponse } from 'next/server';
import { route, setSession } from '@/lib/server/auth';
import { baseUrl, verifyState, exchangeCode, saveGmailTokens } from '@/lib/server/gmail';
import { db } from '@/lib/server/db';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = route(async ({ url }) => {
  const origin = baseUrl(url);
  const code = url.searchParams.get('code');
  const st = verifyState(url.searchParams.get('state'));
  if (!code || !st) return NextResponse.redirect(`${origin}/?gmail_err=invalid_state`);
  try {
    const { tokens, email } = await exchangeCode(origin, code);
    if (st.mode === 'login') {
      const u = await db.user.findUnique({ where: { email } });
      if (!u || !u.active) return NextResponse.redirect(`${origin}/?gmail_err=${encodeURIComponent(`No active CRM account for ${email}`)}`);
      await saveGmailTokens(u.id, { email, tokens });
      const res = NextResponse.redirect(`${origin}/gmail`);
      setSession(res, u);
      return res;
    }
    if (!st.userId) return NextResponse.redirect(`${origin}/?gmail_err=missing_user`);
    await saveGmailTokens(st.userId, { email, tokens });
    return NextResponse.redirect(`${origin}/gmail`);
  } catch (e) {
    return NextResponse.redirect(`${origin}/?gmail_err=${encodeURIComponent(e.message || 'Gmail connection failed')}`);
  }
}, { public: true });
