import { NextResponse } from 'next/server';
import { route, currentUser } from '@/lib/server/auth';
import { baseUrl, oauthUrl, gmailConfigured } from '@/lib/server/gmail';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = route(async ({ req, user, url }) => {
  const mode = url.searchParams.get('mode') === 'login' ? 'login' : 'connect';
  const me = mode === 'connect' ? (user || await currentUser(req)) : null;
  if (mode === 'connect' && !me) return NextResponse.redirect(`${baseUrl(url)}/gmail`);
  if (!gmailConfigured()) {
    return NextResponse.json({ error: 'GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET are not configured' }, { status: 400 });
  }
  const redirectTo = oauthUrl(baseUrl(url), { mode, userId: me?.id || '' });
  return NextResponse.redirect(redirectTo);
}, { public: true });
