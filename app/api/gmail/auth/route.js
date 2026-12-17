import { NextResponse } from 'next/server';
import { route } from '@/lib/server/auth';
import { baseUrl, oauthUrl, gmailConfigured } from '@/lib/server/gmail';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = route(async ({ user, url }) => {
  const mode = url.searchParams.get('mode') === 'login' ? 'login' : 'connect';
  if (mode === 'connect' && !user) return NextResponse.redirect(`${baseUrl(url)}/`);
  if (!gmailConfigured()) {
    return NextResponse.json({ error: 'GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET are not configured' }, { status: 400 });
  }
  const redirectTo = oauthUrl(baseUrl(url), { mode, userId: user?.id || '' });
  return NextResponse.redirect(redirectTo);
}, { public: true });
